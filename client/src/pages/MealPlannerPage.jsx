import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import Navbar from '../components/Navbar';
import {
  createMealPlan,
  deleteMealPlan,
  fetchHouseholdDetails,
  fetchRecipes,
  fetchWeeklyMealPlans,
  startCookingSession,
  updateMealPlan,
} from '../services/api';
import {
  addDaysIsoDate,
  formatCurrency,
  getMondayIsoDate,
  getWeekDays,
  MEAL_TYPES,
  MEAL_TYPE_LABELS,
} from '../utils/mealUtils';

export default function MealPlannerPage() {
  const { householdId } = useParams();
  const navigate = useNavigate();

  const [weekStart, setWeekStart] = useState(() => getMondayIsoDate());
  const [household, setHousehold] = useState(null);
  const [mealPlans, setMealPlans] = useState([]);
  const [weeklyCostSummary, setWeeklyCostSummary] = useState(null);
  const [recipes, setRecipes] = useState([]);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [expandedIngredients, setExpandedIngredients] = useState({});
  const [busyId, setBusyId] = useState('');

  const [slotModal, setSlotModal] = useState(null);
  const [slotForm, setSlotForm] = useState({
    recipeId: '',
    servings: 2,
    notes: '',
  });
  const [slotError, setSlotError] = useState('');
  const [savingSlot, setSavingSlot] = useState(false);

  const weekDays = useMemo(() => getWeekDays(weekStart), [weekStart]);

  const loadPlannerData = useCallback(async () => {
    setLoading(true);
    try {
      const [hhData, weeklyData, recipeData] = await Promise.all([
        fetchHouseholdDetails(householdId),
        fetchWeeklyMealPlans(householdId, weekStart),
        fetchRecipes({ page: 1, limit: 50 }),
      ]);
      setHousehold(hhData);
      setMealPlans(weeklyData.mealPlans);
      setWeeklyCostSummary(weeklyData.weeklyCostSummary || null);
      setRecipes(recipeData.recipes);
      setError('');
    } catch (err) {
      setError(err.message || 'Unable to load weekly meal planner.');
    } finally {
      setLoading(false);
    }
  }, [householdId, weekStart]);

  useEffect(() => {
    loadPlannerData();
  }, [loadPlannerData]);

  const openAddModal = (date, mealType) => {
    const firstRecipe = recipes[0] || null;
    setSlotModal({ date, mealType });
    setSlotForm({
      recipeId: firstRecipe?.id || '',
      servings: firstRecipe?.servings || 2,
      notes: '',
    });
    setSlotError('');
  };

  const handleRecipeSelect = (recipeId) => {
    const chosen = recipes.find((r) => r.id === recipeId);
    setSlotForm((prev) => ({
      ...prev,
      recipeId,
      servings: chosen?.servings || prev.servings,
    }));
  };

  const handleCreateMeal = async (event) => {
    event.preventDefault();
    if (!slotModal || !slotForm.recipeId) {
      setSlotError('Please select a recipe.');
      return;
    }

    setSavingSlot(true);
    setSlotError('');
    try {
      const created = await createMealPlan(householdId, {
        recipeId: slotForm.recipeId,
        date: slotModal.date,
        mealType: slotModal.mealType,
        servings: Number(slotForm.servings),
        notes: slotForm.notes,
      });
      setMealPlans((prev) => [...prev, created]);
      setSlotModal(null);
    } catch (err) {
      setSlotError(err.message || 'Unable to add meal to plan.');
    } finally {
      setSavingSlot(false);
    }
  };

  const handleAdjustServings = async (meal, delta) => {
    const nextServings = Math.max(1, Math.min(100, meal.servings + delta));
    if (nextServings === meal.servings) {
      return;
    }
    setBusyId(meal.id);
    try {
      const updated = await updateMealPlan(householdId, meal.id, {
        servings: nextServings,
      });
      setMealPlans((prev) =>
        prev.map((item) => (item.id === updated.id ? updated : item))
      );
    } catch (err) {
      setError(err.message || 'Unable to update servings.');
    } finally {
      setBusyId('');
    }
  };

  const handleDeleteMeal = async (mealId) => {
    setBusyId(mealId);
    try {
      await deleteMealPlan(householdId, mealId);
      setMealPlans((prev) => prev.filter((item) => item.id !== mealId));
    } catch (err) {
      setError(err.message || 'Unable to delete planned meal.');
    } finally {
      setBusyId('');
    }
  };

  const toggleIngredients = (mealId) => {
    setExpandedIngredients((prev) => ({
      ...prev,
      [mealId]: !prev[mealId],
    }));
  };

  const handleStartCookingMeal = async (meal) => {
    if (!meal?.recipe?.id) return;
    setBusyId(meal.id);
    setError('');
    try {
      const result = await startCookingSession(householdId, {
        recipeId: meal.recipe.id,
        mealPlanId: meal.id,
        servings: meal.servings,
      });
      navigate(`/households/${householdId}/cook/${result.session.id}`);
    } catch (err) {
      setError(err.message || 'Unable to start cooking mode for this meal.');
      setBusyId('');
    }
  };

  const mealsByCell = useMemo(() => {
    const map = new Map();
    for (const meal of mealPlans) {
      const key = `${meal.date}__${meal.mealType}`;
      if (!map.has(key)) {
        map.set(key, []);
      }
      map.get(key).push(meal);
    }
    return map;
  }, [mealPlans]);

  return (
    <div className="min-h-screen bg-slate-50">
      <Navbar />

      <main className="mx-auto max-w-7xl px-4 py-8 sm:px-6 space-y-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <Link
              to={`/households/${householdId}`}
              className="text-sm font-medium text-slate-600 hover:text-slate-900"
            >
              &larr; Back to {household?.name || 'Household'}
            </Link>
            <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-900">
              Weekly Meal Planner
            </h1>
            {household && (
              <p className="text-sm text-slate-600">
                Shared household plan for <span className="font-medium">{household.name}</span>
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Link
              to={`/households/${householdId}/pantry`}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Pantry
            </Link>
            <Link
              to={`/households/${householdId}/grocery-list`}
              className="rounded-lg bg-slate-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-slate-800"
            >
              Grocery List
            </Link>
            <button
              type="button"
              onClick={() => setWeekStart((prev) => addDaysIsoDate(prev, -7))}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              &larr; Prev Week
            </button>
            <button
              type="button"
              onClick={() => setWeekStart(getMondayIsoDate())}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              This Week
            </button>
            <button
              type="button"
              onClick={() => setWeekStart((prev) => addDaysIsoDate(prev, 7))}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              Next Week &rarr;
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-medium text-slate-500">
          <span>
            Week of {weekDays[0]?.label} &ndash; {weekDays[6]?.label}
          </span>
          {weeklyCostSummary && (
            <span className="rounded-full border border-slate-200 bg-white px-3 py-1 text-slate-700">
              Est. Weekly Meal Cost:{' '}
              <strong className="font-mono text-slate-900">
                {formatCurrency(
                  weeklyCostSummary.totalEstimatedCost,
                  weeklyCostSummary.currency
                )}
              </strong>
              {weeklyCostSummary.mealsWithMissingPrices > 0 && (
                <span className="text-amber-700">
                  {' '}
                  ({weeklyCostSummary.mealsWithMissingPrices} with missing prices)
                </span>
              )}
            </span>
          )}
        </div>

        {loading && (
          <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500 shadow-sm">
            Loading weekly meal plan...
          </div>
        )}

        {!loading && error && (
          <div
            role="alert"
            className="rounded-xl border border-rose-200 bg-rose-50 p-6 text-sm text-rose-700"
          >
            {error}
          </div>
        )}

        {!loading && !error && (
          <>
            {mealPlans.length === 0 && (
              <div className="rounded-xl border border-slate-200 bg-white p-4 text-sm text-slate-600 shadow-sm">
                No meals planned for this week yet. Click <strong>+ Add</strong> in
                any day and meal slot below to schedule a recipe.
              </div>
            )}

            <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
              <table className="min-w-[980px] w-full border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50">
                    <th className="w-28 px-3 py-3 text-xs font-semibold uppercase tracking-wide text-slate-500">
                      Slot
                    </th>
                    {weekDays.map((day) => (
                      <th
                        key={day.iso}
                        className="px-3 py-3 text-xs font-semibold text-slate-700 border-l border-slate-200"
                      >
                        {day.label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {MEAL_TYPES.map((mealType) => (
                    <tr key={mealType} className="align-top">
                      <td className="px-3 py-3 font-semibold text-slate-800 bg-slate-50/50">
                        {MEAL_TYPE_LABELS[mealType]}
                      </td>
                      {weekDays.map((day) => {
                        const cellMeals =
                          mealsByCell.get(`${day.iso}__${mealType}`) || [];
                        return (
                          <td
                            key={`${day.iso}-${mealType}`}
                            className="border-l border-slate-200 p-2.5 min-w-[130px] space-y-2"
                          >
                            {cellMeals.map((meal) => {
                              const isExpanded = Boolean(
                                expandedIngredients[meal.id]
                              );
                              return (
                                <div
                                  key={meal.id}
                                  className="rounded-lg border border-slate-200 bg-slate-50 p-2.5 space-y-2"
                                >
                                  <div className="flex items-start justify-between gap-1">
                                    <Link
                                      to={`/recipes/${meal.recipe.id}?servings=${meal.servings}`}
                                      className="font-medium text-slate-900 hover:underline text-xs leading-snug"
                                    >
                                      {meal.recipe.name}
                                    </Link>
                                    <button
                                      type="button"
                                      disabled={busyId === meal.id}
                                      onClick={() => handleDeleteMeal(meal.id)}
                                      aria-label={`Remove ${meal.recipe.name}`}
                                      className="text-xs text-slate-400 hover:text-rose-600 cursor-pointer"
                                    >
                                      &times;
                                    </button>
                                  </div>

                                  <div className="flex items-center justify-between text-xs text-slate-600">
                                    <span>Servings:</span>
                                    <div className="flex items-center gap-1">
                                      <button
                                        type="button"
                                        disabled={
                                          busyId === meal.id || meal.servings <= 1
                                        }
                                        onClick={() =>
                                          handleAdjustServings(meal, -1)
                                        }
                                        className="h-5 w-5 rounded border border-slate-300 bg-white text-center leading-none hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
                                      >
                                        -
                                      </button>
                                      <span className="w-5 text-center font-semibold text-slate-800">
                                        {meal.servings}
                                      </span>
                                      <button
                                        type="button"
                                        disabled={busyId === meal.id}
                                        onClick={() =>
                                          handleAdjustServings(meal, 1)
                                        }
                                        className="h-5 w-5 rounded border border-slate-300 bg-white text-center leading-none hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
                                      >
                                        +
                                      </button>
                                    </div>
                                  </div>

                                  {meal.notes && (
                                    <p className="text-[11px] text-slate-500">
                                      {meal.notes}
                                    </p>
                                  )}

                                  {meal.pricing && (
                                    <p className="text-[11px] font-mono text-slate-700">
                                      Est.{' '}
                                      {formatCurrency(
                                        meal.pricing.totalEstimatedCost,
                                        meal.pricing.currency
                                      )}
                                      {meal.pricing.missingPriceCount > 0 && (
                                        <span className="font-sans text-amber-700">
                                          {' '}
                                          ({meal.pricing.missingPriceCount} unpriced)
                                        </span>
                                      )}
                                    </p>
                                  )}

                                  {meal.scaledIngredients?.length > 0 && (
                                    <div>
                                      <button
                                        type="button"
                                        onClick={() => toggleIngredients(meal.id)}
                                        className="text-[11px] font-medium text-slate-700 underline cursor-pointer"
                                      >
                                        {isExpanded
                                          ? 'Hide ingredients'
                                          : 'Scaled ingredients'}
                                      </button>
                                      {isExpanded && (
                                        <ul className="mt-1 space-y-0.5 border-t border-slate-200 pt-1 text-[11px] text-slate-600">
                                          {meal.scaledIngredients.map(
                                            (ing, idx) => (
                                              <li key={idx}>
                                                {ing.name}: {ing.quantity}{' '}
                                                {ing.unit}
                                              </li>
                                            )
                                          )}
                                        </ul>
                                      )}
                                    </div>
                                  )}

                                  <div className="pt-1">
                                    <button
                                      type="button"
                                      disabled={busyId === meal.id}
                                      onClick={() => handleStartCookingMeal(meal)}
                                      className="w-full rounded bg-emerald-700 px-2 py-1 text-[11px] font-semibold text-white hover:bg-emerald-800 disabled:opacity-50 cursor-pointer"
                                    >
                                      {busyId === meal.id ? 'Starting...' : 'Start Cooking'}
                                    </button>
                                  </div>
                                </div>
                              );
                            })}

                            <button
                              type="button"
                              onClick={() => openAddModal(day.iso, mealType)}
                              className="w-full rounded border border-dashed border-slate-300 py-1 text-xs font-medium text-slate-500 hover:border-slate-400 hover:text-slate-800 cursor-pointer"
                            >
                              + Add
                            </button>
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}

        {slotModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
            <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-lg">
              <h2 className="text-lg font-semibold text-slate-900">
                Add Meal ({MEAL_TYPE_LABELS[slotModal.mealType]} &middot;{' '}
                {slotModal.date})
              </h2>

              {slotError && (
                <div
                  role="alert"
                  className="mt-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700"
                >
                  {slotError}
                </div>
              )}

              {recipes.length === 0 ? (
                <div className="mt-4 space-y-4">
                  <p className="text-sm text-slate-600">
                    No recipes exist in the catalogue yet. Create a recipe first
                    to schedule meals.
                  </p>
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setSlotModal(null)}
                      className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-medium text-slate-700 cursor-pointer"
                    >
                      Close
                    </button>
                    <Link
                      to="/recipes"
                      className="rounded-lg bg-slate-900 px-3 py-1.5 text-sm font-medium text-white"
                    >
                      Go to Recipes
                    </Link>
                  </div>
                </div>
              ) : (
                <form onSubmit={handleCreateMeal} className="mt-4 space-y-4">
                  <div>
                    <label className="block text-sm font-medium text-slate-700">
                      Recipe
                    </label>
                    <select
                      required
                      value={slotForm.recipeId}
                      onChange={(e) => handleRecipeSelect(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                    >
                      {recipes.map((recipe) => (
                        <option key={recipe.id} value={recipe.id}>
                          {recipe.name} ({recipe.servings} srv)
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-sm font-medium text-slate-700">
                      Servings
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={100}
                      required
                      value={slotForm.servings}
                      onChange={(e) =>
                        setSlotForm((prev) => ({
                          ...prev,
                          servings: e.target.value,
                        }))
                      }
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    />
                  </div>

                  <div>
                    <label className="block text-sm font-medium text-slate-700">
                      Notes <span className="text-slate-400">(optional)</span>
                    </label>
                    <input
                      type="text"
                      maxLength={300}
                      value={slotForm.notes}
                      onChange={(e) =>
                        setSlotForm((prev) => ({
                          ...prev,
                          notes: e.target.value,
                        }))
                      }
                      placeholder="Prep ahead, extra spice, etc."
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    />
                  </div>

                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setSlotModal(null)}
                      className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={savingSlot}
                      className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-60 cursor-pointer"
                    >
                      {savingSlot ? 'Adding...' : 'Add to Plan'}
                    </button>
                  </div>
                </form>
              )}
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
