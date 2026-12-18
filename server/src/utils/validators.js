import mongoose from 'mongoose';
import AppError from './AppError.js';
import { normalizeInviteCode } from './inviteCode.js';
import { RECIPE_CATEGORIES } from '../models/Recipe.js';
import { MEAL_TYPES } from '../models/MealPlan.js';
import { PANTRY_CATEGORIES } from './ingredients.js';
import { GROCERY_STATUSES } from '../models/GroceryItem.js';
import { SUPPORTED_CURRENCIES } from '../models/IngredientPrice.js';
import { BUDGET_PERIOD_TYPES } from '../models/HouseholdBudget.js';
import { SPLIT_METHODS } from '../models/Expense.js';
import { COOKING_SESSION_STATUSES } from '../models/CookingSession.js';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DATE_ONLY_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/;

const requireNonEmptyString = (value, fieldName) => {
  if (typeof value !== 'string' || !value.trim()) {
    throw new AppError(`${fieldName} is required.`, 400);
  }
  return value.trim();
};

export const validateRegisterInput = (body = {}) => {
  const name = requireNonEmptyString(body.name, 'Name');
  if (name.length < 2 || name.length > 80) {
    throw new AppError('Name must be between 2 and 80 characters.', 400);
  }

  const email = requireNonEmptyString(body.email, 'Email').toLowerCase();
  if (!EMAIL_REGEX.test(email)) {
    throw new AppError('Please provide a valid email address.', 400);
  }

  if (typeof body.password !== 'string' || body.password.length < 8) {
    throw new AppError('Password must be at least 8 characters long.', 400);
  }
  if (body.password.length > 128) {
    throw new AppError('Password must be at most 128 characters long.', 400);
  }

  return { name, email, password: body.password };
};

export const validateLoginInput = (body = {}) => {
  const email = requireNonEmptyString(body.email, 'Email').toLowerCase();
  if (!EMAIL_REGEX.test(email)) {
    throw new AppError('Please provide a valid email address.', 400);
  }

  if (typeof body.password !== 'string' || !body.password) {
    throw new AppError('Password is required.', 400);
  }

  return { email, password: body.password };
};

export const validateCreateHouseholdInput = (body = {}) => {
  const name = requireNonEmptyString(body.name, 'Household name');
  if (name.length < 2 || name.length > 100) {
    throw new AppError('Household name must be between 2 and 100 characters.', 400);
  }

  let description = '';
  if (body.description !== undefined && body.description !== null) {
    if (typeof body.description !== 'string') {
      throw new AppError('Household description must be a string.', 400);
    }
    description = body.description.trim();
    if (description.length > 300) {
      throw new AppError('Household description must be at most 300 characters.', 400);
    }
  }

  return { name, description };
};

export const validateJoinHouseholdInput = (body = {}) => {
  const rawCode = requireNonEmptyString(body.inviteCode, 'Invite code');
  const inviteCode = normalizeInviteCode(rawCode);

  if (inviteCode.length < 6 || inviteCode.length > 16 || !/^[A-Z0-9]+$/.test(inviteCode)) {
    throw new AppError('Invite code format is invalid.', 400);
  }

  return { inviteCode };
};

const parseNumberField = (value, fieldName, { min = 0, max = Number.MAX_SAFE_INTEGER, integer = false } = {}) => {
  if (typeof value === 'boolean' || value === null || value === undefined || value === '') {
    throw new AppError(`${fieldName} is required.`, 400);
  }
  const num = Number(value);
  if (!Number.isFinite(num)) {
    throw new AppError(`${fieldName} must be a valid number.`, 400);
  }
  if (integer && !Number.isInteger(num)) {
    throw new AppError(`${fieldName} must be a whole number.`, 400);
  }
  if (num < min || num > max) {
    throw new AppError(`${fieldName} must be between ${min} and ${max}.`, 400);
  }
  return num;
};

const validateImageUrl = (value) => {
  if (value === undefined || value === null || value === '') {
    return '';
  }
  if (typeof value !== 'string') {
    throw new AppError('Image must be a URL string.', 400);
  }
  const trimmed = value.trim();
  if (!trimmed) {
    return '';
  }
  if (trimmed.length > 500) {
    throw new AppError('Image URL must be at most 500 characters.', 400);
  }
  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new AppError('Image must be a valid HTTP or HTTPS URL.', 400);
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new AppError('Image URL must use http or https protocol.', 400);
  }
  return trimmed;
};

