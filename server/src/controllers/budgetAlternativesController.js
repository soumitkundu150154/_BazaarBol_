import mongoose from 'mongoose';
import { z } from 'zod';
import defaultBudgetAlternativesService, {
  aiBudgetAlternativesRequestSchema,
} from '../ai/budgetAlternativesService.js';
import GroceryItem from '../models/GroceryItem.js';
import HouseholdBudget from '../models/HouseholdBudget.js';
import PantryItem from '../models/PantryItem.js';
import Recipe from '../models/Recipe.js';
import defaultPriceResolver from '../pricing/priceResolver.js';
import AppError from '../utils/AppError.js';
import {
  computeQuantityInUnit,
  groupPantryByName,
  normalizeIngredientName,
  normalizeUnit,
} from '../utils/ingredients.js';
import {
  calculateBudgetSummary,
  calculateGroceryListCost,
  calculateIngredientCost,
  calculateRecipeCost,
  groupPricesByNormalizedName,
} from '../utils/pricing.js';
import { roundQuantity } from '../utils/scaling.js';
import { buildHouseholdGroceryPayload } from './groceryController.js';
import { sanitizeRecipe } from './recipeController.js';

const applyAlternativeSchema = z.object({
  targetType: z.enum(['grocery-item', 'recipe']),
  groceryItemId: z.string().trim().optional(),
  recipeId: z.string().trim().optional(),
  originalIngredient: z.string().trim().min(1).max(100),
  replacementIngredient: z.string().trim().min(1).max(100),
  replacementQuantity: z.coerce.number().min(0.001).max(100000),
  replacementUnit: z.string().trim().max(40).optional().default(''),
});

export const createSuggestBudgetAlternativesController = (
  alternativesService = defaultBudgetAlternativesService
) => {
  return async (req, res, next) => {
    try {
      const parsed = aiBudgetAlternativesRequestSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        const issues = parsed.error.issues.map((issue) => ({
          path: issue.path.join('.'),
          message: issue.message,
        }));
        throw new AppError(
          issues.map((i) => i.message).join('; ') || 'Invalid alternatives request.',
          400,
          issues
        );
      }

      const { scope, recipeId, servings, periodType, preferences } = parsed.data;
      const budgets = await HouseholdBudget.find({
        household: req.household._id,
      }).sort({ periodType: 1 });

      const chosenBudget = periodType
        ? budgets.find((b) => b.periodType === periodType)
        : budgets.find((b) => b.periodType === 'weekly') || budgets[0] || null;

      let priceMap = new Map();
      let targetItems = [];
      let recipeName = '';
      let budgetSummary = null;

      if (scope === 'recipe') {
        if (!recipeId || !mongoose.Types.ObjectId.isValid(recipeId)) {
          throw new AppError('Valid recipeId is required for recipe scope.', 400);
        }
        const recipe = await Recipe.findById(recipeId);
        if (!recipe) {
          throw new AppError('Recipe not found.', 404);
        }
        recipeName = recipe.name;
        const targetServings = servings || recipe.servings;
        const resolvedPrices = await defaultPriceResolver.resolveHouseholdPriceEntries({
          household: req.household,
          userId: req.user._id,
          ingredientInputs: (recipe.ingredients || []).map((i) => ({
            name: i.name,
            unit: i.unit,
          })),
        });
        priceMap = groupPricesByNormalizedName(resolvedPrices.entries);

        const recipeCost = calculateRecipeCost({
          ingredients: recipe.ingredients,
          baseServings: recipe.servings,
          targetServings,
          priceMap,
          defaultCurrency: chosenBudget?.currency || 'INR',
        });

        targetItems = recipeCost.items.map((item) => ({
          name: item.name,
          quantity: item.quantity,
          unit: item.unit,
          priceAvailable: item.priceAvailable,
          estimatedCost: item.estimatedCost,
          currency: item.currency,
        }));

        if (chosenBudget) {
          budgetSummary = calculateBudgetSummary({
            budget: chosenBudget,
            costSummary: {
              totalShoppingCost: recipeCost.totalEstimatedCost,
              pendingCost: recipeCost.totalEstimatedCost,
              purchasedCost: 0,
              missingPriceCount: recipeCost.missingPriceCount,
            },
          });
        }
      } else {
        const groceryItems = await GroceryItem.find({
          household: req.household._id,
          status: 'pending',
        }).sort({ name: 1 });

        if (groceryItems.length === 0) {
          throw new AppError(
            'No pending grocery items found to suggest budget alternatives for.',
            400
          );
        }

        const resolvedPrices = await defaultPriceResolver.resolveHouseholdPriceEntries({
          household: req.household,
          userId: req.user._id,
          ingredientInputs: groceryItems.map((g) => ({
            name: g.name,
            normalizedName: g.normalizedName,
            unit: g.unit,
          })),
        });
        priceMap = groupPricesByNormalizedName(resolvedPrices.entries);

        const { pricedItems, costSummary } = calculateGroceryListCost({
          items: groceryItems,
          priceMap,
          defaultCurrency: chosenBudget?.currency || 'INR',
        });

        targetItems = pricedItems.map(({ item, pricing }) => ({
          groceryItemId: String(item._id || item.id),
          name: item.name,
          quantity: item.missingQuantity,
          unit: item.unit || '',
          priceAvailable: pricing.priceAvailable,
          estimatedCost: pricing.estimatedCost,
          currency: pricing.currency,
        }));

        if (chosenBudget) {
          budgetSummary = calculateBudgetSummary({
            budget: chosenBudget,
            costSummary,
          });
        }
      }

      const result = await alternativesService.suggestAlternatives({
        scope,
        recipeName,
        targetItems,
        priceMap,
        budgetSummary,
        preferences,
      });

      // Resolve automatic regional/live prices for any suggested replacement ingredients cleanly
      const replacementInputs = (result.suggestions || []).map((s) => ({
        name: s.replacementIngredient,
        unit: s.replacementUnit || '',
      }));
      if (replacementInputs.length > 0) {
        const repResolved = await defaultPriceResolver.resolveHouseholdPriceEntries({
          household: req.household,
          userId: req.user._id,
          ingredientInputs: replacementInputs,
        });
        const repMap = groupPricesByNormalizedName(repResolved.entries);
        result.suggestions = result.suggestions.map((sug) => {
          if (sug.savingsCalculable) return sug;
          const repCost = calculateIngredientCost(
            {
              name: sug.replacementIngredient,
              quantity: sug.replacementQuantity,
              unit: sug.replacementUnit || '',
            },
            repMap
          );
          if (
            repCost.priceAvailable &&
            sug.originalEstimatedCost !== null &&
            repCost.currency === sug.currency
          ) {
            return {
              ...sug,
              replacementEstimatedCost: repCost.estimatedCost,
              estimatedSavings:
                Math.round((sug.originalEstimatedCost - repCost.estimatedCost) * 100) /
                100,
              savingsCalculable: true,
              savingsNote: repCost.isEstimate
                ? 'Calculated using regional market estimate.'
                : '',
            };
          }
          return sug;
        });
      }

      res.status(200).json({
        status: 'ok',
        data: {
          ...result,
          budgetSummary,
        },
      });
    } catch (error) {
      next(error);
    }
  };
};

