import mongoose from 'mongoose';
import CookingSession, { COOKING_SESSION_STATUSES } from '../models/CookingSession.js';
import MealPlan from '../models/MealPlan.js';
import Recipe from '../models/Recipe.js';
import AppError from '../utils/AppError.js';
import { scaleIngredients } from '../utils/scaling.js';
import {
  validateStartCookingSessionInput,
  validateUpdateCookingSessionInput,
} from '../utils/validators.js';

export const sanitizeCookingSession = (session) => {
  const recipe =
    session.recipe && typeof session.recipe === 'object' && session.recipe._id
      ? session.recipe
      : null;

  const totalSteps =
    recipe?.instructions?.length > 0
      ? recipe.instructions.length
      : Math.max(1, Number(session.totalSteps) || 1);

  const completedSteps = Array.isArray(session.completedSteps)
    ? [...new Set(session.completedSteps.filter((idx) => idx >= 0 && idx < totalSteps))].sort(
        (a, b) => a - b
      )
    : [];

  const progressPercentage = Math.min(
    100,
    Math.round((completedSteps.length / totalSteps) * 100)
  );

  return {
    id: String(session._id || session.id),
    householdId: String(
      session.household?._id ? session.household._id : session.household
    ),
    userId: String(session.user?._id ? session.user._id : session.user),
    mealPlanId: session.mealPlan
      ? String(session.mealPlan?._id ? session.mealPlan._id : session.mealPlan)
      : null,
    servings: session.servings,
    totalSteps,
    currentStepIndex: Math.min(
      Math.max(0, Number(session.currentStepIndex) || 0),
      totalSteps - 1
    ),
    completedSteps,
    progressPercentage,
    status: session.status,
    startedAt: session.startedAt || session.createdAt,
    completedAt: session.completedAt || null,
    abandonedAt: session.abandonedAt || null,
    lastActivityAt: session.lastActivityAt || session.updatedAt,
    createdAt: session.createdAt,
    updatedAt: session.updatedAt,
    recipe: recipe
      ? {
          id: String(recipe._id),
          name: recipe.name,
          description: recipe.description || '',
          category: recipe.category,
          cuisine: recipe.cuisine || '',
          preparationTime: recipe.preparationTime || 0,
          cookingTime: recipe.cookingTime || 0,
          baseServings: recipe.servings,
          instructions: recipe.instructions || [],
          ingredients: scaleIngredients(
            recipe.ingredients || [],
            recipe.servings || 1,
            session.servings || recipe.servings || 1
          ),
          dietaryTags: recipe.dietaryTags || [],
        }
      : null,
  };
};

export const listCookingSessions = async (req, res, next) => {
  try {
    const filter = {
      household: req.household._id,
      user: req.user._id,
    };

    if (typeof req.query.status === 'string' && req.query.status.trim()) {
      const status = req.query.status.trim().toLowerCase();
      if (!COOKING_SESSION_STATUSES.includes(status)) {
        throw new AppError(
          `Status filter must be one of: ${COOKING_SESSION_STATUSES.join(', ')}.`,
          400
        );
      }
      filter.status = status;
    }

    if (typeof req.query.recipeId === 'string' && req.query.recipeId.trim()) {
      const recipeId = req.query.recipeId.trim();
      if (!mongoose.Types.ObjectId.isValid(recipeId)) {
        throw new AppError('Invalid recipe ID filter.', 400);
      }
      filter.recipe = recipeId;
    }

    const sessions = await CookingSession.find(filter)
      .populate('recipe')
      .sort({ lastActivityAt: -1, updatedAt: -1 });

    res.status(200).json({
      status: 'ok',
      data: {
        householdId: String(req.household._id),
        sessions: sessions.map(sanitizeCookingSession),
      },
    });
  } catch (error) {
    next(error);
  }
};

