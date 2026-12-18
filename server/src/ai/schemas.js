import { z } from 'zod';
import { RECIPE_CATEGORIES } from '../models/Recipe.js';
import { MEAL_TYPES } from '../models/MealPlan.js';

const stringArrayFromInput = z.preprocess((value) => {
  if (value === undefined || value === null || value === '') {
    return [];
  }
  if (Array.isArray(value)) {
    return value.map((item) => String(item).trim()).filter(Boolean);
  }
  if (typeof value === 'string') {
    return value
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean);
  }
  return value;
}, z.array(z.string().min(1).max(80)).max(50));

const optionalBudgetSchema = z.preprocess((value) => {
  if (value === undefined || value === null || value === '') {
    return null;
  }
  if (typeof value === 'number') {
    return Number.isFinite(value) && value >= 0 ? String(value) : value;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    return trimmed || null;
  }
  return value;
}, z.union([z.string().min(1).max(60), z.null()]));

export const aiMealPlanRequestSchema = z
  .object({
    prompt: z.string().trim().max(1000).optional().default(''),
    dishName: z.string().trim().max(120).optional().default(''),
    householdId: z.string().trim().optional(),
    peopleCount: z.preprocess(
      (val) => (val === undefined || val === null || val === '' ? undefined : val),
      z.coerce.number().int().min(1).max(100).optional()
    ),
    budget: optionalBudgetSchema.optional().default(null),
    availableIngredients: stringArrayFromInput.optional().default([]),
    preferences: stringArrayFromInput.optional().default([]),
    mealType: z
      .preprocess(
        (val) =>
          typeof val === 'string' && val.trim()
            ? val.trim().toLowerCase()
            : undefined,
        z.enum(MEAL_TYPES).optional()
      )
      .optional(),
  })
  .refine((data) => Boolean(data.prompt || data.dishName), {
    message: 'Provide either a meal request prompt or a dish name.',
    path: ['prompt'],
  });

const normalizedCategory = z.preprocess(
  (val) => (typeof val === 'string' ? val.trim().toLowerCase() : val),
  z.enum(RECIPE_CATEGORIES)
);

export const aiIngredientSchema = z.object({
  name: z.string().trim().min(1).max(100),
  quantity: z.coerce.number().min(0).max(100000),
  unit: z.string().trim().max(40).optional().default(''),
});

export const aiRecipeSchema = z.object({
  name: z.string().trim().min(2).max(120),
  description: z.string().trim().max(1000).optional().default(''),
  category: normalizedCategory,
  cuisine: z.string().trim().min(1).max(60).optional().default('General'),
  preparationTime: z.coerce.number().min(0).max(1440),
  cookingTime: z.coerce.number().min(0).max(1440),
  servings: z.coerce.number().int().min(1).max(100),
  dietaryTags: z
    .array(z.string().trim().min(1).max(40))
    .max(20)
    .optional()
    .default([])
    .transform((tags) => [...new Set(tags.map((tag) => tag.toLowerCase()))]),
  ingredients: z.array(aiIngredientSchema).min(1).max(100),
  instructions: z.array(z.string().trim().min(1).max(1000)).min(1).max(100),
});

export const aiAlternativeSchema = z.object({
  title: z.string().trim().min(1).max(120),
  reason: z.string().trim().min(1).max(300),
  substitutionSummary: z.string().trim().max(300).optional().default(''),
  ingredients: z.array(aiIngredientSchema).max(50).optional().default([]),
});

export const aiMealPlanOutputSchema = z.object({
  recipe: aiRecipeSchema,
  alternatives: z.array(aiAlternativeSchema).max(5).optional().default([]),
  notes: z.string().trim().max(500).optional().default(''),
});