const validateIngredientsList = (ingredients) => {
  if (!Array.isArray(ingredients) || ingredients.length === 0) {
    throw new AppError('At least one ingredient is required.', 400);
  }
  if (ingredients.length > 100) {
    throw new AppError('Ingredients list cannot exceed 100 items.', 400);
  }

  return ingredients.map((item, idx) => {
    if (!item || typeof item !== 'object') {
      throw new AppError(`Ingredient #${idx + 1} must be an object.`, 400);
    }
    const name = requireNonEmptyString(item.name, `Ingredient #${idx + 1} name`);
    if (name.length > 100) {
      throw new AppError(`Ingredient #${idx + 1} name must be at most 100 characters.`, 400);
    }
    const quantity = parseNumberField(item.quantity, `Ingredient #${idx + 1} quantity`, {
      min: 0,
      max: 100000,
    });

    let unit = '';
    if (item.unit !== undefined && item.unit !== null) {
      if (typeof item.unit !== 'string') {
        throw new AppError(`Ingredient #${idx + 1} unit must be a string.`, 400);
      }
      unit = item.unit.trim();
      if (unit.length > 40) {
        throw new AppError(`Ingredient #${idx + 1} unit must be at most 40 characters.`, 400);
      }
    }

    return { name, quantity, unit };
  });
};

const validateInstructionsList = (instructions) => {
  if (!Array.isArray(instructions) || instructions.length === 0) {
    throw new AppError('At least one instruction step is required.', 400);
  }
  if (instructions.length > 100) {
    throw new AppError('Instructions list cannot exceed 100 steps.', 400);
  }

  return instructions.map((step, idx) => {
    const trimmed = requireNonEmptyString(step, `Instruction step #${idx + 1}`);
    if (trimmed.length > 1000) {
      throw new AppError(`Instruction step #${idx + 1} must be at most 1000 characters.`, 400);
    }
    return trimmed;
  });
};

const validateDietaryTagsList = (dietaryTags) => {
  if (dietaryTags === undefined || dietaryTags === null) {
    return [];
  }
  if (!Array.isArray(dietaryTags)) {
    throw new AppError('Dietary tags must be an array of strings.', 400);
  }
  const normalized = [];
  const seen = new Set();
  for (const tag of dietaryTags) {
    if (typeof tag !== 'string') {
      throw new AppError('Each dietary tag must be a string.', 400);
    }
    const clean = tag.trim().toLowerCase();
    if (clean && clean.length <= 40 && !seen.has(clean)) {
      seen.add(clean);
      normalized.push(clean);
    }
  }
  return normalized;
};

export const validateCreateRecipeInput = (body = {}) => {
  const name = requireNonEmptyString(body.name, 'Recipe name');
  if (name.length < 2 || name.length > 120) {
    throw new AppError('Recipe name must be between 2 and 120 characters.', 400);
  }

  let description = '';
  if (body.description !== undefined && body.description !== null) {
    if (typeof body.description !== 'string') {
      throw new AppError('Description must be a string.', 400);
    }
    description = body.description.trim();
    if (description.length > 1000) {
      throw new AppError('Description must be at most 1000 characters.', 400);
    }
  }

  const category = requireNonEmptyString(body.category, 'Category').toLowerCase();
  if (!RECIPE_CATEGORIES.includes(category)) {
    throw new AppError(`Category must be one of: ${RECIPE_CATEGORIES.join(', ')}.`, 400);
  }

  let cuisine = 'General';
  if (body.cuisine !== undefined && body.cuisine !== null && String(body.cuisine).trim() !== '') {
    if (typeof body.cuisine !== 'string') {
      throw new AppError('Cuisine must be a string.', 400);
    }
    cuisine = body.cuisine.trim();
    if (cuisine.length > 60) {
      throw new AppError('Cuisine must be at most 60 characters.', 400);
    }
  }

  const ingredients = validateIngredientsList(body.ingredients);
  const instructions = validateInstructionsList(body.instructions);
  const preparationTime = parseNumberField(body.preparationTime, 'Preparation time', {
    min: 0,
    max: 1440,
  });
  const cookingTime = parseNumberField(body.cookingTime, 'Cooking time', {
    min: 0,
    max: 1440,
  });
  const servings = parseNumberField(body.servings, 'Servings', {
    min: 1,
    max: 100,
    integer: true,
  });
  const dietaryTags = validateDietaryTagsList(body.dietaryTags);
  const image = validateImageUrl(body.image);

  return {
    name,
    description,
    category,
    cuisine,
    ingredients,
    instructions,
    preparationTime,
    cookingTime,
    servings,
    dietaryTags,
    image,
  };
};

