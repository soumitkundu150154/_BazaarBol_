import { getAiConfig } from '../config/env.js';
import AppError from '../utils/AppError.js';
import { scaleIngredients } from '../utils/scaling.js';
import { createGeminiAdapter } from './adapters/geminiAdapter.js';
import { createGroqAdapter } from './adapters/groqAdapter.js';
import { extractContextFromPrompt } from './promptParser.js';
import { buildMealPlanPrompts } from './prompts.js';
import { aiMealPlanOutputSchema, aiMealPlanRequestSchema } from './schemas.js';

const SUPPORTED_PROVIDERS = ['groq', 'gemini'];

export const createMealPlanAiService = ({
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
    async generateMealPlan(rawRequest) {
      const requestParsed = aiMealPlanRequestSchema.safeParse(rawRequest ?? {});
      if (!requestParsed.success) {
        const issues = requestParsed.error.issues.map((issue) => ({
          path: issue.path.join('.'),
          message: issue.message,
        }));
        const message = issues.map((issue) => issue.message).join('; ');
        throw new AppError(message || 'Invalid AI meal plan request.', 400, issues);
      }

      const input = requestParsed.data;
      const extracted = extractContextFromPrompt(input.prompt);
      const resolvedInput = {
        ...input,
        peopleCount: input.peopleCount ?? extracted.peopleCount,
        mealType: input.mealType ?? extracted.mealType,
        budget: input.budget ?? extracted.budget,
      };

      const config = getConfig();
      const providerName = (config.provider || '').trim().toLowerCase();

      if (!SUPPORTED_PROVIDERS.includes(providerName) || !factories[providerName]) {
        throw new AppError(
          `Unsupported AI_PROVIDER "${config.provider}". Supported providers: ${SUPPORTED_PROVIDERS.join(', ')}.`,
          500
        );
      }

      const adapter = factories[providerName](config);
      const prompts = buildMealPlanPrompts(resolvedInput);
      const providerResult = await adapter.generateMealPlan(prompts);

      const outputParsed = aiMealPlanOutputSchema.safeParse(providerResult.rawJson);
      if (!outputParsed.success) {
        const issues = outputParsed.error.issues.map((issue) => ({
          path: issue.path.join('.'),
          message: issue.message,
        }));
        throw new AppError(
          'AI provider returned a response that does not match the meal plan schema.',
          502,
          issues
        );
      }

      const validated = outputParsed.data;
      const targetServings = resolvedInput.peopleCount ?? validated.recipe.servings;
      const needsScaling = validated.recipe.servings !== targetServings;
      const normalizedIngredients = needsScaling
        ? scaleIngredients(
            validated.recipe.ingredients,
            validated.recipe.servings,
            targetServings
          ).map(({ name, quantity, unit }) => ({ name, quantity, unit }))
        : validated.recipe.ingredients;

      const normalizedAlternatives = (validated.alternatives || []).map((alt) => ({
        ...alt,
        ingredients:
          needsScaling && Array.isArray(alt.ingredients) && alt.ingredients.length > 0
            ? scaleIngredients(
                alt.ingredients,
                validated.recipe.servings,
                targetServings
              ).map(({ name, quantity, unit }) => ({ name, quantity, unit }))
            : alt.ingredients || [],
      }));

      return {
        mealPlan: {
          recipe: {
            ...validated.recipe,
            ingredients: normalizedIngredients,
            servings: targetServings,
          },
          alternatives: normalizedAlternatives,
          notes: validated.notes,
        },
        requestContext: {
          prompt: resolvedInput.prompt,
          dishName: resolvedInput.dishName || validated.recipe.name,
          peopleCount: targetServings,
          budget: resolvedInput.budget,
          availableIngredients: resolvedInput.availableIngredients,
          preferences:
            resolvedInput.preferences.length > 0
              ? resolvedInput.preferences
              : validated.recipe.dietaryTags,
          mealType: resolvedInput.mealType || validated.recipe.category,
        },
        meta: {
          provider: providerResult.provider,
          model: providerResult.model,
          pricingDisclaimer:
            'AI-generated meal plans do not include verified prices or cost calculations; budget is used only as ingredient guidance.',
        },
      };
    },
  };
};

const defaultAiService = createMealPlanAiService();

export default defaultAiService;
