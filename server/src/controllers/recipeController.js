import mongoose from 'mongoose';
import Recipe, { RECIPE_CATEGORIES } from '../models/Recipe.js';
import MealPlan from '../models/MealPlan.js';
import Household from '../models/Household.js';
import PantryItem from '../models/PantryItem.js';
import defaultPriceResolver from '../pricing/priceResolver.js';
import AppError from '../utils/AppError.js';
import { groupPantryByName } from '../utils/ingredients.js';
import { calculateScaleFactor, scaleIngredients } from '../utils/scaling.js';
import {
  calculateRecipeCost,
  calculateRecipeShoppingList,
  groupPricesByNormalizedName,
} from '../utils/pricing.js';
import { cleanupDeletedMealPlansFromGroceries } from './groceryController.js';
import {
  validateCreateRecipeInput,
  validateUpdateRecipeInput,
} from '../utils/validators.js';

const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const sanitizeCreator = (creator) => {
  if (!creator) {
    return null;
  }
  if (typeof creator === 'object' && creator._id) {
    return {
      id: String(creator._id),
      name: creator.name,
      email: creator.email,
    };
  }
  return { id: String(creator) };
};

export const sanitizeRecipe = (recipe, requestedServings = null) => {
  const baseServings = recipe.servings || 1;
  const targetServings = requestedServings ?? baseServings;
  const ingredients = Array.isArray(recipe.ingredients)
    ? recipe.ingredients.map((item) => ({
        name: item.name,
        quantity: item.quantity,
        unit: item.unit || '',
      }))
    : [];

  return {
    id: String(recipe._id || recipe.id),
    name: recipe.name,
    description: recipe.description || '',
    category: recipe.category,
    cuisine: recipe.cuisine || 'General',
    ingredients,
    instructions: Array.isArray(recipe.instructions) ? recipe.instructions : [],
    preparationTime: recipe.preparationTime,
    cookingTime: recipe.cookingTime,
    totalTime: (recipe.preparationTime || 0) + (recipe.cookingTime || 0),
    servings: baseServings,
    requestedServings: targetServings,
    scaleFactor: calculateScaleFactor(baseServings, targetServings),
    scaledIngredients: scaleIngredients(ingredients, baseServings, targetServings),
    dietaryTags: Array.isArray(recipe.dietaryTags) ? recipe.dietaryTags : [],
    image: recipe.image || '',
    createdBy: sanitizeCreator(recipe.createdBy),
    createdAt: recipe.createdAt,
    updatedAt: recipe.updatedAt,
  };
};

const resolveAuthorizedHouseholdPricingContext = async (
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
    householdId: String(household._id),
    household,
    priceMap: groupPricesByNormalizedName(resolvedPrices.entries),
    pantryByName: groupPantryByName(pantryEntries),
    locationLabel: resolvedPrices.locationLabel,
  };
};