export const validateUpdateRecipeInput = (body = {}) => {
  const updates = {};

  if (body.name !== undefined) {
    const name = requireNonEmptyString(body.name, 'Recipe name');
    if (name.length < 2 || name.length > 120) {
      throw new AppError('Recipe name must be between 2 and 120 characters.', 400);
    }
    updates.name = name;
  }

  if (body.description !== undefined) {
    if (body.description === null) {
      updates.description = '';
    } else if (typeof body.description !== 'string') {
      throw new AppError('Description must be a string.', 400);
    } else {
      const description = body.description.trim();
      if (description.length > 1000) {
        throw new AppError('Description must be at most 1000 characters.', 400);
      }
      updates.description = description;
    }
  }

  if (body.category !== undefined) {
    const category = requireNonEmptyString(body.category, 'Category').toLowerCase();
    if (!RECIPE_CATEGORIES.includes(category)) {
      throw new AppError(`Category must be one of: ${RECIPE_CATEGORIES.join(', ')}.`, 400);
    }
    updates.category = category;
  }

  if (body.cuisine !== undefined) {
    if (typeof body.cuisine !== 'string') {
      throw new AppError('Cuisine must be a string.', 400);
    }
    const cuisine = body.cuisine.trim() || 'General';
    if (cuisine.length > 60) {
      throw new AppError('Cuisine must be at most 60 characters.', 400);
    }
    updates.cuisine = cuisine;
  }

  if (body.ingredients !== undefined) {
    updates.ingredients = validateIngredientsList(body.ingredients);
  }

  if (body.instructions !== undefined) {
    updates.instructions = validateInstructionsList(body.instructions);
  }

  if (body.preparationTime !== undefined) {
    updates.preparationTime = parseNumberField(body.preparationTime, 'Preparation time', {
      min: 0,
      max: 1440,
    });
  }

  if (body.cookingTime !== undefined) {
    updates.cookingTime = parseNumberField(body.cookingTime, 'Cooking time', {
      min: 0,
      max: 1440,
    });
  }

  if (body.servings !== undefined) {
    updates.servings = parseNumberField(body.servings, 'Servings', {
      min: 1,
      max: 100,
      integer: true,
    });
  }

  if (body.dietaryTags !== undefined) {
    updates.dietaryTags = validateDietaryTagsList(body.dietaryTags);
  }

  if (body.image !== undefined) {
    updates.image = validateImageUrl(body.image);
  }

  if (Object.keys(updates).length === 0) {
    throw new AppError('At least one recipe field must be provided to update.', 400);
  }

  return updates;
};

export const parseIsoDateOnly = (value, fieldName = 'Date') => {
  const raw = requireNonEmptyString(value, fieldName);
  const match = DATE_ONLY_REGEX.exec(raw);
  if (!match) {
    throw new AppError(`${fieldName} must be in YYYY-MM-DD format.`, 400);
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const parsed = new Date(Date.UTC(year, month - 1, day));

  if (
    parsed.getUTCFullYear() !== year ||
    parsed.getUTCMonth() !== month - 1 ||
    parsed.getUTCDate() !== day
  ) {
    throw new AppError(`${fieldName} is not a valid calendar date.`, 400);
  }

  return parsed;
};

export const formatDateOnly = (date) => {
  const d = new Date(date);
  return d.toISOString().slice(0, 10);
};

export const getDefaultWeekStart = () => {
  const now = new Date();
  const utcDay = now.getUTCDay();
  const diffToMonday = utcDay === 0 ? -6 : 1 - utcDay;
  return new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + diffToMonday)
  );
};

const validateMealPlanSlotFields = (body = {}) => {
  const date = parseIsoDateOnly(body.date, 'Meal date');
  const mealType = requireNonEmptyString(body.mealType, 'Meal type').toLowerCase();
  if (!MEAL_TYPES.includes(mealType)) {
    throw new AppError(`Meal type must be one of: ${MEAL_TYPES.join(', ')}.`, 400);
  }

  let servings;
  if (body.servings !== undefined && body.servings !== null && body.servings !== '') {
    servings = parseNumberField(body.servings, 'Servings', {
      min: 1,
      max: 100,
      integer: true,
    });
  }

  let notes = '';
  if (body.notes !== undefined && body.notes !== null) {
    if (typeof body.notes !== 'string') {
      throw new AppError('Notes must be a string.', 400);
    }
    notes = body.notes.trim();
    if (notes.length > 300) {
      throw new AppError('Notes must be at most 300 characters.', 400);
    }
  }

  return { date, mealType, servings, notes };
};

