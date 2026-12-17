import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import Navbar from '../components/Navbar';
import RecipeForm from '../components/RecipeForm';
import { useAuth } from '../context/AuthContext';
import {
  createMealPlan,
  deleteRecipe,
  fetchCookingSessions,
  fetchMyHouseholds,
  fetchRecipeDetails,
  startCookingSession,
  updateRecipe,
} from '../services/api';
import {
  formatCurrency,
  MEAL_TYPES,
  MEAL_TYPE_LABELS,
  scaleIngredientQuantity,
} from '../utils/mealUtils';

export default function RecipeDetailsPage() {
  const { recipeId } = useParams();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { user } = useAuth();

  const [recipe, setRecipe] = useState(null);
  const [servings, setServings] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const [households, setHouseholds] = useState([]);
  const [selectedHouseholdId, setSelectedHouseholdId] = useState('');
  const [activeCookingSession, setActiveCookingSession] = useState(null);
  const [startingCook, setStartingCook] = useState(false);
  const [cookError, setCookError] = useState('');
  const [planForm, setPlanForm] = useState({
    householdId: '',
    date: new Date().toISOString().slice(0, 10),
    mealType: 'dinner',
    notes: '',
  });
  const [planStatus, setPlanStatus] = useState({
    submitting: false,
    error: '',
    success: '',
  });

  useEffect(() => {
    let isMounted = true;

    const loadData = async () => {
      setLoading(true);
      try {
        const initialServingsParam = Number(searchParams.get('servings'));
        const validServings =
          Number.isFinite(initialServingsParam) && initialServingsParam >= 1
            ? initialServingsParam
            : undefined;

        const householdList = await fetchMyHouseholds().catch(() => []);
        const activeHhId =
          selectedHouseholdId || householdList[0]?.id || '';
        const recipeData = await fetchRecipeDetails(
          recipeId,
          validServings,
          activeHhId
        );

        if (isMounted) {
          setRecipe(recipeData);
          setServings(recipeData.requestedServings || recipeData.servings);
          setHouseholds(householdList);
          if (householdList.length > 0) {
            setSelectedHouseholdId((prev) => prev || householdList[0].id);
            setPlanForm((prev) => ({
              ...prev,
              householdId: prev.householdId || householdList[0].id,
            }));
          }
          setError('');
        }
      } catch (err) {
        if (isMounted) {
          setError(err.message || 'Unable to load recipe.');
        }
      } finally {
        if (isMounted) {
          setLoading(false);
        }
      }
    };

    loadData();

    return () => {
      isMounted = false;
    };
  }, [recipeId, searchParams, selectedHouseholdId]);

  useEffect(() => {
    if (!recipe?.id || !selectedHouseholdId) {
      setActiveCookingSession(null);
      return;
    }
    let isMounted = true;
    fetchRecipeDetails(recipe.id, servings, selectedHouseholdId)
      .then((updated) => {
        if (isMounted) setRecipe(updated);
      })
      .catch(() => {});

    fetchCookingSessions(selectedHouseholdId, {
      status: 'active',
      recipeId: recipe.id,
    })
      .then((sessions) => {
        if (isMounted) setActiveCookingSession(sessions[0] || null);
      })
      .catch(() => {
        if (isMounted) setActiveCookingSession(null);
      });

    return () => {
      isMounted = false;
    };
  }, [servings, selectedHouseholdId, recipe?.id]);

  const handleStartCooking = async ({ restart = false } = {}) => {
    if (!selectedHouseholdId || !recipe?.id) {
      setCookError('Create or join a household first to start a saved cooking session.');
      return;
    }
    setStartingCook(true);
    setCookError('');
    try {
      const result = await startCookingSession(selectedHouseholdId, {
        recipeId: recipe.id,
        servings,
        restart,
      });
      navigate(`/households/${selectedHouseholdId}/cook/${result.session.id}`);
    } catch (err) {
      setCookError(err.message || 'Unable to start cooking session.');
      setStartingCook(false);
    }
  };

  const isCreator = Boolean(
    user && recipe?.createdBy?.id && String(user.id) === String(recipe.createdBy.id)
  );

  const handleServingsAdjust = (nextValue) => {
    const parsed = Math.max(1, Math.min(100, Number(nextValue) || 1));
    setServings(parsed);
  };

  const handleUpdate = async (updates) => {
    const updated = await updateRecipe(recipe.id, updates);
    setRecipe(updated);
    setServings(updated.servings);
    setEditing(false);
  };

  const handleDelete = async () => {
    if (!window.confirm('Delete this recipe? It will also be removed from meal plans.')) {
      return;
    }
    setDeleting(true);
    try {
      await deleteRecipe(recipe.id);
      navigate('/recipes', { replace: true });
    } catch (err) {
      setError(err.message || 'Unable to delete recipe.');
      setDeleting(false);
    }
  };

  const handleAddToMealPlan = async (event) => {
    event.preventDefault();
    if (!planForm.householdId) {
      setPlanStatus({
        submitting: false,
        error: 'Please select a household first.',
        success: '',
      });
      return;
    }

    setPlanStatus({ submitting: true, error: '', success: '' });
    try {
      await createMealPlan(planForm.householdId, {
        recipeId: recipe.id,
        date: planForm.date,
        mealType: planForm.mealType,
        servings,
        notes: planForm.notes,
      });
      setPlanStatus({
        submitting: false,
        error: '',
        success: 'Added to household meal plan.',
      });
    } catch (err) {
      setPlanStatus({
        submitting: false,
        error: err.message || 'Unable to add meal to plan.',
        success: '',
      });
    }
  };

  return (
    <div className="min-h-screen bg-slate-50">
      <Navbar />

      <main className="mx-auto max-w-4xl px-4 py-8 sm:px-6 space-y-6">
        <div>
          <Link
            to="/recipes"
            className="text-sm font-medium text-slate-600 hover:text-slate-900"
          >
            &larr; Back to Recipe Catalogue
          </Link>
        </div>

        {loading && (
          <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-600 shadow-sm">
            Loading recipe...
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

        {!loading && !error && recipe && (
          <>
            {editing ? (
              <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
                <h1 className="text-xl font-bold text-slate-900 mb-4">
                  Edit Recipe
                </h1>
                <RecipeForm
                  initialRecipe={recipe}
                  onSubmit={handleUpdate}
                  onCancel={() => setEditing(false)}
                  submitLabel="Save Changes"
                />
              </section>
            ) : (
              <>
                <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
                  {recipe.image && (
                    <img
                      src={recipe.image}
                      alt={recipe.name}
                      className="h-64 w-full object-cover bg-slate-100"
                    />
                  )}

                  <div className="p-6 space-y-4">
                    <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                      <div>
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <span className="rounded-full bg-slate-100 px-2.5 py-0.5 font-medium capitalize text-slate-700">
                            {recipe.category}
                          </span>
                          <span className="text-slate-500">{recipe.cuisine}</span>
                          {recipe.dietaryTags.map((tag) => (
                            <span
                              key={tag}
                              className="rounded bg-emerald-50 px-2 py-0.5 font-medium text-emerald-700"
                            >
                              {tag}
                            </span>
                          ))}
                        </div>

                        <h1 className="mt-2 text-2xl font-bold tracking-tight text-slate-900">
                          {recipe.name}
                        </h1>
                        {recipe.description && (
                          <p className="mt-2 text-sm text-slate-600">
                            {recipe.description}
                          </p>
                        )}
                        <p className="mt-2 text-xs text-slate-500">
                          Created by {recipe.createdBy?.name || 'Member'}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          disabled={startingCook}
                          onClick={() => handleStartCooking({ restart: false })}
                          className="rounded-lg bg-emerald-700 px-4 py-1.5 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-50 cursor-pointer"
                        >
                          {startingCook
                            ? 'Starting...'
                            : activeCookingSession
                              ? `Resume Cooking (Step ${activeCookingSession.currentStepIndex + 1}/${activeCookingSession.totalSteps})`
                              : 'Start Cooking'}
                        </button>
                        {activeCookingSession && (
                          <button
                            type="button"
                            disabled={startingCook}
                            onClick={() => handleStartCooking({ restart: true })}
                            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                          >
                            Start Fresh
                          </button>
                        )}
                        {isCreator && (
                          <>
                            <button
                              type="button"
                              onClick={() => setEditing(true)}
                              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              disabled={deleting}
                              onClick={handleDelete}
                              className="rounded-lg border border-rose-300 bg-white px-3 py-1.5 text-sm font-medium text-rose-700 hover:bg-rose-50 disabled:opacity-50 cursor-pointer"
                            >
                              {deleting ? 'Deleting...' : 'Delete'}
                            </button>
                          </>
                        )}
                      </div>
                    </div>

                    {cookError && (
                      <div
                        role="alert"
                        className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700"
                      >
                        {cookError}
                      </div>
                    )}

                    <div className="grid grid-cols-2 gap-4 rounded-lg border border-slate-200 bg-slate-50 p-4 text-center text-sm sm:grid-cols-4">
                      <div>
                        <p className="text-xs text-slate-500">Prep Time</p>
                        <p className="font-semibold text-slate-900">
                          {recipe.preparationTime} mins
                        </p>
                      </div>
                      <div>
                        <p className="text-xs text-slate-500">Cook Time</p>
                        <p className="font-semibold text-slate-900">
                          {recipe.cookingTime} mins
                        </p>
                      </div>
                      <div>
                        <p className="text-xs text-slate-500">Base Servings</p>
                        <p className="font-semibold text-slate-900">
                          {recipe.servings}
                        </p>
                      </div>
                      <div>
                        <p className="text-xs text-slate-500">Est. Recipe Cost</p>
                        <p className="font-mono font-semibold text-slate-900">
                          {recipe.pricing
                            ? formatCurrency(
                                recipe.pricing.totalEstimatedCost,
                                recipe.pricing.currency
                              )
                            : '—'}
                        </p>
                      </div>
                    </div>

                    {households.length > 0 && (
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-4 py-2.5 text-xs">
                        <div className="flex items-center gap-2">
                          <span className="text-slate-600">Pricing Household:</span>
                          <select
                            value={selectedHouseholdId}
                            onChange={(e) => setSelectedHouseholdId(e.target.value)}
                            className="rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                          >
                            {households.map((hh) => (
                              <option key={hh.id} value={hh.id}>
                                {hh.name}
                              </option>
                            ))}
                          </select>
                        </div>
                        {recipe.pricing && (
                          <span className="text-slate-600">
                            {recipe.pricing.pricedCount} / {recipe.pricing.totalIngredientsCount}{' '}
                            ingredients priced
                            {recipe.pricing.missingPriceCount > 0 && (
                              <>
                                {' '}
                                &middot;{' '}
                                <Link
                                  to={`/households/${selectedHouseholdId}/pantry`}
                                  className="font-medium text-amber-700 underline"
                                >
                                  {recipe.pricing.missingPriceCount} missing prices
                                </Link>
                              </>
                            )}
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                </section>

                <div className="grid gap-6 md:grid-cols-2">
                  <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
                    <div className="flex items-center justify-between gap-3">
                      <h2 className="text-lg font-semibold text-slate-900">
                        Ingredients
                      </h2>

                      <div className="flex items-center gap-2">
                        <span className="text-xs text-slate-500">Servings:</span>
                        <button
                          type="button"
                          onClick={() => handleServingsAdjust(servings - 1)}
                          aria-label="Decrease servings"
                          className="h-7 w-7 rounded border border-slate-300 text-sm font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
                        >
                          -
                        </button>
                        <input
                          type="number"
                          min={1}
                          max={100}
                          aria-label="Servings"
                          value={servings}
                          onChange={(e) => handleServingsAdjust(e.target.value)}
                          className="w-14 rounded border border-slate-300 py-0.5 text-center text-sm font-medium text-slate-900"
                        />
                        <button
                          type="button"
                          onClick={() => handleServingsAdjust(servings + 1)}
                          aria-label="Increase servings"
                          className="h-7 w-7 rounded border border-slate-300 text-sm font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
                        >
                          +
                        </button>
                      </div>
                    </div>

                    <ul className="mt-4 divide-y divide-slate-100 text-sm">
                      {recipe.ingredients.map((item, idx) => {
                        const scaled = scaleIngredientQuantity(
                          item.quantity,
                          recipe.servings,
                          servings
                        );
                        const pricedItem = recipe.pricing?.items?.[idx];
                        return (
                          <li
                            key={`${item.name}-${idx}`}
                            className="flex items-center justify-between gap-2 py-2"
                          >
                            <span className="text-slate-800">{item.name}</span>
                            <div className="flex items-center gap-3 text-right">
                              <span className="font-mono text-slate-600">
                                {scaled} {item.unit}
                              </span>
                              {recipe.pricing && (
                                <span
                                  className={`min-w-[72px] font-mono text-xs ${
                                    pricedItem?.priceAvailable
                                      ? 'font-semibold text-slate-800'
                                      : 'text-amber-700'
                                  }`}
                                >
                                  {pricedItem?.priceAvailable
                                    ? formatCurrency(
                                        pricedItem.estimatedCost,
                                        pricedItem.currency
                                      )
                                    : 'No price'}
                                </span>
                              )}
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  </section>

                  <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
                    <h2 className="text-lg font-semibold text-slate-900">
                      Instructions
                    </h2>
                    <ol className="mt-4 list-decimal space-y-2.5 pl-5 text-sm text-slate-700">
                      {recipe.instructions.map((step, idx) => (
                        <li key={idx}>{step}</li>
                      ))}
                    </ol>
                  </section>
                </div>

                <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
                  <h2 className="text-lg font-semibold text-slate-900">
                    Add to Household Meal Plan
                  </h2>

                  {households.length === 0 ? (
                    <p className="mt-2 text-sm text-slate-600">
                      Join or create a{' '}
                      <Link to="/households" className="font-medium underline">
                        household
                      </Link>{' '}
                      to schedule this recipe.
                    </p>
                  ) : (
                    <form
                      onSubmit={handleAddToMealPlan}
                      className="mt-4 grid gap-3 sm:grid-cols-4"
                    >
                      <div>
                        <label className="block text-xs font-medium text-slate-600">
                          Household
                        </label>
                        <select
                          value={planForm.householdId}
                          onChange={(e) =>
                            setPlanForm((prev) => ({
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
                          value={planForm.date}
                          onChange={(e) =>
                            setPlanForm((prev) => ({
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
                          value={planForm.mealType}
                          onChange={(e) =>
                            setPlanForm((prev) => ({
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
                          disabled={planStatus.submitting}
                          className="w-full rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-60 cursor-pointer"
                        >
                          {planStatus.submitting
                            ? 'Adding...'
                            : `Add (${servings} srv)`}
                        </button>
                      </div>

                      {planStatus.error && (
                        <p className="sm:col-span-4 text-sm text-rose-600">
                          {planStatus.error}
                        </p>
                      )}
                      {planStatus.success && (
                        <p className="sm:col-span-4 text-sm text-emerald-700">
                          {planStatus.success}{' '}
                          <Link
                            to={`/households/${planForm.householdId}/meal-plan`}
                            className="underline font-medium"
                          >
                            Open Meal Planner
                          </Link>
                        </p>
                      )}
                    </form>
                  )}
                </section>
              </>
            )}
          </>
        )}
      </main>
    </div>
  );
}
