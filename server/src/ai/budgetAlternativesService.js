import { z } from 'zod';
import { getAiConfig } from '../config/env.js';
import AppError from '../utils/AppError.js';
import { normalizeIngredientName } from '../utils/ingredients.js';
import {
  calculateIngredientCost,
  roundCurrency,
} from '../utils/pricing.js';
import { createGeminiAdapter } from './adapters/geminiAdapter.js';
import { createGroqAdapter } from './adapters/groqAdapter.js';

const SUPPORTED_PROVIDERS = ['groq', 'gemini'];

export const aiBudgetAlternativesRequestSchema = z.object({
  scope: z.enum(['grocery-list', 'recipe']).optional().default('grocery-list'),
  recipeId: z.string().trim().optional(),
  servings: z.coerce.number().int().min(1).max(100).optional(),
  periodType: z.enum(['weekly', 'monthly']).optional(),
  preferences: z
    .preprocess((value) => {
      if (value === undefined || value === null || value === '') return [];
      if (Array.isArray(value)) return value.map((v) => String(v).trim()).filter(Boolean);
      if (typeof value === 'string') {
        return value
          .split(',')
          .map((v) => v.trim())
          .filter(Boolean);
      }
      return value;
    }, z.array(z.string().min(1).max(60)).max(20))
    .optional()
    .default([]),
});

export const aiBudgetAlternativesOutputSchema = z.object({
  suggestions: z
    .array(
      z.object({
        originalIngredient: z.string().trim().min(1).max(100),
        replacementIngredient: z.string().trim().min(1).max(100),
        replacementQuantity: z.coerce.number().min(0.001).max(100000),
        replacementUnit: z.string().trim().max(40).optional().default(''),
        reason: z.string().trim().min(1).max(300),
        compatibilityNote: z.string().trim().max(300).optional().default(''),
      })
    )
    .min(1)
    .max(8),
  summary: z.string().trim().max(500).optional().default(''),
});

const buildBudgetAlternativesPrompts = ({
  scope,
  recipeName,
  items,
  budgetSummary,
  preferences,
  availablePriceNames,
}) => {
  const systemPrompt = [
    'You are BazaarBol AI Budget Meal Advisor.',
    'Return ONLY a single valid JSON object with no markdown fences and no extra commentary.',
    'Use this exact JSON schema:',
    '{',
    '  "suggestions": [',
    '    {',
    '      "originalIngredient": "exact ingredient name from input list",',
    '      "replacementIngredient": "practical, cheaper culinary substitute",',
    '      "replacementQuantity": number (> 0),',
    '      "replacementUnit": "unit matching replacement quantity (e.g. g, kg, ml, piece)",',
    '      "reason": "why this swap is practical and budget-friendly",',
    '      "compatibilityNote": "how it fits the dish and dietary preferences"',
    '    }',
    '  ],',
    '  "summary": "brief 1-2 sentence overview of how these substitutions help reduce cost"',
    '}',
    'IMPORTANT RULES:',
    '- Do NOT invent prices, currency amounts, or cost savings numbers.',
    '- Focus substitutions on the highest-cost or most expensive-looking ingredients in the list.',
    '- Keep replacements practical, culinary-compatible, and respectful of dietary preferences.',
    '- Where possible, consider ingredients already priced in the household price book.',
  ].join('\n');

  const itemLines = items.map((item) => {
    const costText = item.priceAvailable
      ? `stored cost: ${item.estimatedCost} ${item.currency}`
      : 'price unavailable';
    return `- ${item.name}: ${item.quantity} ${item.unit || 'units'} (${costText})`;
  });

  const userLines = [
    `Scope: ${scope}${recipeName ? ` (${recipeName})` : ''}`,
    budgetSummary
      ? `Household ${budgetSummary.periodType} budget: ${budgetSummary.amount} ${budgetSummary.currency}; current estimated spending: ${budgetSummary.estimatedSpending} ${budgetSummary.currency}; over budget by: ${budgetSummary.overBudgetAmount} ${budgetSummary.currency}`
      : 'No active household budget configured; suggest practical lower-cost swaps.',
    preferences.length > 0
      ? `Dietary & cooking preferences: ${preferences.join(', ')}`
      : null,
    availablePriceNames.length > 0
      ? `Ingredients with stored household prices: ${availablePriceNames.join(', ')}`
      : null,
    'Ingredients to consider:',
    ...itemLines,
  ].filter(Boolean);

  return {
    systemPrompt,
    userPrompt: userLines.join('\n'),
  };
};