export const startCookingSession = async (req, res, next) => {
  try {
    const { recipeId, mealPlanId, servings, restart } =
      validateStartCookingSessionInput(req.body);

    const recipe = await Recipe.findById(recipeId);
    if (!recipe) {
      throw new AppError('Recipe not found.', 404);
    }

    const instructionsCount = Array.isArray(recipe.instructions)
      ? recipe.instructions.length
      : 0;
    if (instructionsCount === 0) {
      throw new AppError(
        'Cannot start cooking mode for a recipe without instruction steps.',
        400
      );
    }

    let mealPlan = null;
    if (mealPlanId) {
      mealPlan = await MealPlan.findOne({
        _id: mealPlanId,
        household: req.household._id,
      });
      if (!mealPlan) {
        throw new AppError(
          'Referenced meal plan was not found in this household.',
          404
        );
      }
    }

    const resolvedServings =
      servings ?? mealPlan?.servings ?? recipe.servings ?? 1;

    const existingActive = await CookingSession.findOne({
      household: req.household._id,
      user: req.user._id,
      recipe: recipe._id,
      status: 'active',
    }).populate('recipe');

    if (existingActive && !restart) {
      let modified = false;
      if (servings !== undefined && existingActive.servings !== servings) {
        existingActive.servings = servings;
        modified = true;
      }
      if (mealPlanId && String(existingActive.mealPlan || '') !== mealPlanId) {
        existingActive.mealPlan = mealPlan._id;
        modified = true;
      }
      existingActive.lastActivityAt = new Date();
      if (modified || true) {
        await existingActive.save();
      }

      return res.status(200).json({
        status: 'ok',
        data: {
          resumed: true,
          session: sanitizeCookingSession(existingActive),
        },
      });
    }

    if (existingActive && restart) {
      existingActive.status = 'abandoned';
      existingActive.abandonedAt = new Date();
      existingActive.lastActivityAt = new Date();
      await existingActive.save();
    }

    const created = await CookingSession.create({
      household: req.household._id,
      user: req.user._id,
      recipe: recipe._id,
      mealPlan: mealPlan?._id || null,
      servings: resolvedServings,
      totalSteps: instructionsCount,
      currentStepIndex: 0,
      completedSteps: [],
      status: 'active',
      startedAt: new Date(),
      lastActivityAt: new Date(),
    });

    const populated = await CookingSession.findById(created._id).populate('recipe');

    res.status(201).json({
      status: 'ok',
      data: {
        resumed: false,
        session: sanitizeCookingSession(populated || created),
      },
    });
  } catch (error) {
    next(error);
  }
};

export const getCookingSessionById = async (req, res, next) => {
  try {
    const { sessionId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(sessionId)) {
      throw new AppError('Invalid cooking session ID.', 400);
    }

    const session = await CookingSession.findOne({
      _id: sessionId,
      household: req.household._id,
      user: req.user._id,
    }).populate('recipe');

    if (!session) {
      throw new AppError(
        'Cooking session not found in this household for your account.',
        404
      );
    }

    res.status(200).json({
      status: 'ok',
      data: {
        session: sanitizeCookingSession(session),
      },
    });
  } catch (error) {
    next(error);
  }
};

export const updateCookingSession = async (req, res, next) => {
  try {
    const { sessionId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(sessionId)) {
      throw new AppError('Invalid cooking session ID.', 400);
    }

    const updates = validateUpdateCookingSessionInput(req.body);

    const session = await CookingSession.findOne({
      _id: sessionId,
      household: req.household._id,
      user: req.user._id,
    }).populate('recipe');

    if (!session) {
      throw new AppError(
        'Cooking session not found in this household for your account.',
        404
      );
    }

    const recipeStepsCount =
      session.recipe?.instructions?.length || session.totalSteps;
    session.totalSteps = Math.max(1, recipeStepsCount);

    if (updates.restart) {
      session.currentStepIndex = 0;
      session.completedSteps = [];
      session.status = 'active';
      session.completedAt = null;
      session.abandonedAt = null;
      session.startedAt = new Date();
    }

    if (updates.servings !== undefined) {
      session.servings = updates.servings;
    }

    if (updates.currentStepIndex !== undefined) {
      if (updates.currentStepIndex >= session.totalSteps) {
        throw new AppError(
          `Current step index (${updates.currentStepIndex}) exceeds recipe step count (${session.totalSteps}).`,
          400
        );
      }
      session.currentStepIndex = updates.currentStepIndex;
    }

    if (updates.completedSteps !== undefined) {
      const invalidStep = updates.completedSteps.find(
        (idx) => idx < 0 || idx >= session.totalSteps
      );
      if (invalidStep !== undefined) {
        throw new AppError(
          `Completed step index (${invalidStep}) is out of range for this recipe.`,
          400
        );
      }
      session.completedSteps = updates.completedSteps;
    }

    if (updates.toggleStepIndex !== undefined) {
      if (updates.toggleStepIndex >= session.totalSteps) {
        throw new AppError(
          `Step index (${updates.toggleStepIndex}) is out of range for this recipe.`,
          400
        );
      }
      const existingSet = new Set(session.completedSteps || []);
      if (existingSet.has(updates.toggleStepIndex)) {
        existingSet.delete(updates.toggleStepIndex);
      } else {
        existingSet.add(updates.toggleStepIndex);
      }
      session.completedSteps = [...existingSet].sort((a, b) => a - b);
    }

    if (updates.status !== undefined && !updates.restart) {
      session.status = updates.status;
      if (updates.status === 'completed') {
        session.completedAt = new Date();
        session.abandonedAt = null;
      } else if (updates.status === 'abandoned') {
        session.abandonedAt = new Date();
      } else if (updates.status === 'active') {
        session.completedAt = null;
        session.abandonedAt = null;
      }
    }

    session.lastActivityAt = new Date();
    await session.save();

    res.status(200).json({
      status: 'ok',
      data: {
        session: sanitizeCookingSession(session),
      },
    });
  } catch (error) {
    next(error);
  }
};
