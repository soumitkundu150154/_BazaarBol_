import { useState } from 'react';
import { RECIPE_CATEGORIES } from '../utils/mealUtils';

const createEmptyIngredient = () => ({ name: '', quantity: '', unit: '' });

export default function RecipeForm({
  initialRecipe = null,
  onSubmit,
  onCancel,
  submitLabel = 'Save Recipe',
}) {
  const [name, setName] = useState(initialRecipe?.name || '');
  const [description, setDescription] = useState(initialRecipe?.description || '');
  const [category, setCategory] = useState(initialRecipe?.category || 'dinner');
  const [cuisine, setCuisine] = useState(initialRecipe?.cuisine || '');
  const [preparationTime, setPreparationTime] = useState(
    initialRecipe?.preparationTime ?? 15
  );
  const [cookingTime, setCookingTime] = useState(
    initialRecipe?.cookingTime ?? 25
  );
  const [servings, setServings] = useState(initialRecipe?.servings ?? 4);
  const [dietaryTagsText, setDietaryTagsText] = useState(
    Array.isArray(initialRecipe?.dietaryTags)
      ? initialRecipe.dietaryTags.join(', ')
      : ''
  );
  const [image, setImage] = useState(initialRecipe?.image || '');
  const [ingredients, setIngredients] = useState(
    initialRecipe?.ingredients?.length
      ? initialRecipe.ingredients.map((item) => ({
          name: item.name,
          quantity: String(item.quantity),
          unit: item.unit || '',
        }))
      : [createEmptyIngredient()]
  );
  const [instructionsText, setInstructionsText] = useState(
    Array.isArray(initialRecipe?.instructions)
      ? initialRecipe.instructions.join('\n')
      : ''
  );
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleIngredientChange = (index, field, value) => {
    setIngredients((prev) =>
      prev.map((item, idx) => (idx === index ? { ...item, [field]: value } : item))
    );
  };

  const handleAddIngredient = () => {
    setIngredients((prev) => [...prev, createEmptyIngredient()]);
  };

  const handleRemoveIngredient = (index) => {
    setIngredients((prev) =>
      prev.length > 1 ? prev.filter((_, idx) => idx !== index) : prev
    );
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    setError('');

    const parsedIngredients = ingredients
      .filter((item) => item.name.trim() !== '')
      .map((item) => ({
        name: item.name.trim(),
        quantity: Number(item.quantity),
        unit: item.unit.trim(),
      }));

    if (parsedIngredients.length === 0) {
      setError('Please add at least one ingredient.');
      return;
    }

    if (
      parsedIngredients.some(
        (item) => !Number.isFinite(item.quantity) || item.quantity < 0
      )
    ) {
      setError('Every ingredient must have a valid non-negative numeric quantity.');
      return;
    }

    const instructions = instructionsText
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean);

    if (instructions.length === 0) {
      setError('Please enter at least one instruction step.');
      return;
    }

    const dietaryTags = dietaryTagsText
      .split(',')
      .map((tag) => tag.trim().toLowerCase())
      .filter(Boolean);

    setSubmitting(true);
    try {
      await onSubmit({
        name: name.trim(),
        description: description.trim(),
        category,
        cuisine: cuisine.trim() || 'General',
        preparationTime: Number(preparationTime),
        cookingTime: Number(cookingTime),
        servings: Number(servings),
        dietaryTags,
        image: image.trim(),
        ingredients: parsedIngredients,
        instructions,
      });
    } catch (err) {
      setError(err.message || 'Unable to save recipe.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-5">
      {error && (
        <div
          role="alert"
          className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700"
        >
          {error}
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label className="block text-sm font-medium text-slate-700">
            Recipe Name
          </label>
          <input
            type="text"
            required
            minLength={2}
            maxLength={120}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Dal Tadka"
            className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-slate-500 focus:outline-none"
          />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-sm font-medium text-slate-700">
              Category
            </label>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm capitalize text-slate-900 focus:border-slate-500 focus:outline-none"
            >
              {RECIPE_CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-sm font-medium text-slate-700">
              Cuisine
            </label>
            <input
              type="text"
              maxLength={60}
              value={cuisine}
              onChange={(e) => setCuisine(e.target.value)}
              placeholder="Indian"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-slate-500 focus:outline-none"
            />
          </div>
        </div>
      </div>

      <div>
        <label className="block text-sm font-medium text-slate-700">
          Description
        </label>
        <textarea
          rows={2}
          maxLength={1000}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="Short summary of the dish"
          className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-slate-500 focus:outline-none"
        />
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <div>
          <label className="block text-sm font-medium text-slate-700">
            Prep Time (mins)
          </label>
          <input
            type="number"
            min={0}
            max={1440}
            required
            value={preparationTime}
            onChange={(e) => setPreparationTime(e.target.value)}
            className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-slate-500 focus:outline-none"
          />
        </div>

        <div>
          <label className="block text-sm font-medium text-slate-700">
            Cook Time (mins)
          </label>
          <input
            type="number"
            min={0}
            max={1440}
            required
            value={cookingTime}
            onChange={(e) => setCookingTime(e.target.value)}
            className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-slate-500 focus:outline-none"
          />
        </div>

        <div>
          <label className="block text-sm font-medium text-slate-700">
            Base Servings
          </label>
          <input
            type="number"
            min={1}
            max={100}
            required
            value={servings}
            onChange={(e) => setServings(e.target.value)}
            className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-slate-500 focus:outline-none"
          />
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label className="block text-sm font-medium text-slate-700">
            Dietary Tags <span className="text-slate-400">(comma-separated)</span>
          </label>
          <input
            type="text"
            value={dietaryTagsText}
            onChange={(e) => setDietaryTagsText(e.target.value)}
            placeholder="vegetarian, gluten-free"
            className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-slate-500 focus:outline-none"
          />
        </div>

        <div>
          <label className="block text-sm font-medium text-slate-700">
            Image URL <span className="text-slate-400">(optional)</span>
          </label>
          <input
            type="url"
            maxLength={500}
            value={image}
            onChange={(e) => setImage(e.target.value)}
            placeholder="https://example.com/photo.jpg"
            className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-slate-500 focus:outline-none"
          />
        </div>
      </div>

      <div>
        <div className="flex items-center justify-between">
          <label className="block text-sm font-medium text-slate-700">
            Ingredients
          </label>
          <button
            type="button"
            onClick={handleAddIngredient}
            className="text-xs font-medium text-slate-800 underline hover:text-slate-600 cursor-pointer"
          >
            + Add Ingredient
          </button>
        </div>

        <div className="mt-2 space-y-2">
          {ingredients.map((item, idx) => (
            <div key={idx} className="grid grid-cols-12 gap-2">
              <input
                type="text"
                placeholder="Ingredient (e.g. Yellow lentils)"
                required
                value={item.name}
                onChange={(e) =>
                  handleIngredientChange(idx, 'name', e.target.value)
                }
                className="col-span-6 rounded-lg border border-slate-300 px-3 py-1.5 text-sm text-slate-900 focus:border-slate-500 focus:outline-none"
              />
              <input
                type="number"
                step="any"
                min={0}
                required
                placeholder="Qty"
                value={item.quantity}
                onChange={(e) =>
                  handleIngredientChange(idx, 'quantity', e.target.value)
                }
                className="col-span-2 rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm text-slate-900 focus:border-slate-500 focus:outline-none"
              />
              <input
                type="text"
                placeholder="Unit (cups, g)"
                value={item.unit}
                onChange={(e) =>
                  handleIngredientChange(idx, 'unit', e.target.value)
                }
                className="col-span-3 rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm text-slate-900 focus:border-slate-500 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => handleRemoveIngredient(idx)}
                disabled={ingredients.length === 1}
                aria-label="Remove ingredient"
                className="col-span-1 rounded-lg border border-slate-200 text-xs text-slate-500 hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
              >
                &times;
              </button>
            </div>
          ))}
        </div>
      </div>

      <div>
        <label className="block text-sm font-medium text-slate-700">
          Instructions <span className="text-slate-400">(one step per line)</span>
        </label>
        <textarea
          rows={4}
          required
          value={instructionsText}
          onChange={(e) => setInstructionsText(e.target.value)}
          placeholder={'Wash lentils thoroughly.\nSimmer with turmeric until tender.\nFinish with garlic tempering.'}
          className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-slate-500 focus:outline-none"
        />
      </div>

      <div className="flex items-center justify-end gap-3">
        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            Cancel
          </button>
        )}
        <button
          type="submit"
          disabled={submitting}
          className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-60 cursor-pointer"
        >
          {submitting ? 'Saving...' : submitLabel}
        </button>
      </div>
    </form>
  );
}