export const listRecipes = async (req, res, next) => {
  try {
    const rawPage = req.query.page !== undefined ? Number(req.query.page) : 1;
    const rawLimit = req.query.limit !== undefined ? Number(req.query.limit) : 12;

    if (!Number.isInteger(rawPage) || rawPage < 1) {
      throw new AppError('Query parameter "page" must be a positive integer.', 400);
    }
    if (!Number.isInteger(rawLimit) || rawLimit < 1 || rawLimit > 50) {
      throw new AppError('Query parameter "limit" must be an integer between 1 and 50.', 400);
    }

    const filter = {};

    if (typeof req.query.category === 'string' && req.query.category.trim()) {
      const category = req.query.category.trim().toLowerCase();
      if (!RECIPE_CATEGORIES.includes(category)) {
        throw new AppError(`Category must be one of: ${RECIPE_CATEGORIES.join(', ')}.`, 400);
      }
      filter.category = category;
    }

    if (typeof req.query.cuisine === 'string' && req.query.cuisine.trim()) {
      filter.cuisine = new RegExp(`^${escapeRegex(req.query.cuisine.trim())}$`, 'i');
    }

    if (typeof req.query.dietaryTag === 'string' && req.query.dietaryTag.trim()) {
      filter.dietaryTags = req.query.dietaryTag.trim().toLowerCase();
    }

    if (typeof req.query.search === 'string' && req.query.search.trim()) {
      const pattern = new RegExp(escapeRegex(req.query.search.trim()), 'i');
      filter.$or = [
        { name: pattern },
        { description: pattern },
        { cuisine: pattern },
        { 'ingredients.name': pattern },
      ];
    }

    const skip = (rawPage - 1) * rawLimit;

    const [recipes, total] = await Promise.all([
      Recipe.find(filter)
        .populate('createdBy', 'name email')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(rawLimit),
      Recipe.countDocuments(filter),
    ]);

    let hhContext = null;
    const allIngInputs = [];
    for (const r of recipes) {
      for (const ing of r.ingredients || []) {
        allIngInputs.push({ name: ing.name, unit: ing.unit });
      }
    }

    if (typeof req.query.householdId === 'string' && req.query.householdId.trim()) {
      hhContext = await resolveAuthorizedHouseholdPricingContext(
        req.query.householdId,
        req.user._id,
        allIngInputs
      );
    } else if (allIngInputs.length > 0) {
      const autoRes = await defaultPriceResolver.resolveHouseholdPriceEntries({
        household: null,
        ingredientInputs: allIngInputs,
        allowLiveFetch: false,
      });
      if (autoRes.entries.length > 0) {
        hhContext = {
          priceMap: groupPricesByNormalizedName(autoRes.entries),
          pantryByName: new Map(),
          isRegionalOnly: true,
        };
      }
    }

    const totalPages = Math.max(1, Math.ceil(total / rawLimit));

    res.status(200).json({
      status: 'ok',
      data: {
        recipes: recipes.map((recipe) => {
          const sanitized = sanitizeRecipe(recipe);
          if (hhContext) {
            sanitized.pricing = calculateRecipeCost({
              ingredients: recipe.ingredients,
              baseServings: recipe.servings,
              targetServings: recipe.servings,
              priceMap: hhContext.priceMap,
            });
            sanitized.shoppingList = calculateRecipeShoppingList({
              ingredients: recipe.ingredients,
              baseServings: recipe.servings,
              targetServings: recipe.servings,
              priceMap: hhContext.priceMap,
              pantryByName: hhContext.pantryByName,
            });
          } else {
            sanitized.shoppingList = calculateRecipeShoppingList({
              ingredients: recipe.ingredients,
              baseServings: recipe.servings,
              targetServings: recipe.servings,
            });
          }
          return sanitized;
        }),
        pagination: {
          page: rawPage,
          limit: rawLimit,
          total,
          totalPages,
          hasNextPage: rawPage < totalPages,
          hasPrevPage: rawPage > 1,
        },
      },
    });
  } catch (error) {
    next(error);
  }
};

