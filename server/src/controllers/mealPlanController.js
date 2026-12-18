import mongoose from 'mongoose';
import MealPlan from '../models/MealPlan.js';
import Recipe from '../models/Recipe.js';
import defaultPriceResolver from '../pricing/priceResolver.js';
import AppError from '../utils/AppError.js';
import { calculateScaleFactor, scaleIngredients } from '../utils/scaling.js';
import {
  calculateRecipeCost,
  groupPricesByNormalizedName,
  roundCurrency,
} from '../utils/pricing.js';
import { sanitizeRecipe } from './recipeController.js';
import { cleanupDeletedMealPlansFromGroceries } from './groceryController.js';
import {
  formatDateOnly,
  getDefaultWeekStart,
  parseIsoDateOnly,
  validateCreateMealPlanInput,
  validateSaveRecipeMealPlanInput,
  validateUpdateMealPlanInput,
} from '../utils/validators.js';

const sanitizeUserRef = (user) => {
  if (!user) {
    return null;
  }
  if (typeof user === 'object' && user._id) {
    return {
      id: String(user._id),
      name: user.name,
      email: user.email,
    };
  }
  return { id: String(user) };
};

export const sanitizeMealPlan = (entry, pricing = null) => {
  const recipe = entry.recipe && typeof entry.recipe === 'object' && entry.recipe._id
    ? entry.recipe
    : null;

  const baseServings = recipe?.servings || entry.servings || 1;
  const targetServings = entry.servings;
  const ingredients = Array.isArray(recipe?.ingredients) ? recipe.ingredients : [];

  return {
    id: String(entry._id || entry.id),
    householdId: String(entry.household?._id ? entry.household._id : entry.household),
    date: formatDateOnly(entry.date),
    mealType: entry.mealType,
    servings: targetServings,
    notes: entry.notes || '',
    scaleFactor: recipe ? calculateScaleFactor(baseServings, targetServings) : 1,
    scaledIngredients: recipe
      ? scaleIngredients(ingredients, baseServings, targetServings)
      : [],
    recipe: recipe
      ? {
          id: String(recipe._id),
          name: recipe.name,
          category: recipe.category,
          cuisine: recipe.cuisine || 'General',
          servings: recipe.servings,
          preparationTime: recipe.preparationTime,
          cookingTime: recipe.cookingTime,
          dietaryTags: Array.isArray(recipe.dietaryTags) ? recipe.dietaryTags : [],
          image: recipe.image || '',
        }
      : { id: String(entry.recipe) },
    ...(pricing ? { pricing } : {}),
    createdBy: sanitizeUserRef(entry.createdBy),
    createdAt: entry.createdAt,
    updatedAt: entry.updatedAt,
  };
};

export const getWeeklyMealPlans = async (req, res, next) => {
  try {
    const start = req.query.weekStart
      ? parseIsoDateOnly(req.query.weekStart, 'weekStart')
      : getDefaultWeekStart();

    const end = new Date(
      Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), start.getUTCDate() + 6, 23, 59, 59, 999)
    );

    const mealPlans = await MealPlan.find({
      household: req.household._id,
      date: { $gte: start, $lte: end },
    })
      .populate('recipe')
      .populate('createdBy', 'name email')
      .sort({ date: 1, mealType: 1, createdAt: 1 });

    const allIngredients = [];
    for (const entry of mealPlans) {
      for (const ing of entry.recipe?.ingredients || []) {
        allIngredients.push({ name: ing.name, unit: ing.unit });
      }
    }

    const resolvedPrices = await defaultPriceResolver.resolveHouseholdPriceEntries({
      household: req.household,
      ingredientInputs: allIngredients,
    });

    const priceMap = groupPricesByNormalizedName(resolvedPrices.entries);
    let totalEstimatedCost = 0;
    let missingPriceMealsCount = 0;
    let primaryCurrency =
      req.household.pricingLocation?.currency ||
      resolvedPrices.entries[0]?.currency ||
      'INR';

    const sanitizedPlans = mealPlans.map((entry) => {
      const recipe =
        entry.recipe && typeof entry.recipe === 'object' && entry.recipe._id
          ? entry.recipe
          : null;
      if (!recipe) {
        return sanitizeMealPlan(entry);
      }

      const pricing = calculateRecipeCost({
        ingredients: recipe.ingredients || [],
        baseServings: recipe.servings || 1,
        targetServings: entry.servings,
        priceMap,
        defaultCurrency: primaryCurrency,
      });

      totalEstimatedCost = roundCurrency(
        totalEstimatedCost + (pricing.totalEstimatedCost || 0)
      );
      if (pricing.missingPriceCount > 0) {
        missingPriceMealsCount += 1;
      }
      if (pricing.currency) {
        primaryCurrency = pricing.currency;
      }

      return sanitizeMealPlan(entry, pricing);
    });

    res.status(200).json({
      status: 'ok',
      data: {
        householdId: String(req.household._id),
        weekStart: formatDateOnly(start),
        weekEnd: formatDateOnly(end),
        mealPlans: sanitizedPlans,
        weeklyCostSummary: {
          currency: primaryCurrency,
          totalEstimatedCost,
          mealsCount: sanitizedPlans.length,
          mealsWithMissingPrices: missingPriceMealsCount,
        },
      },
    });
  } catch (error) {
    next(error);
  }
};