export const validateCreateMealPlanInput = (body = {}) => {
  const recipeId = requireNonEmptyString(body.recipeId, 'Recipe ID');
  if (!mongoose.Types.ObjectId.isValid(recipeId)) {
    throw new AppError('Invalid recipe ID.', 400);
  }

  return {
    recipeId,
    ...validateMealPlanSlotFields(body),
  };
};

export const validateSaveRecipeMealPlanInput = (body = {}) => {
  if (!body || typeof body !== 'object' || !body.recipe || typeof body.recipe !== 'object') {
    throw new AppError('Recipe data is required.', 400);
  }

  const recipe = validateCreateRecipeInput(body.recipe);
  return {
    recipe,
    ...validateMealPlanSlotFields(body),
  };
};

export const validateUpdateMealPlanInput = (body = {}) => {
  const updates = {};

  if (body.recipeId !== undefined) {
    const recipeId = requireNonEmptyString(body.recipeId, 'Recipe ID');
    if (!mongoose.Types.ObjectId.isValid(recipeId)) {
      throw new AppError('Invalid recipe ID.', 400);
    }
    updates.recipeId = recipeId;
  }

  if (body.date !== undefined) {
    updates.date = parseIsoDateOnly(body.date, 'Meal date');
  }

  if (body.mealType !== undefined) {
    const mealType = requireNonEmptyString(body.mealType, 'Meal type').toLowerCase();
    if (!MEAL_TYPES.includes(mealType)) {
      throw new AppError(`Meal type must be one of: ${MEAL_TYPES.join(', ')}.`, 400);
    }
    updates.mealType = mealType;
  }

  if (body.servings !== undefined) {
    updates.servings = parseNumberField(body.servings, 'Servings', {
      min: 1,
      max: 100,
      integer: true,
    });
  }

  if (body.notes !== undefined) {
    if (body.notes === null) {
      updates.notes = '';
    } else if (typeof body.notes !== 'string') {
      throw new AppError('Notes must be a string.', 400);
    } else {
      const notes = body.notes.trim();
      if (notes.length > 300) {
        throw new AppError('Notes must be at most 300 characters.', 400);
      }
      updates.notes = notes;
    }
  }

  if (Object.keys(updates).length === 0) {
    throw new AppError('At least one meal plan field must be provided to update.', 400);
  }

  return updates;
};

export const validateCreatePantryItemInput = (body = {}) => {
  const name = requireNonEmptyString(body.name, 'Ingredient name');
  if (name.length > 100) {
    throw new AppError('Ingredient name must be at most 100 characters.', 400);
  }

  const quantity = parseNumberField(body.quantity, 'Quantity', {
    min: 0,
    max: 1000000,
  });

  let unit = '';
  if (body.unit !== undefined && body.unit !== null) {
    if (typeof body.unit !== 'string') {
      throw new AppError('Unit must be a string.', 400);
    }
    unit = body.unit.trim();
    if (unit.length > 40) {
      throw new AppError('Unit must be at most 40 characters.', 400);
    }
  }

  let category = 'other';
  if (body.category !== undefined && body.category !== null && String(body.category).trim() !== '') {
    if (typeof body.category !== 'string') {
      throw new AppError('Category must be a string.', 400);
    }
    category = body.category.trim().toLowerCase();
    if (!PANTRY_CATEGORIES.includes(category)) {
      throw new AppError(`Category must be one of: ${PANTRY_CATEGORIES.join(', ')}.`, 400);
    }
  }

  const merge = Boolean(body.merge);

  return { name, quantity, unit, category, merge };
};

export const validateUpdatePantryItemInput = (body = {}) => {
  const updates = {};

  if (body.name !== undefined) {
    const name = requireNonEmptyString(body.name, 'Ingredient name');
    if (name.length > 100) {
      throw new AppError('Ingredient name must be at most 100 characters.', 400);
    }
    updates.name = name;
  }

  if (body.quantity !== undefined) {
    updates.quantity = parseNumberField(body.quantity, 'Quantity', {
      min: 0,
      max: 1000000,
    });
  }

  if (body.unit !== undefined) {
    if (body.unit === null) {
      updates.unit = '';
    } else if (typeof body.unit !== 'string') {
      throw new AppError('Unit must be a string.', 400);
    } else {
      const unit = body.unit.trim();
      if (unit.length > 40) {
        throw new AppError('Unit must be at most 40 characters.', 400);
      }
      updates.unit = unit;
    }
  }

  if (body.category !== undefined) {
    const category = requireNonEmptyString(body.category, 'Category').toLowerCase();
    if (!PANTRY_CATEGORIES.includes(category)) {
      throw new AppError(`Category must be one of: ${PANTRY_CATEGORIES.join(', ')}.`, 400);
    }
    updates.category = category;
  }

  if (Object.keys(updates).length === 0) {
    throw new AppError('At least one pantry item field must be provided to update.', 400);
  }

  return updates;
};

