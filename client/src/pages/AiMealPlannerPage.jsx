import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import Navbar from '../components/Navbar';
import RecipeForm from '../components/RecipeForm';
import {
  createMealPlan,
  createRecipe,
  fetchMyHouseholds,
  generateAiMealPlan,
} from '../services/api';
import { MEAL_TYPES, MEAL_TYPE_LABELS } from '../utils/mealUtils';

export default function AiMealPlannerPage() {
  const [prompt, setPrompt] = useState('');
  const [showStructured, setShowStructured] = useState(true);
  const [structured, setStructured] = useState({
    dishName: '',
    peopleCount: 2,
    budget: '',
    mealType: '',
    availableIngredients: '',
    preferences: '',
  });

  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState('');
  const [lastPayload, setLastPayload] = useState(null);

  const [aiResult, setAiResult] = useState(null);
  const [draftPlan, setDraftPlan] = useState(null);
  const [editing, setEditing] = useState(false);

  const [households, setHouseholds] = useState([]);
  const [saveForm, setSaveForm] = useState({
    householdId: '',
    date: new Date().toISOString().slice(0, 10),
    mealType: 'dinner',
  });
  const [saveState, setSaveState] = useState({
    saving: false,
    error: '',
    savedRecipeId: '',
    savedHouseholdId: '',
    savedToLibraryOnly: false,
  });

  useEffect(() => {
    let isMounted = true;
    fetchMyHouseholds()
      .then((list) => {
        if (isMounted) {
          setHouseholds(list);
          if (list.length > 0) {
            setSaveForm((prev) => ({
              ...prev,
              householdId: prev.householdId || list[0].id,
            }));
          }
        }
      })
      .catch(() => {
        // Non-blocking: user can still generate meals or save to recipe library.
      });
    return () => {
      isMounted = false;
    };
  }, []);

  const buildRequestPayload = (overrideDishName) => ({
    prompt: prompt.trim(),
    dishName: overrideDishName ?? structured.dishName.trim(),
    peopleCount: Number(structured.peopleCount) || 2,
    budget: structured.budget.trim(),
    mealType: structured.mealType || undefined,
    availableIngredients: structured.availableIngredients,
    preferences: structured.preferences,
  });

  const runGeneration = async (payload) => {
    setGenerating(true);
    setError('');
    setLastPayload(payload);
    setSaveState({
      saving: false,
      error: '',
      savedRecipeId: '',
      savedHouseholdId: '',
      savedToLibraryOnly: false,
    });

    try {
      const data = await generateAiMealPlan(payload);
      setAiResult(data);
      setDraftPlan({
        recipe: data.mealPlan.recipe,
        notes: data.mealPlan.notes || '',
        alternatives: data.mealPlan.alternatives || [],
      });
      setEditing(false);

      const suggestedSlot = MEAL_TYPES.includes(data.mealPlan.recipe.category)
        ? data.mealPlan.recipe.category
        : 'dinner';
      setSaveForm((prev) => ({
        ...prev,
        mealType: payload.mealType || suggestedSlot,
      }));
    } catch (err) {
      setError(err.message || 'Unable to generate meal plan.');
    } finally {
      setGenerating(false);
    }
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    const payload = buildRequestPayload();
    if (!payload.prompt && !payload.dishName) {
      setError('Please describe your meal request or enter a dish name.');
      return;
    }
    await runGeneration(payload);
  };

  const handleRetry = async () => {
    if (!lastPayload) return;
    await runGeneration(lastPayload);
  };

  const handleTryAlternative = async (altTitle) => {
    setStructured((prev) => ({ ...prev, dishName: altTitle }));
    await runGeneration(buildRequestPayload(altTitle));
  };

  const handleApplyRecipeEdits = async (editedRecipe) => {
    setDraftPlan((prev) => ({
      ...prev,
      recipe: {
        ...prev.recipe,
        ...editedRecipe,
      },
    }));
    setEditing(false);
  };

  const handleSaveToLibraryOnly = async () => {
    if (!draftPlan?.recipe) return;
    setSaveState({
      saving: true,
      error: '',
      savedRecipeId: '',
      savedHouseholdId: '',
      savedToLibraryOnly: false,
    });

    try {
      const createdRecipe = await createRecipe(draftPlan.recipe);
      setSaveState({
        saving: false,
        error: '',
        savedRecipeId: createdRecipe.id,
        savedHouseholdId: '',
        savedToLibraryOnly: true,
      });
    } catch (err) {
      setSaveState({
        saving: false,
        error: err.message || 'Unable to save recipe.',
        savedRecipeId: '',
        savedHouseholdId: '',
        savedToLibraryOnly: false,
      });
    }
  };

  const handleSaveToHousehold = async (event) => {
    event.preventDefault();
    if (!draftPlan?.recipe) return;
    if (!saveForm.householdId) {
      setSaveState((prev) => ({
        ...prev,
        error: 'Please select a household first.',
      }));
      return;
    }

    setSaveState({
      saving: true,
      error: '',
      savedRecipeId: '',
      savedHouseholdId: '',
      savedToLibraryOnly: false,
    });

    try {
      const createdRecipe = await createRecipe(draftPlan.recipe);
      await createMealPlan(saveForm.householdId, {
        recipeId: createdRecipe.id,
        date: saveForm.date,
        mealType: saveForm.mealType,
        servings: draftPlan.recipe.servings,
        notes: draftPlan.notes,
      });

      setSaveState({
        saving: false,
        error: '',
        savedRecipeId: createdRecipe.id,
        savedHouseholdId: saveForm.householdId,
        savedToLibraryOnly: false,
      });
    } catch (err) {
      setSaveState({
        saving: false,
        error: err.message || 'Unable to save meal plan to household.',
        savedRecipeId: '',
        savedHouseholdId: '',
        savedToLibraryOnly: false,
      });
    }
  };

  return (
    <div className="min-h-screen bg-slate-50">
      <Navbar />

      <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6 space-y-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">
              AI Smart Meal Planner
            </h1>
            <p className="mt-1 text-sm text-slate-600">
              Describe what you want to cook, customize details, edit the plan,
              and save it to your household.
            </p>
          </div>

          <div className="flex gap-3 text-sm">
            <Link
              to="/recipes"
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50"
            >
              Saved Recipe Library
            </Link>
            <Link
              to="/households"
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50"
            >
              Households
            </Link>
          </div>
        </div>

        <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
          <form onSubmit={handleSubmit} className="space-y-5">
            <div>
              <label
                htmlFor="ai-meal-prompt"
                className="block text-sm font-semibold text-slate-800"
              >
                What would you like to cook?
              </label>
              <textarea
                id="ai-meal-prompt"
                rows={3}
                maxLength={1000}
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder="e.g., Spicy comforting lentil and spinach dinner for 4 people using garlic, onions, and rice on a modest budget"
                className="mt-1.5 w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 focus:border-slate-500 focus:outline-none"
              />
            </div>

            <div className="flex items-center justify-between border-t border-slate-100 pt-3">
              <button
                type="button"
                onClick={() => setShowStructured((prev) => !prev)}
                className="text-xs font-medium text-slate-700 underline hover:text-slate-900 cursor-pointer"
              >
                {showStructured
                  ? 'Hide optional structured fields'
                  : 'Show optional structured fields'}
              </button>
              <span className="text-xs text-slate-500">
                Optional constraints refine quantities &amp; suggestions
              </span>
            </div>

            {showStructured && (
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700">
                    Dish Name <span className="text-slate-400">(optional)</span>
                  </label>
                  <input
                    type="text"
                    maxLength={120}
                    value={structured.dishName}
                    onChange={(e) =>
                      setStructured((prev) => ({
                        ...prev,
                        dishName: e.target.value,
                      }))
                    }
                    placeholder="e.g., Vegetable Khichuri"
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700">
                    People Count
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={100}
                    value={structured.peopleCount}
                    onChange={(e) =>
                      setStructured((prev) => ({
                        ...prev,
                        peopleCount: e.target.value,
                      }))
                    }
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700">
                    Budget Guidance <span className="text-slate-400">(optional)</span>
                  </label>
                  <input
                    type="text"
                    maxLength={60}
                    value={structured.budget}
                    onChange={(e) =>
                      setStructured((prev) => ({
                        ...prev,
                        budget: e.target.value,
                      }))
                    }
                    placeholder="e.g., 500 BDT or $15"
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700">
                    Meal Slot <span className="text-slate-400">(optional)</span>
                  </label>
                  <select
                    value={structured.mealType}
                    onChange={(e) =>
                      setStructured((prev) => ({
                        ...prev,
                        mealType: e.target.value,
                      }))
                    }
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                  >
                    <option value="">Auto-detect</option>
                    {MEAL_TYPES.map((type) => (
                      <option key={type} value={type}>
                        {MEAL_TYPE_LABELS[type]}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700">
                    Available Ingredients{' '}
                    <span className="text-slate-400">(comma-separated)</span>
                  </label>
                  <input
                    type="text"
                    value={structured.availableIngredients}
                    onChange={(e) =>
                      setStructured((prev) => ({
                        ...prev,
                        availableIngredients: e.target.value,
                      }))
                    }
                    placeholder="rice, lentils, spinach, garlic"
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700">
                    Preferences{' '}
                    <span className="text-slate-400">(comma-separated)</span>
                  </label>
                  <input
                    type="text"
                    value={structured.preferences}
                    onChange={(e) =>
                      setStructured((prev) => ({
                        ...prev,
                        preferences: e.target.value,
                      }))
                    }
                    placeholder="vegetarian, high-protein, quick"
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
              </div>
            )}

            <div className="flex items-center justify-end">
              <button
                type="submit"
                disabled={generating}
                className="rounded-lg bg-slate-900 px-5 py-2.5 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-60 cursor-pointer"
              >
                {generating ? 'Generating Meal Plan...' : 'Generate Smart Meal Plan'}
              </button>
            </div>
          </form>
        </section>

        {generating && (
          <section className="rounded-xl border border-slate-200 bg-white p-8 text-center shadow-sm">
            <p className="text-sm font-medium text-slate-800">
              Generating your structured recipe and meal plan...
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Scaling ingredient quantities and preparing alternative ideas.
            </p>
          </section>
        )}

        {!generating && error && (
          <section
            role="alert"
            className="flex flex-col gap-3 rounded-xl border border-rose-200 bg-rose-50 p-5 text-sm text-rose-700 sm:flex-row sm:items-center sm:justify-between"
          >
            <div>
              <p className="font-semibold">Meal generation failed</p>
              <p className="mt-0.5">{error}</p>
            </div>
            {lastPayload && (
              <button
                type="button"
                onClick={handleRetry}
                className="shrink-0 rounded-lg border border-rose-300 bg-white px-4 py-2 text-sm font-medium text-rose-700 hover:bg-rose-100 cursor-pointer"
              >
                Retry
              </button>
            )}
          </section>
        )}

        {!generating && draftPlan && (
          <div className="space-y-6">
            {editing ? (
              <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
                <h2 className="text-lg font-semibold text-slate-900 mb-4">
                  Edit Generated Recipe &amp; Plan
                </h2>
                <RecipeForm
                  initialRecipe={draftPlan.recipe}
                  onSubmit={handleApplyRecipeEdits}
                  onCancel={() => setEditing(false)}
                  submitLabel="Apply Plan Edits"
                />
                <div className="mt-4 border-t border-slate-100 pt-4">
                  <label className="block text-sm font-medium text-slate-700">
                    Plan Notes
                  </label>
                  <input
                    type="text"
                    maxLength={300}
                    value={draftPlan.notes}
                    onChange={(e) =>
                      setDraftPlan((prev) => ({ ...prev, notes: e.target.value }))
                    }
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
              </section>
            ) : (
              <>
                <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm space-y-5">
                  <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                    <div>
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="rounded-full bg-slate-900 px-2.5 py-0.5 font-medium capitalize text-white">
                          {draftPlan.recipe.category}
                        </span>
                        <span className="rounded-full bg-slate-100 px-2.5 py-0.5 font-medium text-slate-700">
                          {draftPlan.recipe.cuisine}
                        </span>
                        {draftPlan.recipe.dietaryTags.map((tag) => (
                          <span
                            key={tag}
                            className="rounded bg-emerald-50 px-2 py-0.5 font-medium text-emerald-700"
                          >
                            {tag}
                          </span>
                        ))}
                      </div>

                      <h2 className="mt-2 text-2xl font-bold text-slate-900">
                        {draftPlan.recipe.name}
                      </h2>
                      {draftPlan.recipe.description && (
                        <p className="mt-1.5 text-sm text-slate-600">
                          {draftPlan.recipe.description}
                        </p>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => setEditing(true)}
                      className="shrink-0 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                    >
                      Edit Generated Plan
                    </button>
                  </div>

                  <div className="grid grid-cols-3 gap-4 rounded-lg border border-slate-200 bg-slate-50 p-4 text-center text-sm">
                    <div>
                      <p className="text-xs text-slate-500">Prep Time</p>
                      <p className="font-semibold text-slate-900">
                        {draftPlan.recipe.preparationTime} mins
                      </p>
                    </div>
                    <div>
                      <p className="text-xs text-slate-500">Cook Time</p>
                      <p className="font-semibold text-slate-900">
                        {draftPlan.recipe.cookingTime} mins
                      </p>
                    </div>
                    <div>
                      <p className="text-xs text-slate-500">Servings</p>
                      <p className="font-semibold text-slate-900">
                        {draftPlan.recipe.servings} people
                      </p>
                    </div>
                  </div>

                  <div className="grid gap-6 md:grid-cols-2">
                    <div>
                      <h3 className="text-base font-semibold text-slate-900">
                        Ingredients
                      </h3>
                      <ul className="mt-3 divide-y divide-slate-100 text-sm">
                        {draftPlan.recipe.ingredients.map((item, idx) => (
                          <li
                            key={`${item.name}-${idx}`}
                            className="flex items-center justify-between py-2"
                          >
                            <span className="text-slate-800">{item.name}</span>
                            <span className="font-mono text-slate-600">
                              {item.quantity} {item.unit}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>

                    <div>
                      <h3 className="text-base font-semibold text-slate-900">
                        Instructions
                      </h3>
                      <ol className="mt-3 list-decimal space-y-2 pl-5 text-sm text-slate-700">
                        {draftPlan.recipe.instructions.map((step, idx) => (
                          <li key={idx}>{step}</li>
                        ))}
                      </ol>
                    </div>
                  </div>

                  {draftPlan.notes && (
                    <div className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-700">
                      <span className="font-semibold">Notes:</span> {draftPlan.notes}
                    </div>
                  )}

                  {aiResult?.meta && (
                    <p className="text-xs text-slate-500">
                      Generated via <span className="font-medium uppercase">{aiResult.meta.provider}</span> ({aiResult.meta.model}).{' '}
                      {aiResult.meta.pricingDisclaimer}
                    </p>
                  )}
                </section>

                {draftPlan.alternatives.length > 0 && (
                  <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
                    <h3 className="text-base font-semibold text-slate-900">
                      Alternative Suggestions
                    </h3>
                    <div className="mt-3 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                      {draftPlan.alternatives.map((alt, idx) => (
                        <div
                          key={`${alt.title}-${idx}`}
                          className="flex flex-col justify-between rounded-lg border border-slate-200 bg-slate-50 p-4 space-y-3"
                        >
                          <div>
                            <p className="font-semibold text-slate-900 text-sm">
                              {alt.title}
                            </p>
                            <p className="mt-1 text-xs text-slate-600">
                              {alt.reason}
                            </p>
                            {alt.substitutionSummary && (
                              <p className="mt-1.5 text-xs text-slate-500">
                                {alt.substitutionSummary}
                              </p>
                            )}
                          </div>
                          <button
                            type="button"
                            onClick={() => handleTryAlternative(alt.title)}
                            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 cursor-pointer"
                          >
                            Generate This Alternative
                          </button>
                        </div>
                      ))}
                    </div>
                  </section>
                )}

                <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm space-y-4">
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                      <h3 className="text-base font-semibold text-slate-900">
                        Save Plan
                      </h3>
                      <p className="text-xs text-slate-500">
                        Saves the recipe to your Saved Recipe Library and optionally
                        schedules it on your household&apos;s weekly calendar.
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={saveState.saving}
                      onClick={handleSaveToLibraryOnly}
                      className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
                    >
                      Save to Recipe Library Only
                    </button>
                  </div>

                  {households.length === 0 ? (
                    <p className="text-sm text-slate-600">
                      To schedule onto a shared household plan, create or join a{' '}
                      <Link to="/households" className="font-medium underline">
                        household
                      </Link>
                      .
                    </p>
                  ) : (
                    <form
                      onSubmit={handleSaveToHousehold}
                      className="grid gap-3 sm:grid-cols-4"
                    >
                      <div>
                        <label className="block text-xs font-medium text-slate-600">
                          Household
                        </label>
                        <select
                          value={saveForm.householdId}
                          onChange={(e) =>
                            setSaveForm((prev) => ({
                              ...prev,
                              householdId: e.target.value,
                            }))
                          }
                          className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-sm"
                        >
                          {households.map((hh) => (
                            <option key={hh.id} value={hh.id}>
                              {hh.name}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="block text-xs font-medium text-slate-600">
                          Date
                        </label>
                        <input
                          type="date"
                          required
                          value={saveForm.date}
                          onChange={(e) =>
                            setSaveForm((prev) => ({
                              ...prev,
                              date: e.target.value,
                            }))
                          }
                          className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-2 text-sm"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-medium text-slate-600">
                          Meal Slot
                        </label>
                        <select
                          value={saveForm.mealType}
                          onChange={(e) =>
                            setSaveForm((prev) => ({
                              ...prev,
                              mealType: e.target.value,
                            }))
                          }
                          className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-sm"
                        >
                          {MEAL_TYPES.map((type) => (
                            <option key={type} value={type}>
                              {MEAL_TYPE_LABELS[type]}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="flex items-end">
                        <button
                          type="submit"
                          disabled={saveState.saving}
                          className="w-full rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-60 cursor-pointer"
                        >
                          {saveState.saving ? 'Saving...' : 'Save to Household'}
                        </button>
                      </div>
                    </form>
                  )}

                  {saveState.error && (
                    <p role="alert" className="text-sm text-rose-600">
                      {saveState.error}
                    </p>
                  )}

                  {saveState.savedRecipeId && (
                    <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
                      {saveState.savedToLibraryOnly
                        ? 'Saved to your Recipe Library!'
                        : 'Saved to your Recipe Library and scheduled on the household meal plan!'}{' '}
                      <Link
                        to={`/recipes/${saveState.savedRecipeId}`}
                        className="font-medium underline"
                      >
                        View Recipe
                      </Link>
                      {saveState.savedHouseholdId && (
                        <>
                          {' · '}
                          <Link
                            to={`/households/${saveState.savedHouseholdId}/meal-plan`}
                            className="font-medium underline"
                          >
                            Open Household Meal Planner
                          </Link>
                        </>
                      )}
                    </div>
                  )}
                </section>
              </>
            )}
          </div>
        )}
      </main>
    </div>
  );
}