export const suggestBudgetAlternatives = createSuggestBudgetAlternativesController();

export const applyBudgetAlternative = async (req, res, next) => {
  try {
    const parsed = applyAlternativeSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      const issues = parsed.error.issues.map((issue) => ({
        path: issue.path.join('.'),
        message: issue.message,
      }));
      throw new AppError(
        issues.map((i) => i.message).join('; ') || 'Invalid substitution payload.',
        400,
        issues
      );
    }

    const {
      targetType,
      groceryItemId,
      recipeId,
      originalIngredient,
      replacementIngredient,
      replacementQuantity,
      replacementUnit,
    } = parsed.data;

    if (targetType === 'grocery-item') {
      if (!groceryItemId || !mongoose.Types.ObjectId.isValid(groceryItemId)) {
        throw new AppError('Valid groceryItemId is required.', 400);
      }

      const sourceItem = await GroceryItem.findOne({
        _id: groceryItemId,
        household: req.household._id,
      });
      if (!sourceItem) {
        throw new AppError('Grocery item not found in this household.', 404);
      }

      const repNormName = normalizeIngredientName(replacementIngredient);
      if (!repNormName) {
        throw new AppError('Replacement ingredient name must contain valid characters.', 400);
      }
      const repUnitInfo = normalizeUnit(replacementUnit);

      const pantryDocs = await PantryItem.find({ household: req.household._id });
      const pantryByName = groupPantryByName(pantryDocs);
      const matchingPantry = pantryByName.get(repNormName) || [];
      const compatiblePantry = matchingPantry.filter(
        (p) => p.unitInfo.group === repUnitInfo.group
      );

      let availableBase = 0;
      for (const p of compatiblePantry) {
        availableBase += p.quantity * p.unitInfo.toBase;
      }

      const requiredBase = replacementQuantity * repUnitInfo.toBase;
      const availableQuantity = computeQuantityInUnit(availableBase, repUnitInfo);
      const missingBase = Math.max(0, requiredBase - availableBase);
      const missingQuantity = computeQuantityInUnit(missingBase, repUnitInfo);

      const existingConflict = await GroceryItem.findOne({
        _id: { $ne: sourceItem._id },
        household: req.household._id,
        normalizedName: repNormName,
        unitGroup: repUnitInfo.group,
      });

      if (existingConflict) {
        const mergedRequired = roundQuantity(
          (existingConflict.requiredQuantity || 0) + replacementQuantity
        );
        const mergedMissing = roundQuantity(
          Math.max(0, mergedRequired - availableQuantity)
        );
        existingConflict.requiredQuantity = mergedRequired;
        existingConflict.availableQuantity = availableQuantity;
        existingConflict.missingQuantity = mergedMissing;
        existingConflict.status = 'pending';
        existingConflict.updatedBy = req.user._id;
        await existingConflict.save();

        await GroceryItem.findOneAndDelete({
          _id: sourceItem._id,
          household: req.household._id,
        });
      } else {
        sourceItem.name = replacementIngredient;
        sourceItem.normalizedName = repNormName;
        sourceItem.requiredQuantity = roundQuantity(replacementQuantity);
        sourceItem.availableQuantity = availableQuantity;
        sourceItem.missingQuantity = missingQuantity;
        sourceItem.unit = repUnitInfo.canonical || replacementUnit;
        sourceItem.normalizedUnit = repUnitInfo.canonical;
        sourceItem.unitGroup = repUnitInfo.group;
        sourceItem.needsManualReview = false;
        sourceItem.reviewReason = '';
        sourceItem.status = 'pending';
        sourceItem.updatedBy = req.user._id;
        await sourceItem.save();
      }

      const updatedItems = await GroceryItem.find({ household: req.household._id })
        .populate('assignedTo', 'name email')
        .sort({ status: 1, name: 1 });

      const groceryPayload = await buildHouseholdGroceryPayload(
        req.household,
        updatedItems
      );

      return res.status(200).json({
        status: 'ok',
        data: {
          applied: {
            targetType,
            originalIngredient,
            replacementIngredient,
            replacementQuantity,
            replacementUnit: repUnitInfo.canonical || replacementUnit,
          },
          ...groceryPayload,
        },
      });
    }

    // targetType === 'recipe'
    if (!recipeId || !mongoose.Types.ObjectId.isValid(recipeId)) {
      throw new AppError('Valid recipeId is required.', 400);
    }

    const recipe = await Recipe.findById(recipeId).populate('createdBy', 'name email');
    if (!recipe) {
      throw new AppError('Recipe not found.', 404);
    }

    const ownerId = recipe.createdBy?._id ? recipe.createdBy._id : recipe.createdBy;
    if (String(ownerId) !== String(req.user._id)) {
      throw new AppError(
        'Access denied: only the recipe creator can modify this recipe directly.',
        403
      );
    }

    const origNorm = normalizeIngredientName(originalIngredient);
    let replaced = false;
    recipe.ingredients = recipe.ingredients.map((ing) => {
      if (!replaced && normalizeIngredientName(ing.name) === origNorm) {
        replaced = true;
        return {
          name: replacementIngredient,
          quantity: roundQuantity(replacementQuantity),
          unit: replacementUnit || '',
        };
      }
      return ing;
    });

    if (!replaced) {
      throw new AppError(
        `Original ingredient "${originalIngredient}" was not found in this recipe.`,
        404
      );
    }

    await recipe.save();
    const resolvedPrices = await defaultPriceResolver.resolveHouseholdPriceEntries({
      household: req.household,
      userId: req.user._id,
      ingredientInputs: (recipe.ingredients || []).map((i) => ({
        name: i.name,
        unit: i.unit,
      })),
    });
    const priceMap = groupPricesByNormalizedName(resolvedPrices.entries);

    const sanitized = sanitizeRecipe(recipe);
    sanitized.pricing = calculateRecipeCost({
      ingredients: recipe.ingredients,
      baseServings: recipe.servings,
      targetServings: recipe.servings,
      priceMap,
    });

    return res.status(200).json({
      status: 'ok',
      data: {
        applied: {
          targetType,
          originalIngredient,
          replacementIngredient,
          replacementQuantity,
          replacementUnit: replacementUnit || '',
        },
        recipe: sanitized,
      },
    });
  } catch (error) {
    next(error);
  }
};