export const validateGenerateGroceryListInput = (body = {}) => {
  let mealPlanIds;
  if (body.mealPlanIds !== undefined && body.mealPlanIds !== null) {
    if (!Array.isArray(body.mealPlanIds)) {
      throw new AppError('mealPlanIds must be an array of meal plan IDs.', 400);
    }
    mealPlanIds = body.mealPlanIds.map((id) => {
      const trimmed = String(id || '').trim();
      if (!mongoose.Types.ObjectId.isValid(trimmed)) {
        throw new AppError('mealPlanIds contains an invalid meal plan ID.', 400);
      }
      return trimmed;
    });
  }

  let weekStart;
  if (body.weekStart !== undefined && body.weekStart !== null && body.weekStart !== '') {
    weekStart = parseIsoDateOnly(body.weekStart, 'weekStart');
  }

  return { mealPlanIds, weekStart };
};

export const validateUpdateGroceryItemInput = (body = {}) => {
  const updates = {};

  if (body.status !== undefined) {
    const status = requireNonEmptyString(body.status, 'Status').toLowerCase();
    if (!GROCERY_STATUSES.includes(status)) {
      throw new AppError(`Status must be one of: ${GROCERY_STATUSES.join(', ')}.`, 400);
    }
    updates.status = status;
  }

  if (body.assignedTo !== undefined) {
    if (body.assignedTo === null || body.assignedTo === '') {
      updates.assignedTo = null;
    } else {
      const memberId = String(body.assignedTo).trim();
      if (!mongoose.Types.ObjectId.isValid(memberId)) {
        throw new AppError('Invalid assigned member ID.', 400);
      }
      updates.assignedTo = memberId;
    }
  }

  if (Object.keys(updates).length === 0) {
    throw new AppError('Provide status or assignedTo to update.', 400);
  }

  return updates;
};

const parseCurrencyField = (value, defaultCurrency = 'INR') => {
  if (value === undefined || value === null || String(value).trim() === '') {
    return defaultCurrency;
  }
  if (typeof value !== 'string') {
    throw new AppError('Currency must be a string.', 400);
  }
  const currency = value.trim().toUpperCase();
  if (!SUPPORTED_CURRENCIES.includes(currency)) {
    throw new AppError(
      `Currency must be one of: ${SUPPORTED_CURRENCIES.join(', ')}.`,
      400
    );
  }
  return currency;
};

export const validateCreateIngredientPriceInput = (body = {}) => {
  const name = requireNonEmptyString(body.name, 'Ingredient name');
  if (name.length > 100) {
    throw new AppError('Ingredient name must be at most 100 characters.', 400);
  }

  const priceAmount = parseNumberField(body.priceAmount, 'Price amount', {
    min: 0,
    max: 10000000,
  });

  const basisQuantity = parseNumberField(body.basisQuantity, 'Basis quantity', {
    min: 0.001,
    max: 100000,
  });

  let basisUnit = '';
  if (body.basisUnit !== undefined && body.basisUnit !== null) {
    if (typeof body.basisUnit !== 'string') {
      throw new AppError('Basis unit must be a string.', 400);
    }
    basisUnit = body.basisUnit.trim();
    if (basisUnit.length > 40) {
      throw new AppError('Basis unit must be at most 40 characters.', 400);
    }
  }

  const currency = parseCurrencyField(body.currency, 'INR');

  let source = 'user-entered';
  if (body.source !== undefined && body.source !== null && String(body.source).trim() !== '') {
    if (typeof body.source !== 'string') {
      throw new AppError('Price source must be a string.', 400);
    }
    source = body.source.trim();
    if (source.length > 100) {
      throw new AppError('Price source must be at most 100 characters.', 400);
    }
  }

  return { name, priceAmount, basisQuantity, basisUnit, currency, source };
};

