import mongoose from 'mongoose';
import { z } from 'zod';
import defaultAiService from '../ai/aiService.js';
import { aiIngredientSchema } from '../ai/schemas.js';
import Household from '../models/Household.js';
import PantryItem from '../models/PantryItem.js';
import defaultPriceResolver from '../pricing/priceResolver.js';
import AppError from '../utils/AppError.js';
import { groupPantryByName } from '../utils/ingredients.js';
import {
  calculateRecipeCost,
  calculateRecipeShoppingList,
  groupPricesByNormalizedName,
  roundCurrency,
} from '../utils/pricing.js';

const estimatePlanCostSchema = z.object({
  recipe: z.object({
    servings: z.coerce.number().int().min(1).max(100).optional().default(1),
    ingredients: z.array(aiIngredientSchema).max(100).default([]),
  }),
  alternatives: z
    .array(
      z.object({
        title: z.string().trim().max(120).optional().default(''),
        ingredients: z.array(aiIngredientSchema).max(50).optional().default([]),
      })
    )
    .max(10)
    .optional()
    .default([]),
});

export const computePlanPricingBreakdown = ({
  recipe,
  alternatives = [],
  priceMap = new Map(),
  pantryByName = new Map(),
}) => {
  const baseServings = Math.max(1, Number(recipe?.servings) || 1);
  const ingredients = Array.isArray(recipe?.ingredients) ? recipe.ingredients : [];

  const pricing = calculateRecipeCost({
    ingredients,
    baseServings,
    targetServings: baseServings,
    priceMap,
  });

  const shoppingList = calculateRecipeShoppingList({
    ingredients,
    baseServings,
    targetServings: baseServings,
    priceMap,
    pantryByName,
  });

  const alternativesPricing = (alternatives || []).map((alt) => {
    const altIngredients = Array.isArray(alt?.ingredients) ? alt.ingredients : [];
    const altPricing = calculateRecipeCost({
      ingredients: altIngredients,
      baseServings,
      targetServings: baseServings,
      priceMap,
      defaultCurrency: pricing.currency || 'INR',
    });
    const altShopping = calculateRecipeShoppingList({
      ingredients: altIngredients,
      baseServings,
      targetServings: baseServings,
      priceMap,
      pantryByName,
      defaultCurrency: pricing.currency || 'INR',
    });

    const canCompare =
      altIngredients.length > 0 &&
      pricing.isComplete &&
      altPricing.isComplete &&
      pricing.pricedCount > 0 &&
      altPricing.pricedCount > 0 &&
      pricing.currency === altPricing.currency;

    return {
      title: alt?.title || '',
      hasIngredients: altIngredients.length > 0,
      pricing: altPricing,
      shoppingList: altShopping,
      savingsVsMain: canCompare
        ? roundCurrency(pricing.totalEstimatedCost - altPricing.totalEstimatedCost)
        : null,
      shoppingSavingsVsMain: canCompare
        ? roundCurrency(
            (shoppingList.summary?.totalShoppingCost || 0) -
              (altShopping.summary?.totalShoppingCost || 0)
          )
        : null,
    };
  });

  return {
    pricing,
    shoppingList,
    alternativesPricing,
  };
};

const collectMealPlanIngredientInputs = (mealPlan) => {
  const list = [];
  for (const ing of mealPlan?.recipe?.ingredients || []) {
    list.push({ name: ing.name, unit: ing.unit });
  }
  for (const alt of mealPlan?.alternatives || []) {
    for (const ing of alt?.ingredients || []) {
      list.push({ name: ing.name, unit: ing.unit });
    }
  }
  return list;
};

const loadHouseholdPricingMaps = async (
  householdIdRaw,
  userId,
  ingredientInputs = []
) => {
  const householdId = String(householdIdRaw || '').trim();
  if (!mongoose.Types.ObjectId.isValid(householdId)) {
    throw new AppError('Invalid household ID.', 400);
  }

  const household = await Household.findById(householdId);
  if (!household) {
    throw new AppError('Household not found.', 404);
  }

  const isMember = household.members.some((entry) => {
    const memberId = entry.user?._id ? entry.user._id : entry.user;
    return String(memberId) === String(userId);
  });
  if (!isMember) {
    throw new AppError('Access denied: you are not a member of this household.', 403);
  }

  const [resolvedPrices, pantryEntries] = await Promise.all([
    defaultPriceResolver.resolveHouseholdPriceEntries({
      household,
      userId,
      ingredientInputs,
    }),
    PantryItem.find({ household: household._id }),
  ]);

  return {
    priceMap: groupPricesByNormalizedName(resolvedPrices.entries),
    pantryByName: groupPantryByName(pantryEntries),
  };
};

export const createGenerateMealPlanController = (aiService = defaultAiService) => {
  return async (req, res, next) => {
    try {
      const result = await aiService.generateMealPlan(req.body);
      const ingredientInputs = collectMealPlanIngredientInputs(result.mealPlan);

      const householdId = req.body?.householdId;
      if (typeof householdId === 'string' && householdId.trim()) {
        const { priceMap, pantryByName } = await loadHouseholdPricingMaps(
          householdId,
          req.user._id,
          ingredientInputs
        );
        const breakdown = computePlanPricingBreakdown({
          recipe: result.mealPlan.recipe,
          alternatives: result.mealPlan.alternatives,
          priceMap,
          pantryByName,
        });
        result.pricing = breakdown.pricing;
        result.shoppingList = breakdown.shoppingList;
        result.alternativesPricing = breakdown.alternativesPricing;
      } else {
        const autoRes = await defaultPriceResolver.resolveHouseholdPriceEntries({
          household: null,
          ingredientInputs,
          allowLiveFetch: false,
        });
        if (autoRes.entries.length > 0) {
          const breakdown = computePlanPricingBreakdown({
            recipe: result.mealPlan.recipe,
            alternatives: result.mealPlan.alternatives,
            priceMap: groupPricesByNormalizedName(autoRes.entries),
          });
          result.pricing = breakdown.pricing;
          result.shoppingList = breakdown.shoppingList;
          result.alternativesPricing = breakdown.alternativesPricing;
        }
      }

      res.status(200).json({
        status: 'ok',
        data: result,
      });
    } catch (error) {
      next(error);
    }
  };
};

export const generateMealPlan = createGenerateMealPlanController();

export const estimateMealPlanCost = async (req, res, next) => {
  try {
    const parsed = estimatePlanCostSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      const issues = parsed.error.issues.map((issue) => ({
        path: issue.path.join('.'),
        message: issue.message,
      }));
      throw new AppError(
        issues.map((i) => i.message).join('; ') || 'Invalid cost estimation request.',
        400,
        issues
      );
    }

    const ingredientInputs = collectMealPlanIngredientInputs({
      recipe: parsed.data.recipe,
      alternatives: parsed.data.alternatives,
    });

    const [resolvedPrices, pantryEntries] = await Promise.all([
      defaultPriceResolver.resolveHouseholdPriceEntries({
        household: req.household,
        userId: req.user._id,
        ingredientInputs,
      }),
      PantryItem.find({ household: req.household._id }),
    ]);

    const breakdown = computePlanPricingBreakdown({
      recipe: parsed.data.recipe,
      alternatives: parsed.data.alternatives,
      priceMap: groupPricesByNormalizedName(resolvedPrices.entries),
      pantryByName: groupPantryByName(pantryEntries),
    });

    res.status(200).json({
      status: 'ok',
      data: {
        householdId: String(req.household._id),
        ...breakdown,
      },
    });
  } catch (error) {
    next(error);
  }
};
