import mongoose from 'mongoose';
import MealPlan from '../models/MealPlan.js';
import Recipe from '../models/Recipe.js';
import AppError from '../utils/AppError.js';
import { calculateScaleFactor, scaleIngredients } from '../utils/scaling.js';
import {
  formatDateOnly,
  getDefaultWeekStart,
  parseIsoDateOnly,
  validateCreateMealPlanInput,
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

export const sanitizeMealPlan = (entry) => {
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

    res.status(200).json({
      status: 'ok',
      data: {
        householdId: String(req.household._id),
        weekStart: formatDateOnly(start),
        weekEnd: formatDateOnly(end),
        mealPlans: mealPlans.map(sanitizeMealPlan),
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

    res.status(200).json({
      status: 'ok',
      message: 'Planned meal deleted successfully.',
    });
  } catch (error) {
    next(error);
  }
};
