import AppError from '../utils/AppError.js';
import { RECIPE_CATEGORIES } from '../models/Recipe.js';

export const buildMealPlanPrompts = (input) => {
  const systemPrompt = [
    'You are BazaarBol AI Meal Planner, a practical culinary assistant.',
    'Return ONLY a single valid JSON object with no markdown fences and no extra commentary.',
    'Use this exact JSON schema:',
    '{',
    '  "recipe": {',
    '    "name": "string (2-120 chars)",',
    '    "description": "string (short summary)",',
    `    "category": "one of: ${RECIPE_CATEGORIES.join(' | ')}",`,
    '    "cuisine": "string",',
    '    "preparationTime": number (minutes, >= 0),',
    '    "cookingTime": number (minutes, >= 0),',
    '    "servings": integer (>= 1, match requested peopleCount),',
    '    "dietaryTags": ["lowercase string"],',
    '    "ingredients": [{ "name": "string", "quantity": number (>= 0), "unit": "string" }],',
    '    "instructions": ["step 1", "step 2"]',
    '  },',
    '  "alternatives": [',
    '    {',
    '      "title": "string",',
    '      "reason": "string",',
    '      "substitutionSummary": "string",',
    '      "ingredients": [{ "name": "string", "quantity": number (>= 0), "unit": "string" }]',
    '    }',
    '  ],',
    '  "notes": "string (practical cooking or prep tips)"',
    '}',
    'IMPORTANT RULES:',
    '- Automatically extract the dish name, people/servings count, meal category, budget constraints, available ingredients, and dietary preferences from the user natural language request whenever separate fields are omitted.',
    '- Set recipe.servings to the exact people count requested or mentioned in the text (default to 2-4 only if no count is mentioned), and scale all ingredient quantities accurately for those servings.',
    '- Do NOT include price calculations, estimated costs, or currency totals in the JSON.',
    '- If budget guidance is mentioned, prioritize affordable, accessible ingredients and budget-friendly alternatives without inventing prices.',
    '- Suggest 1 to 3 practical alternative dishes or ingredient swaps in "alternatives". EVERY alternative MUST include a COMPLETE, realistic recipe "ingredients" list (all key proteins, carbs/grains, aromatics, fats, vegetables, spices, and seasonings scaled to recipe.servings) so backend cost calculation covers the whole dish fairly.',
  ].join('\n');

  const lines = [
    input.prompt ? `Natural language request: ${input.prompt}` : null,
    input.dishName ? `Requested dish: ${input.dishName}` : null,
    input.peopleCount
      ? `People count (target servings): ${input.peopleCount}`
      : 'People count (target servings): infer from the natural language request (or use a practical default of 2-4 if not mentioned).',
    input.mealType ? `Preferred meal slot/category: ${input.mealType}` : null,
    input.budget ? `Budget guidance (do not compute prices): ${input.budget}` : null,
    input.availableIngredients.length > 0
      ? `Available ingredients to prioritize: ${input.availableIngredients.join(', ')}`
      : null,
    input.preferences.length > 0
      ? `Dietary & taste preferences: ${input.preferences.join(', ')}`
      : null,
  ].filter(Boolean);

  return {
    systemPrompt,
    userPrompt: lines.join('\n'),
  };
};

export const extractJsonFromAiText = (rawText) => {
  if (typeof rawText !== 'string' || !rawText.trim()) {
    throw new AppError('AI provider returned an empty response.', 502);
  }

  let cleaned = rawText.trim();
  const fencedMatch = cleaned.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  if (fencedMatch) {
    cleaned = fencedMatch[1].trim();
  }

  try {
    return JSON.parse(cleaned);
  } catch {
    throw new AppError('AI provider returned malformed JSON.', 502);
  }
};