export const createMealPlan = async (req, res, next) => {
  try {
    const { recipeId, date, mealType, servings, notes } = validateCreateMealPlanInput(req.body);

    const recipe = await Recipe.findById(recipeId);
    if (!recipe) {
      throw new AppError('Referenced recipe not found.', 404);
    }

    const created = await MealPlan.create({
      household: req.household._id,
      recipe: recipe._id,
      date,
      mealType,
      servings: servings ?? recipe.servings,
      notes,
      createdBy: req.user._id,
      updatedBy: req.user._id,
    });

    const populated = await MealPlan.findById(created._id)
      .populate('recipe')
      .populate('createdBy', 'name email');

    res.status(201).json({
      status: 'ok',
      data: {
        mealPlan: sanitizeMealPlan(populated || created),
      },
    });
  } catch (error) {
    next(error);
  }
};

export const updateMealPlan = async (req, res, next) => {
  try {
    const { mealPlanId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(mealPlanId)) {
      throw new AppError('Invalid meal plan ID.', 400);
    }

    const existing = await MealPlan.findOne({
      _id: mealPlanId,
      household: req.household._id,
    });
    if (!existing) {
      throw new AppError('Planned meal not found in this household.', 404);
    }

    const updates = validateUpdateMealPlanInput(req.body);

    if (updates.recipeId) {
      const recipe = await Recipe.findById(updates.recipeId);
      if (!recipe) {
        throw new AppError('Referenced recipe not found.', 404);
      }
      existing.recipe = recipe._id;
    }
    if (updates.date !== undefined) {
      existing.date = updates.date;
    }
    if (updates.mealType !== undefined) {
      existing.mealType = updates.mealType;
    }
    if (updates.servings !== undefined) {
      existing.servings = updates.servings;
    }
    if (updates.notes !== undefined) {
      existing.notes = updates.notes;
    }

    existing.updatedBy = req.user._id;
    await existing.save();

    const populated = await MealPlan.findById(existing._id)
      .populate('recipe')
      .populate('createdBy', 'name email');

    res.status(200).json({
      status: 'ok',
      data: {
        mealPlan: sanitizeMealPlan(populated || existing),
      },
    });
  } catch (error) {
    next(error);
  }
};

export const deleteMealPlan = async (req, res, next) => {
  try {
    const { mealPlanId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(mealPlanId)) {
      throw new AppError('Invalid meal plan ID.', 400);
    }

    const deleted = await MealPlan.findOneAndDelete({
      _id: mealPlanId,
      household: req.household._id,
    });

    if (!deleted) {
      throw new AppError('Planned meal not found in this household.', 404);
    }

    await cleanupDeletedMealPlansFromGroceries({
      householdId: req.household._id,
      mealPlanIds: [deleted._id],
    });

    res.status(200).json({
      status: 'ok',
      message: 'Planned meal deleted successfully.',
    });
  } catch (error) {
    next(error);
  }
};

const isTransactionUnsupportedError = (error) => {
  const message = String(error?.message || '');
  return (
    error?.code === 20 ||
    message.includes('Transaction numbers are only allowed on a replica set member') ||
    message.includes('does not support transactions')
  );
};

export const saveRecipeToHouseholdMealPlan = async (req, res, next) => {
  try {
    const {
      recipe: recipeInput,
      date,
      mealType,
      servings,
      notes,
    } = validateSaveRecipeMealPlanInput(req.body);

    const session = await mongoose.startSession();
    let savedRecipe = null;
    let savedMealPlan = null;

    try {
      session.startTransaction();

      const createdRecipes = await Recipe.create(
        [
          {
            ...recipeInput,
            createdBy: req.user._id,
          },
        ],
        { session }
      );
      const createdRecipe = Array.isArray(createdRecipes)
        ? createdRecipes[0]
        : createdRecipes;

      const createdMealPlans = await MealPlan.create(
        [
          {
            household: req.household._id,
            recipe: createdRecipe._id,
            date,
            mealType,
            servings: servings ?? createdRecipe.servings,
            notes,
            createdBy: req.user._id,
            updatedBy: req.user._id,
          },
        ],
        { session }
      );
      const createdMealPlan = Array.isArray(createdMealPlans)
        ? createdMealPlans[0]
        : createdMealPlans;

      await session.commitTransaction();
      savedRecipe = createdRecipe;
      savedMealPlan = createdMealPlan;
    } catch (txError) {
      try {
        await session.abortTransaction();
      } catch {
        // Ignore abort errors when transaction is not active.
      }

      if (!isTransactionUnsupportedError(txError)) {
        throw txError;
      }

      // Standalone MongoDB fallback: persist and compensate if second write fails.
      let fallbackRecipe = null;
      try {
        fallbackRecipe = await Recipe.create({
          ...recipeInput,
          createdBy: req.user._id,
        });
        const fallbackMealPlan = await MealPlan.create({
          household: req.household._id,
          recipe: fallbackRecipe._id,
          date,
          mealType,
          servings: servings ?? fallbackRecipe.servings,
          notes,
          createdBy: req.user._id,
          updatedBy: req.user._id,
        });
        savedRecipe = fallbackRecipe;
        savedMealPlan = fallbackMealPlan;
      } catch (fallbackError) {
        if (fallbackRecipe?._id) {
          await Recipe.findByIdAndDelete(fallbackRecipe._id).catch(() => {});
        }
        throw fallbackError;
      }
    } finally {
      await session.endSession();
    }

    const [populatedRecipe, populatedMealPlan] = await Promise.all([
      Recipe.findById(savedRecipe._id).populate('createdBy', 'name email'),
      MealPlan.findById(savedMealPlan._id)
        .populate('recipe')
        .populate('createdBy', 'name email'),
    ]);

    res.status(201).json({
      status: 'ok',
      data: {
        recipe: sanitizeRecipe(populatedRecipe || savedRecipe),
        mealPlan: sanitizeMealPlan(populatedMealPlan || savedMealPlan),
      },
    });
  } catch (error) {
    next(error);
  }
};