export const createBudgetAlternativesAiService = ({
  getConfig = getAiConfig,
  fetchFn,
  adapterFactories,
} = {}) => {
  const resolveFetch = (...args) => (fetchFn || globalThis.fetch)(...args);

  const factories = adapterFactories || {
    groq: (cfg) =>
      createGroqAdapter({
        apiKey: cfg.groqApiKey,
        model: cfg.groqModel,
        fetchFn: resolveFetch,
      }),
    gemini: (cfg) =>
      createGeminiAdapter({
        apiKey: cfg.geminiApiKey,
        model: cfg.geminiModel,
        fetchFn: resolveFetch,
      }),
  };

  return {
    async suggestAlternatives({
      scope,
      recipeName = '',
      targetItems = [],
      priceMap = new Map(),
      budgetSummary = null,
      preferences = [],
    }) {
      if (!Array.isArray(targetItems) || targetItems.length === 0) {
        throw new AppError(
          'At least one ingredient is required to generate budget alternatives.',
          400
        );
      }

      const config = getConfig();
      const providerName = (config.provider || '').trim().toLowerCase();

      if (!SUPPORTED_PROVIDERS.includes(providerName) || !factories[providerName]) {
        throw new AppError(
          `Unsupported AI_PROVIDER "${config.provider}". Supported providers: ${SUPPORTED_PROVIDERS.join(', ')}.`,
          500
        );
      }

      const availablePriceNames = [];
      for (const entries of priceMap.values()) {
        if (entries[0]?.name) availablePriceNames.push(entries[0].name);
      }

      const adapter = factories[providerName](config);
      const prompts = buildBudgetAlternativesPrompts({
        scope,
        recipeName,
        items: targetItems,
        budgetSummary,
        preferences,
        availablePriceNames,
      });

      const providerResult = await adapter.generateMealPlan(prompts);
      const parsed = aiBudgetAlternativesOutputSchema.safeParse(providerResult.rawJson);

      if (!parsed.success) {
        const issues = parsed.error.issues.map((issue) => ({
          path: issue.path.join('.'),
          message: issue.message,
        }));
        throw new AppError(
          'AI provider returned an invalid alternatives structure.',
          502,
          issues
        );
      }

      const targetByNorm = new Map();
      for (const item of targetItems) {
        const key = normalizeIngredientName(item.name);
        if (!targetByNorm.has(key)) {
          targetByNorm.set(key, item);
        }
      }

      const enrichedSuggestions = parsed.data.suggestions.map((sug) => {
        const origNorm = normalizeIngredientName(sug.originalIngredient);
        const matchedTarget = targetByNorm.get(origNorm) || null;

        const origCostInfo = matchedTarget
          ? calculateIngredientCost(
              {
                name: matchedTarget.name,
                normalizedName: origNorm,
                quantity: matchedTarget.quantity,
                unit: matchedTarget.unit || '',
              },
              priceMap
            )
          : { priceAvailable: false, estimatedCost: null, currency: null };

        const repCostInfo = calculateIngredientCost(
          {
            name: sug.replacementIngredient,
            quantity: sug.replacementQuantity,
            unit: sug.replacementUnit || '',
          },
          priceMap
        );

        const bothPricedSameCurrency =
          origCostInfo.priceAvailable &&
          repCostInfo.priceAvailable &&
          origCostInfo.currency === repCostInfo.currency;

        const estimatedSavings = bothPricedSameCurrency
          ? roundCurrency(origCostInfo.estimatedCost - repCostInfo.estimatedCost)
          : null;

        return {
          groceryItemId: matchedTarget?.groceryItemId || null,
          originalIngredient: matchedTarget?.name || sug.originalIngredient,
          originalQuantity: matchedTarget?.quantity ?? null,
          originalUnit: matchedTarget?.unit ?? '',
          originalEstimatedCost: origCostInfo.priceAvailable
            ? origCostInfo.estimatedCost
            : null,
          replacementIngredient: sug.replacementIngredient,
          replacementQuantity: sug.replacementQuantity,
          replacementUnit: sug.replacementUnit || '',
          replacementEstimatedCost: repCostInfo.priceAvailable
            ? repCostInfo.estimatedCost
            : null,
          currency:
            origCostInfo.currency ||
            repCostInfo.currency ||
            budgetSummary?.currency ||
            'INR',
          estimatedSavings,
          savingsCalculable: bothPricedSameCurrency,
          savingsNote: bothPricedSameCurrency
            ? ''
            : 'Savings unavailable until both ingredients have compatible stored household prices.',
          reason: sug.reason,
          compatibilityNote: sug.compatibilityNote || '',
        };
      });

      return {
        scope,
        suggestions: enrichedSuggestions,
        summary: parsed.data.summary,
        meta: {
          provider: providerResult.provider,
          model: providerResult.model,
          pricingDisclaimer:
            'Savings are calculated deterministically by the backend only when both ingredients have compatible stored household prices.',
        },
      };
    },
  };
};

const defaultBudgetAlternativesService = createBudgetAlternativesAiService();

export default defaultBudgetAlternativesService;