export const getRecipeById = async (req, res, next) => {
  try {
    const { recipeId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(recipeId)) {
      throw new AppError('Invalid recipe ID.', 400);
    }

    let requestedServings = null;
    if (req.query.servings !== undefined && req.query.servings !== '') {
      const parsed = Number(req.query.servings);
      if (!Number.isFinite(parsed) || parsed < 1 || parsed > 100) {
        throw new AppError('Query parameter "servings" must be a number between 1 and 100.', 400);
      }
      requestedServings = parsed;
    }

    const recipe = await Recipe.findById(recipeId).populate('createdBy', 'name email');
    if (!recipe) {
      throw new AppError('Recipe not found.', 404);
    }

    const targetServings = requestedServings ?? recipe.servings;
    const sanitized = sanitizeRecipe(recipe, requestedServings);

    if (typeof req.query.householdId === 'string' && req.query.householdId.trim()) {
      const hhContext = await resolveAuthorizedHouseholdPricingContext(
        req.query.householdId,
        req.user._id,
        (recipe.ingredients || []).map((ing) => ({ name: ing.name, unit: ing.unit }))
      );

      sanitized.pricing = calculateRecipeCost({
        ingredients: recipe.ingredients,
        baseServings: recipe.servings,
        targetServings,
        priceMap: hhContext.priceMap,
      });

      sanitized.shoppingList = calculateRecipeShoppingList({
        ingredients: recipe.ingredients,
        baseServings: recipe.servings,
        targetServings,
        priceMap: hhContext.priceMap,
        pantryByName: hhContext.pantryByName,
      });
    } else {
      const autoRes = await defaultPriceResolver.resolveHouseholdPriceEntries({
        household: null,
        ingredientInputs: (recipe.ingredients || []).map((ing) => ({
          name: ing.name,
          unit: ing.unit,
        })),
        allowLiveFetch: false,
      });
      const autoPriceMap = groupPricesByNormalizedName(autoRes.entries);
      if (autoRes.entries.length > 0) {
        sanitized.pricing = calculateRecipeCost({
          ingredients: recipe.ingredients,
          baseServings: recipe.servings,
          targetServings,
          priceMap: autoPriceMap,
        });
      }
      sanitized.shoppingList = calculateRecipeShoppingList({
        ingredients: recipe.ingredients,
        baseServings: recipe.servings,
        targetServings,
        priceMap: autoPriceMap,
      });
    }

    res.status(200).json({
      status: 'ok',
      data: {
        recipe: sanitized,
      },
    });
  } catch (error) {
    next(error);
  }
};

export const createRecipe = async (req, res, next) => {
  try {
    const input = validateCreateRecipeInput(req.body);

    const created = await Recipe.create({
      ...input,
      createdBy: req.user._id,
    });

    const recipe = await Recipe.findById(created._id).populate('createdBy', 'name email');

    res.status(201).json({
      status: 'ok',
      data: {
        recipe: sanitizeRecipe(recipe || created),
      },
    });
  } catch (error) {
    next(error);
  }
};

export const updateRecipe = async (req, res, next) => {
  try {
    const { recipeId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(recipeId)) {
      throw new AppError('Invalid recipe ID.', 400);
    }

    const recipe = await Recipe.findById(recipeId);
    if (!recipe) {
      throw new AppError('Recipe not found.', 404);
    }

    const ownerId = recipe.createdBy?._id ? recipe.createdBy._id : recipe.createdBy;
    if (String(ownerId) !== String(req.user._id)) {
      throw new AppError('Access denied: only the recipe creator can update this recipe.', 403);
    }

    const updates = validateUpdateRecipeInput(req.body);
    Object.assign(recipe, updates);
    await recipe.save();

    const populated = await Recipe.findById(recipe._id).populate('createdBy', 'name email');

    res.status(200).json({
      status: 'ok',
      data: {
        recipe: sanitizeRecipe(populated || recipe),
      },
    });
  } catch (error) {
    next(error);
  }
};

export const deleteRecipe = async (req, res, next) => {
  try {
    const { recipeId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(recipeId)) {
      throw new AppError('Invalid recipe ID.', 400);
    }

    const recipe = await Recipe.findById(recipeId);
    if (!recipe) {
      throw new AppError('Recipe not found.', 404);
    }

    const ownerId = recipe.createdBy?._id ? recipe.createdBy._id : recipe.createdBy;
    if (String(ownerId) !== String(req.user._id)) {
      throw new AppError('Access denied: only the recipe creator can delete this recipe.', 403);
    }

    const affectedMealPlans = await MealPlan.find({ recipe: recipe._id }).select('_id');
    const affectedMealPlanIds = affectedMealPlans.map((mp) => mp._id);

    await Recipe.findByIdAndDelete(recipe._id);
    await MealPlan.deleteMany({ recipe: recipe._id });

    if (affectedMealPlanIds.length > 0) {
      await cleanupDeletedMealPlansFromGroceries({
        mealPlanIds: affectedMealPlanIds,
      });
    }

    res.status(200).json({
      status: 'ok',
      message: 'Recipe deleted successfully.',
    });
  } catch (error) {
    next(error);
  }
};
