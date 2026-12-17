import { getAiConfig } from '../config/env.js';
import AppError from '../utils/AppError.js';
import { scaleIngredients } from '../utils/scaling.js';
import { createGeminiAdapter } from './adapters/geminiAdapter.js';
import { createGroqAdapter } from './adapters/groqAdapter.js';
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
        const message = requestParsed.error.issues
          .map((issue) => issue.message)
          .join('; ');
        throw new AppError(message || 'Invalid AI meal plan request.', 400);
      }

      const input = requestParsed.data;
      const config = getConfig();
      const providerName = (config.provider || '').trim().toLowerCase();

      if (!SUPPORTED_PROVIDERS.includes(providerName) || !factories[providerName]) {
        throw new AppError(
          `Unsupported AI_PROVIDER "${config.provider}". Supported providers: ${SUPPORTED_PROVIDERS.join(', ')}.`,
          500
        );
      }

      const adapter = factories[providerName](config);
      const prompts = buildMealPlanPrompts(input);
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
      const normalizedIngredients =
        validated.recipe.servings !== input.peopleCount
          ? scaleIngredients(
              validated.recipe.ingredients,
              validated.recipe.servings,
              input.peopleCount
            ).map(({ name, quantity, unit }) => ({ name, quantity, unit }))
          : validated.recipe.ingredients;

      return {
        mealPlan: {
          recipe: {
            ...validated.recipe,
            ingredients: normalizedIngredients,
            servings: input.peopleCount,
          },
          alternatives: validated.alternatives,
          notes: validated.notes,
        },
        requestContext: {
          prompt: input.prompt,
          dishName: input.dishName,
          peopleCount: input.peopleCount,
          budget: input.budget,
          availableIngredients: input.availableIngredients,
          preferences: input.preferences,
          mealType: input.mealType || validated.recipe.category,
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