export const validateUpdateIngredientPriceInput = (body = {}) => {
  const updates = {};

  if (body.name !== undefined) {
    const name = requireNonEmptyString(body.name, 'Ingredient name');
    if (name.length > 100) {
      throw new AppError('Ingredient name must be at most 100 characters.', 400);
    }
    updates.name = name;
  }

  if (body.priceAmount !== undefined) {
    updates.priceAmount = parseNumberField(body.priceAmount, 'Price amount', {
      min: 0,
      max: 10000000,
    });
  }

  if (body.basisQuantity !== undefined) {
    updates.basisQuantity = parseNumberField(body.basisQuantity, 'Basis quantity', {
      min: 0.001,
      max: 100000,
    });
  }

  if (body.basisUnit !== undefined) {
    if (body.basisUnit === null) {
      updates.basisUnit = '';
    } else if (typeof body.basisUnit !== 'string') {
      throw new AppError('Basis unit must be a string.', 400);
    } else {
      const basisUnit = body.basisUnit.trim();
      if (basisUnit.length > 40) {
        throw new AppError('Basis unit must be at most 40 characters.', 400);
      }
      updates.basisUnit = basisUnit;
    }
  }

  if (body.currency !== undefined) {
    updates.currency = parseCurrencyField(body.currency, 'INR');
  }

  if (body.source !== undefined) {
    if (body.source === null) {
      updates.source = 'user-entered';
    } else if (typeof body.source !== 'string') {
      throw new AppError('Price source must be a string.', 400);
    } else {
      const source = body.source.trim() || 'user-entered';
      if (source.length > 100) {
        throw new AppError('Price source must be at most 100 characters.', 400);
      }
      updates.source = source;
    }
  }

  if (Object.keys(updates).length === 0) {
    throw new AppError('At least one ingredient price field must be provided to update.', 400);
  }

  return updates;
};

export const validateUpsertBudgetInput = (body = {}) => {
  const periodType = requireNonEmptyString(body.periodType, 'Budget period type').toLowerCase();
  if (!BUDGET_PERIOD_TYPES.includes(periodType)) {
    throw new AppError(
      `Budget period type must be one of: ${BUDGET_PERIOD_TYPES.join(', ')}.`,
      400
    );
  }

  const amount = parseNumberField(body.amount, 'Budget amount', {
    min: 0,
    max: 100000000,
  });

  const currency = parseCurrencyField(body.currency, 'INR');

  return { periodType, amount, currency };
};

const parseObjectIdField = (value, fieldName) => {
  const id = requireNonEmptyString(value, fieldName);
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError(`Invalid ${fieldName}.`, 400);
  }
  return id;
};

const parseLinkedGroceryItemsField = (rawIds) => {
  if (rawIds === undefined || rawIds === null) return [];
  if (!Array.isArray(rawIds)) {
    throw new AppError('linkedGroceryItems must be an array of grocery item IDs.', 400);
  }
  if (rawIds.length > 100) {
    throw new AppError('linkedGroceryItems cannot exceed 100 items.', 400);
  }
  const unique = [];
  const seen = new Set();
  for (const raw of rawIds) {
    const id = parseObjectIdField(String(raw ?? ''), 'linked grocery item ID');
    if (!seen.has(id)) {
      seen.add(id);
      unique.push(id);
    }
  }
  return unique;
};

const parseSplitsPayload = (body = {}) => {
  const splitMethod = requireNonEmptyString(
    body.splitMethod || 'equal',
    'Split method'
  ).toLowerCase();

  if (!SPLIT_METHODS.includes(splitMethod)) {
    throw new AppError(`Split method must be one of: ${SPLIT_METHODS.join(', ')}.`, 400);
  }

  let participantIds = [];
  let customSplits = [];

  if (splitMethod === 'equal') {
    const rawParticipants = body.participantIds ?? body.participants;
    if (!Array.isArray(rawParticipants) || rawParticipants.length === 0) {
      throw new AppError('At least one participant is required for equal split.', 400);
    }
    if (rawParticipants.length > 100) {
      throw new AppError('Too many split participants.', 400);
    }
    participantIds = rawParticipants.map((item) => {
      const candidate =
        typeof item === 'object' && item !== null ? item.userId || item.user || item.id : item;
      return parseObjectIdField(String(candidate ?? ''), 'participant user ID');
    });
  } else {
    const rawSplits = body.splits;
    if (!Array.isArray(rawSplits) || rawSplits.length === 0) {
      throw new AppError('Custom split requires an array of splits.', 400);
    }
    if (rawSplits.length > 100) {
      throw new AppError('Too many custom split entries.', 400);
    }
    customSplits = rawSplits.map((entry, idx) => {
      if (!entry || typeof entry !== 'object') {
        throw new AppError(`Split entry #${idx + 1} must be an object.`, 400);
      }
      const userId = parseObjectIdField(
        String(entry.userId ?? entry.user ?? ''),
        `split entry #${idx + 1} user ID`
      );
      const shareAmount = parseNumberField(
        entry.shareAmount,
        `Split entry #${idx + 1} share amount`,
        { min: 0, max: 100000000 }
      );
      return { userId, shareAmount };
    });
  }

  return { splitMethod, participantIds, customSplits };
};

export const validateCreateExpenseInput = (body = {}) => {
  const description = requireNonEmptyString(body.description, 'Expense description');
  if (description.length > 200) {
    throw new AppError('Expense description must be at most 200 characters.', 400);
  }

  const totalAmount = parseNumberField(body.totalAmount, 'Total amount', {
    min: 0.01,
    max: 100000000,
  });

  const currency = parseCurrencyField(body.currency, 'INR');
  const paidBy = parseObjectIdField(String(body.paidBy ?? ''), 'paidBy user ID');

  const expenseDate =
    body.expenseDate !== undefined && body.expenseDate !== null && String(body.expenseDate).trim() !== ''
      ? parseIsoDateOnly(body.expenseDate, 'Expense date')
      : new Date();

  const linkedGroceryItems = parseLinkedGroceryItemsField(body.linkedGroceryItems);
  const { splitMethod, participantIds, customSplits } = parseSplitsPayload(body);

  return {
    description,
    totalAmount,
    currency,
    paidBy,
    expenseDate,
    linkedGroceryItems,
    splitMethod,
    participantIds,
    customSplits,
  };
};

export const validateUpdateExpenseInput = (body = {}) => {
  const updates = {};

  if (body.description !== undefined) {
    const description = requireNonEmptyString(body.description, 'Expense description');
    if (description.length > 200) {
      throw new AppError('Expense description must be at most 200 characters.', 400);
    }
    updates.description = description;
  }

  if (body.totalAmount !== undefined) {
    updates.totalAmount = parseNumberField(body.totalAmount, 'Total amount', {
      min: 0.01,
      max: 100000000,
    });
  }

  if (body.currency !== undefined) {
    updates.currency = parseCurrencyField(body.currency, 'INR');
  }

  if (body.paidBy !== undefined) {
    updates.paidBy = parseObjectIdField(String(body.paidBy ?? ''), 'paidBy user ID');
  }

  if (body.expenseDate !== undefined) {
    updates.expenseDate = parseIsoDateOnly(body.expenseDate, 'Expense date');
  }

  if (body.linkedGroceryItems !== undefined) {
    updates.linkedGroceryItems = parseLinkedGroceryItemsField(body.linkedGroceryItems);
  }

  if (
    body.splitMethod !== undefined ||
    body.participantIds !== undefined ||
    body.participants !== undefined ||
    body.splits !== undefined
  ) {
    updates.splitInput = parseSplitsPayload({
      splitMethod: body.splitMethod,
      participantIds: body.participantIds,
      participants: body.participants,
      splits: body.splits,
    });
  }

  if (Object.keys(updates).length === 0) {
    throw new AppError('At least one expense field must be provided to update.', 400);
  }

  return updates;
};

export const validateCreateSettlementInput = (body = {}) => {
  const payer = parseObjectIdField(String(body.payer ?? ''), 'payer user ID');
  const receiver = parseObjectIdField(String(body.receiver ?? ''), 'receiver user ID');

  if (payer === receiver) {
    throw new AppError('Settlement payer and receiver must be different household members.', 400);
  }

  const amount = parseNumberField(body.amount, 'Settlement amount', {
    min: 0.01,
    max: 100000000,
  });

  const currency = parseCurrencyField(body.currency, 'INR');

  const settlementDate =
    body.settlementDate !== undefined &&
    body.settlementDate !== null &&
    String(body.settlementDate).trim() !== ''
      ? parseIsoDateOnly(body.settlementDate, 'Settlement date')
      : new Date();

  let note = '';
  if (body.note !== undefined && body.note !== null) {
    if (typeof body.note !== 'string') {
      throw new AppError('Settlement note must be a string.', 400);
    }
    note = body.note.trim();
    if (note.length > 300) {
      throw new AppError('Settlement note must be at most 300 characters.', 400);
    }
  }

  let idempotencyKey = null;
  if (
    body.idempotencyKey !== undefined &&
    body.idempotencyKey !== null &&
    String(body.idempotencyKey).trim() !== ''
  ) {
    if (typeof body.idempotencyKey !== 'string') {
      throw new AppError('Idempotency key must be a string.', 400);
    }
    idempotencyKey = body.idempotencyKey.trim();
    if (idempotencyKey.length > 120) {
      throw new AppError('Idempotency key must be at most 120 characters.', 400);
    }
  }

  return {
    payer,
    receiver,
    amount,
    currency,
    settlementDate,
    note,
    idempotencyKey,
  };
};

export const validateReverseSettlementInput = (body = {}) => {
  let reversalReason = '';
  if (body.reason !== undefined && body.reason !== null) {
    if (typeof body.reason !== 'string') {
      throw new AppError('Reversal reason must be a string.', 400);
    }
    reversalReason = body.reason.trim();
    if (reversalReason.length > 300) {
      throw new AppError('Reversal reason must be at most 300 characters.', 400);
    }
  }
  return { reversalReason };
};

export const validateStartCookingSessionInput = (body = {}) => {
  const recipeId = parseObjectIdField(String(body.recipeId ?? ''), 'recipe ID');

  let mealPlanId = null;
  if (
    body.mealPlanId !== undefined &&
    body.mealPlanId !== null &&
    String(body.mealPlanId).trim() !== ''
  ) {
    mealPlanId = parseObjectIdField(String(body.mealPlanId), 'meal plan ID');
  }

  let servings;
  if (body.servings !== undefined && body.servings !== null && body.servings !== '') {
    servings = parseNumberField(body.servings, 'Servings', {
      min: 1,
      max: 100,
      integer: true,
    });
  }

  const restart = Boolean(body.restart);

  return { recipeId, mealPlanId, servings, restart };
};

export const validateUpdateCookingSessionInput = (body = {}) => {
  const updates = {};

  if (body.restart !== undefined) {
    updates.restart = Boolean(body.restart);
  }

  if (body.servings !== undefined && body.servings !== null && body.servings !== '') {
    updates.servings = parseNumberField(body.servings, 'Servings', {
      min: 1,
      max: 100,
      integer: true,
    });
  }

  if (body.currentStepIndex !== undefined) {
    updates.currentStepIndex = parseNumberField(
      body.currentStepIndex,
      'Current step index',
      {
        min: 0,
        max: 500,
        integer: true,
      }
    );
  }

  if (body.completedSteps !== undefined) {
    if (!Array.isArray(body.completedSteps)) {
      throw new AppError('completedSteps must be an array of step indices.', 400);
    }
    const unique = new Set();
    for (const rawIdx of body.completedSteps) {
      const idx = parseNumberField(rawIdx, 'Step index', {
        min: 0,
        max: 500,
        integer: true,
      });
      unique.add(idx);
    }
    updates.completedSteps = [...unique].sort((a, b) => a - b);
  }

  if (body.toggleStepIndex !== undefined) {
    updates.toggleStepIndex = parseNumberField(
      body.toggleStepIndex,
      'Toggle step index',
      {
        min: 0,
        max: 500,
        integer: true,
      }
    );
  }

  if (body.status !== undefined) {
    const status = requireNonEmptyString(body.status, 'Session status').toLowerCase();
    if (!COOKING_SESSION_STATUSES.includes(status)) {
      throw new AppError(
        `Session status must be one of: ${COOKING_SESSION_STATUSES.join(', ')}.`,
        400
      );
    }
    updates.status = status;
  }

  if (Object.keys(updates).length === 0) {
    throw new AppError(
      'At least one cooking session field must be provided to update.',
      400
    );
  }

  return updates;
};

export const validateUpdateHouseholdLocationInput = (body = {}) => {
  const location = {};

  if (body.country !== undefined) {
    const country = requireNonEmptyString(String(body.country), 'Country');
    if (country.length > 80) {
      throw new AppError('Country must be at most 80 characters.', 400);
    }
    location.country = country;
  } else {
    location.country = 'India';
  }

  if (body.state !== undefined && body.state !== null) {
    if (typeof body.state !== 'string') {
      throw new AppError('State must be a string.', 400);
    }
    const state = body.state.trim();
    if (state.length > 80) {
      throw new AppError('State must be at most 80 characters.', 400);
    }
    location.state = state;
  } else {
    location.state = '';
  }

  if (body.city !== undefined && body.city !== null) {
    if (typeof body.city !== 'string') {
      throw new AppError('City must be a string.', 400);
    }
    const city = body.city.trim();
    if (city.length > 80) {
      throw new AppError('City must be at most 80 characters.', 400);
    }
    location.city = city;
  } else {
    location.city = '';
  }

  if (body.pincode !== undefined && body.pincode !== null) {
    if (typeof body.pincode !== 'string' && typeof body.pincode !== 'number') {
      throw new AppError('PIN code must be a string.', 400);
    }
    const pincode = String(body.pincode).trim();
    if (pincode.length > 20) {
      throw new AppError('PIN code must be at most 20 characters.', 400);
    }
    if (pincode && !/^[A-Za-z0-9\-\s]{3,20}$/.test(pincode)) {
      throw new AppError('Please provide a valid postal/PIN code.', 400);
    }
    location.pincode = pincode;
  } else {
    location.pincode = '';
  }

  location.currency = parseCurrencyField(body.currency, 'INR');

  return location;
};
