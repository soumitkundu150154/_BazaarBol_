import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import Navbar from '../components/Navbar';
import RecipeForm from '../components/RecipeForm';
import { useAuth } from '../context/AuthContext';
import {
  createIngredientPrice,
  createMealPlan,
  deleteRecipe,
  fetchCookingSessions,
  fetchMyHouseholds,
  fetchRecipeDetails,
  generateGroceryList,
  restoreAutomaticPrice,
  startCookingSession,
  updateIngredientPrice,
  updateRecipe,
} from '../services/api';
import {
  formatCurrency,
  getPriceStatusMeta,
  MEAL_TYPES,
  MEAL_TYPE_LABELS,
  scaleIngredientQuantity,
  SUPPORTED_CURRENCIES,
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

  // Live Shopping List & inline price editor state
  const [refreshingPrices, setRefreshingPrices] = useState(false);
  const [copiedList, setCopiedList] = useState(false);
  const [syncingGrocery, setSyncingGrocery] = useState(false);
  const [grocerySyncMessage, setGrocerySyncMessage] = useState('');
  const [grocerySyncError, setGrocerySyncError] = useState('');
  const [editingPriceKey, setEditingPriceKey] = useState('');
  const [inlinePriceForm, setInlinePriceForm] = useState({
    priceId: '',
    name: '',
    priceAmount: '',
    basisQuantity: '1',
    basisUnit: '',
    currency: 'INR',
    source: 'local market',
  });
  const [savingInlinePrice, setSavingInlinePrice] = useState(false);
  const [inlinePriceError, setInlinePriceError] = useState('');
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

  const handleRefreshLivePricing = async () => {
    if (!recipe?.id) return;
    setRefreshingPrices(true);
    setInlinePriceError('');
    try {
      const updated = await fetchRecipeDetails(
        recipe.id,
        servings,
        selectedHouseholdId
      );
      setRecipe(updated);
    } catch (err) {
      setInlinePriceError(err.message || 'Unable to refresh live prices.');
    } finally {
      setRefreshingPrices(false);
    }
  };

  const openInlinePriceEditor = (item) => {
    const existing = item.priceEntry;
    const hasHouseholdDocId =
      existing?.id &&
      item.priceStatus !== 'regional_estimate' &&
      !String(existing.id).startsWith('regional_') &&
      !String(existing.id).startsWith('live_');
    setEditingPriceKey(item.normalizedName + '__' + item.unitGroup);
    setInlinePriceError('');
    setInlinePriceForm({
      priceId: hasHouseholdDocId ? existing.id : '',
      name: item.name,
      priceAmount: existing ? String(existing.priceAmount) : '',
      basisQuantity: existing
        ? String(existing.basisQuantity)
        : String(item.requiredQuantity || 1),
      basisUnit: existing ? existing.basisUnit : item.unit || '',
      currency: existing?.currency || 'INR',
      source: 'Household manual override',
    });
  };

  const handleRestoreInlinePrice = async (priceId) => {
    if (!selectedHouseholdId || !priceId) return;
    setSavingInlinePrice(true);
    setInlinePriceError('');
    try {
      await restoreAutomaticPrice(selectedHouseholdId, priceId);
      const refreshed = await fetchRecipeDetails(
        recipe.id,
        servings,
        selectedHouseholdId
      );
      setRecipe(refreshed);
    } catch (err) {
      setInlinePriceError(err.message || 'Unable to restore automatic price.');
    } finally {
      setSavingInlinePrice(false);
    }
  };

  const handleSaveInlinePrice = async (event) => {
    event.preventDefault();
    if (!selectedHouseholdId) return;
    setSavingInlinePrice(true);
    setInlinePriceError('');
    try {
      const payload = {
        name: inlinePriceForm.name,
        priceAmount: Number(inlinePriceForm.priceAmount),
        basisQuantity: Number(inlinePriceForm.basisQuantity),
        basisUnit: inlinePriceForm.basisUnit.trim(),
        currency: inlinePriceForm.currency,
        source: inlinePriceForm.source.trim() || 'user-entered',
      };
      if (inlinePriceForm.priceId) {
        await updateIngredientPrice(
          selectedHouseholdId,
          inlinePriceForm.priceId,
          payload
        );
      } else {
        await createIngredientPrice(selectedHouseholdId, payload);
      }
      setEditingPriceKey('');
      const refreshed = await fetchRecipeDetails(
        recipe.id,
        servings,
        selectedHouseholdId
      );
      setRecipe(refreshed);
    } catch (err) {
      setInlinePriceError(err.message || 'Unable to save ingredient price.');
    } finally {
      setSavingInlinePrice(false);
    }
  };

  const handleCopyShoppingList = async () => {
    const listItems = recipe?.shoppingList?.items || [];
    if (listItems.length === 0) return;
    const summary = recipe.shoppingList.summary;
    const lines = [
      `Shopping List: ${recipe.name} (${servings} servings)`,
      ...listItems.map((item) => {
        const qtyPart =
          item.toBuyQuantity > 0
            ? `${item.toBuyQuantity} ${item.unit}`.trim()
            : `0 ${item.unit} (covered in pantry)`.trim();
        const pricePart = item.priceAvailable
          ? ` — Est. ${formatCurrency(item.estimatedShoppingCost ?? 0, item.currency)}`
          : ' — Price not set';
        return `- ${item.name}: ${qtyPart}${pricePart}`;
      }),
      `Estimated Shopping Total: ${formatCurrency(
        summary?.totalShoppingCost || 0,
        summary?.currency || 'INR'
      )}`,
    ];
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setCopiedList(true);
      setTimeout(() => setCopiedList(false), 2000);
    } catch {
      // Clipboard unavailable in restricted context
    }
  };

  const handleSyncRecipeToGroceryList = async () => {
    if (!selectedHouseholdId || !recipe?.id) return;
    setSyncingGrocery(true);
    setGrocerySyncError('');
    setGrocerySyncMessage('');
    try {
      const mealPlan = await createMealPlan(selectedHouseholdId, {
        recipeId: recipe.id,
        date: planForm.date,
        mealType: planForm.mealType,
        servings,
        notes: 'Added from Recipe Shopping List',
      });
      await generateGroceryList(selectedHouseholdId, {
        mealPlanIds: [mealPlan.id],
      });
      setGrocerySyncMessage(
        'Prepared and synced missing ingredients to your Household Grocery List.'
      );
    } catch (err) {
      setGrocerySyncError(
        err.message || 'Unable to sync recipe to household grocery list.'
      );
    } finally {
      setSyncingGrocery(false);
    }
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

      <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6 space-y-6">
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

                    <div className="grid grid-cols-2 gap-4 rounded-lg border border-slate-200 bg-slate-50 p-4 text-center text-sm sm:grid-cols-6">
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
                        <p className="text-xs text-slate-500">Full Recipe Cost</p>
                        <p className="font-mono font-semibold text-slate-900">
                          {recipe.pricing
                            ? formatCurrency(
                                recipe.pricing.totalEstimatedCost,
                                recipe.pricing.currency
                              )
                            : '—'}
                        </p>
                      </div>
                      <div>
                        <p className="text-xs text-slate-500">Cost / Serving</p>
                        <p className="font-mono font-semibold text-slate-900">
                          {recipe.pricing
                            ? formatCurrency(
                                recipe.pricing.costPerServing,
                                recipe.pricing.currency
                              )
                            : '—'}
                        </p>
                      </div>
                      <div>
                        <p className="text-xs text-slate-500">Est. Shopping Cost</p>
                        <p className="font-mono font-bold text-emerald-700">
                          {recipe.shoppingList?.summary
                            ? formatCurrency(
                                recipe.shoppingList.summary.totalShoppingCost,
                                recipe.shoppingList.summary.currency
                              )
                            : '—'}
                        </p>
                      </div>
                    </div>

                    {households.length > 0 && (
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-4 py-2.5 text-xs">
                        <div className="flex flex-wrap items-center gap-2">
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
                          <button
                            type="button"
                            disabled={refreshingPrices}
                            onClick={handleRefreshLivePricing}
                            className="rounded border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50 cursor-pointer"
                          >
                            {refreshingPrices
                              ? 'Refreshing...'
                              : 'Refresh Live Prices'}
                          </button>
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

                {/* SECTION 1: Dedicated Full-Width Prepared Shopping List & Live Pricing */}
                <section className="rounded-xl border border-slate-200 bg-white p-6 sm:p-8 shadow-sm space-y-5">
                  <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                    <div>
                      <h2 className="text-xl font-bold text-slate-900">
                        Prepared Shopping List &amp; Estimated Pricing
                      </h2>
                      <p className="mt-1 text-sm text-slate-600">
                        Consolidated ingredient quantities for {servings}{' '}
                        {servings === 1 ? 'serving' : 'servings'}, adjusted for your pantry stock and live household prices.
                      </p>
                    </div>

                    <div className="flex items-center gap-2">
                      <span className="text-xs font-medium text-slate-600">Servings:</span>
                      <button
                        type="button"
                        onClick={() => handleServingsAdjust(servings - 1)}
                        aria-label="Decrease servings"
                        className="h-8 w-8 rounded-lg border border-slate-300 text-sm font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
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
                        className="w-14 rounded-lg border border-slate-300 py-1 text-center text-sm font-semibold text-slate-900"
                      />
                      <button
                        type="button"
                        onClick={() => handleServingsAdjust(servings + 1)}
                        aria-label="Increase servings"
                        className="h-8 w-8 rounded-lg border border-slate-300 text-sm font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
                      >
                        +
                      </button>
                    </div>
                  </div>

                  {/* Shopping Summary Strip */}
                  {(() => {
                    const shoppingItems =
                      recipe.shoppingList?.items ||
                      recipe.ingredients.map((item, idx) => ({
                        name: item.name,
                        normalizedName: item.name.toLowerCase(),
                        requiredQuantity: scaleIngredientQuantity(
                          item.quantity,
                          recipe.servings,
                          servings
                        ),
                        availableInPantry: 0,
                        toBuyQuantity: scaleIngredientQuantity(
                          item.quantity,
                          recipe.servings,
                          servings
                        ),
                        unit: item.unit || '',
                        unitGroup: 'unitless',
                        coveredByPantry: false,
                        priceAvailable: Boolean(recipe.pricing?.items?.[idx]?.priceAvailable),
                        priceReason: recipe.pricing?.items?.[idx]?.reason || null,
                        currency: recipe.pricing?.items?.[idx]?.currency || null,
                        fullRecipeCost: recipe.pricing?.items?.[idx]?.estimatedCost ?? null,
                        estimatedShoppingCost:
                          recipe.pricing?.items?.[idx]?.estimatedCost ?? null,
                        priceEntry: recipe.pricing?.items?.[idx]?.priceEntry || null,
                      }));
                    const summary = recipe.shoppingList?.summary;

                    return (
                      <>
                        {summary && (
                          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 text-xs">
                            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                              <p className="text-slate-500">Items to Buy</p>
                              <p className="mt-1 font-mono text-base font-bold text-slate-900">
                                {summary.toBuyItemsCount} / {summary.totalItemsCount}
                              </p>
                            </div>
                            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                              <p className="text-slate-500">Covered by Pantry</p>
                              <p className="mt-1 font-mono text-base font-bold text-emerald-700">
                                {summary.coveredByPantryCount}
                              </p>
                            </div>
                            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                              <p className="text-slate-500">Full Recipe Est.</p>
                              <p className="mt-1 font-mono text-base font-bold text-slate-900">
                                {formatCurrency(summary.totalRecipeCost, summary.currency)}
                              </p>
                            </div>
                            <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 p-3">
                              <p className="text-emerald-800">Shopping Est. (To Buy)</p>
                              <p className="mt-1 font-mono text-base font-bold text-emerald-900">
                                {formatCurrency(summary.totalShoppingCost, summary.currency)}
                              </p>
                            </div>
                          </div>
                        )}

                        {inlinePriceError && (
                          <div
                            role="alert"
                            className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700"
                          >
                            {inlinePriceError}
                          </div>
                        )}
                        {grocerySyncError && (
                          <div
                            role="alert"
                            className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700"
                          >
                            {grocerySyncError}
                          </div>
                        )}
                        {grocerySyncMessage && (
                          <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
                            {grocerySyncMessage}{' '}
                            <Link
                              to={`/households/${selectedHouseholdId}/grocery-list`}
                              className="font-semibold underline"
                            >
                              Open Grocery List &rarr;
                            </Link>
                          </div>
                        )}

                        <div className="overflow-x-auto">
                          <table className="w-full text-left text-sm">
                            <thead className="border-b border-slate-200 text-xs uppercase tracking-wide text-slate-500">
                              <tr>
                                <th className="py-2.5 pr-4">Ingredient</th>
                                <th className="py-2.5 px-3 text-right">Required Qty</th>
                                <th className="py-2.5 px-3 text-right">In Pantry</th>
                                <th className="py-2.5 px-3 text-right">Need to Buy</th>
                                <th className="py-2.5 px-3 text-right">Price Reference</th>
                                <th className="py-2.5 pl-3 text-right">Estimated Cost</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                              {shoppingItems.map((item, idx) => {
                                const rowKey = `${item.normalizedName}__${item.unitGroup}`;
                                const isEditingThisPrice = editingPriceKey === rowKey;
                                return (
                                  <tr key={`${rowKey}-${idx}`} className="align-top">
                                    <td className="py-3 pr-4">
                                      <div className="flex flex-wrap items-center gap-2">
                                        <span className="font-medium text-slate-900">
                                          {item.name}
                                        </span>
                                        {(() => {
                                          const badge = getPriceStatusMeta(
                                            item.priceStatus,
                                            item.isStale
                                          );
                                          return (
                                            <span
                                              className={`rounded-full border px-2 py-0.5 text-[10px] font-medium ${badge.className}`}
                                            >
                                              {badge.shortLabel}
                                            </span>
                                          );
                                        })()}
                                        {item.coveredByPantry && (
                                          <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-medium text-emerald-800">
                                            In Pantry
                                          </span>
                                        )}
                                      </div>
                                      {item.priceEntry?.source && (
                                        <p className="mt-0.5 text-[11px] text-slate-500">
                                          {item.priceEntry.source}
                                          {item.priceEntry.locationLabel
                                            ? ` · ${item.priceEntry.locationLabel}`
                                            : ''}
                                          {item.priceEntry.productUrl && (
                                            <>
                                              {' · '}
                                              <a
                                                href={item.priceEntry.productUrl}
                                                target="_blank"
                                                rel="noreferrer"
                                                className="underline text-slate-700"
                                              >
                                                Listing
                                              </a>
                                            </>
                                          )}
                                          {(item.priceEntry.fetchedAt ||
                                            item.priceEntry.updatedAt) &&
                                            ` · ${new Date(
                                              item.priceEntry.fetchedAt ||
                                                item.priceEntry.updatedAt
                                            ).toLocaleDateString()}`}
                                        </p>
                                      )}
                                      {item.pantryUnitMismatch && (
                                        <p className="mt-0.5 text-[11px] text-amber-700">
                                          {item.pantryMismatchNote}
                                        </p>
                                      )}
                                      {item.conversionAssumption && (
                                        <p className="mt-0.5 text-[11px] text-slate-500 italic">
                                          {item.conversionAssumption}
                                        </p>
                                      )}
                                      {isEditingThisPrice && selectedHouseholdId && (
                                        <form
                                          onSubmit={handleSaveInlinePrice}
                                          className="mt-2 flex flex-wrap items-end gap-2 rounded-lg border border-slate-200 bg-slate-50 p-2.5 text-xs"
                                        >
                                          <div>
                                            <label className="block text-[10px] text-slate-500">
                                              Price
                                            </label>
                                            <input
                                              type="number"
                                              step="0.01"
                                              min="0"
                                              required
                                              value={inlinePriceForm.priceAmount}
                                              onChange={(e) =>
                                                setInlinePriceForm((prev) => ({
                                                  ...prev,
                                                  priceAmount: e.target.value,
                                                }))
                                              }
                                              className="w-20 rounded border border-slate-300 bg-white px-2 py-1"
                                            />
                                          </div>
                                          <div>
                                            <label className="block text-[10px] text-slate-500">
                                              Per Qty
                                            </label>
                                            <input
                                              type="number"
                                              step="any"
                                              min="0.001"
                                              required
                                              value={inlinePriceForm.basisQuantity}
                                              onChange={(e) =>
                                                setInlinePriceForm((prev) => ({
                                                  ...prev,
                                                  basisQuantity: e.target.value,
                                                }))
                                              }
                                              className="w-16 rounded border border-slate-300 bg-white px-2 py-1"
                                            />
                                          </div>
                                          <div>
                                            <label className="block text-[10px] text-slate-500">
                                              Unit
                                            </label>
                                            <input
                                              type="text"
                                              value={inlinePriceForm.basisUnit}
                                              onChange={(e) =>
                                                setInlinePriceForm((prev) => ({
                                                  ...prev,
                                                  basisUnit: e.target.value,
                                                }))
                                              }
                                              className="w-16 rounded border border-slate-300 bg-white px-2 py-1"
                                            />
                                          </div>
                                          <div>
                                            <label className="block text-[10px] text-slate-500">
                                              Currency
                                            </label>
                                            <select
                                              value={inlinePriceForm.currency}
                                              onChange={(e) =>
                                                setInlinePriceForm((prev) => ({
                                                  ...prev,
                                                  currency: e.target.value,
                                                }))
                                              }
                                              className="rounded border border-slate-300 bg-white px-1.5 py-1"
                                            >
                                              {SUPPORTED_CURRENCIES.map((cur) => (
                                                <option key={cur} value={cur}>
                                                  {cur}
                                                </option>
                                              ))}
                                            </select>
                                          </div>
                                          <button
                                            type="submit"
                                            disabled={savingInlinePrice}
                                            className="rounded bg-slate-900 px-2.5 py-1 font-medium text-white hover:bg-slate-800 cursor-pointer"
                                          >
                                            {savingInlinePrice ? 'Saving...' : 'Save'}
                                          </button>
                                          <button
                                            type="button"
                                            onClick={() => setEditingPriceKey('')}
                                            className="text-slate-600 underline cursor-pointer"
                                          >
                                            Cancel
                                          </button>
                                        </form>
                                      )}
                                    </td>
                                    <td className="py-3 px-3 text-right font-mono text-slate-700">
                                      {item.requiredQuantity} {item.unit}
                                    </td>
                                    <td className="py-3 px-3 text-right font-mono text-emerald-700">
                                      {item.availableInPantry > 0
                                        ? `${item.availableInPantry} ${item.unit}`
                                        : '0'}
                                    </td>
                                    <td className="py-3 px-3 text-right font-mono font-semibold text-slate-900">
                                      {item.toBuyQuantity} {item.unit}
                                    </td>
                                    <td className="py-3 px-3 text-right text-xs">
                                      {item.priceEntry ? (
                                        <div className="space-y-0.5">
                                          <p className="font-mono text-slate-700">
                                            {formatCurrency(
                                              item.priceEntry.priceAmount,
                                              item.priceEntry.currency
                                            )}{' '}
                                            / {item.priceEntry.basisQuantity}{' '}
                                            {item.priceEntry.basisUnit || 'unit'}
                                          </p>
                                          {selectedHouseholdId && (
                                            <div className="flex items-center justify-end gap-2">
                                              <button
                                                type="button"
                                                onClick={() => openInlinePriceEditor(item)}
                                                className="text-[11px] font-medium text-slate-500 underline hover:text-slate-800 cursor-pointer"
                                              >
                                                {item.isManualOverride ? 'Edit override' : 'Correct price'}
                                              </button>
                                              {item.isManualOverride &&
                                                item.priceEntry?.id && (
                                                  <button
                                                    type="button"
                                                    disabled={savingInlinePrice}
                                                    onClick={() =>
                                                      handleRestoreInlinePrice(
                                                        item.priceEntry.id
                                                      )
                                                    }
                                                    className="text-[11px] font-medium text-sky-700 underline hover:text-sky-900 cursor-pointer"
                                                  >
                                                    Restore auto
                                                  </button>
                                                )}
                                            </div>
                                          )}
                                        </div>
                                      ) : selectedHouseholdId ? (
                                        <button
                                          type="button"
                                          onClick={() => openInlinePriceEditor(item)}
                                          className="text-[11px] font-medium text-slate-500 underline hover:text-slate-800 cursor-pointer"
                                        >
                                          Optional: Correct price
                                        </button>
                                      ) : (
                                        <span className="text-slate-400">No household</span>
                                      )}
                                    </td>
                                    <td className="py-3 pl-3 text-right font-mono text-sm">
                                      {item.priceAvailable ? (
                                        <div>
                                          <p className="font-bold text-slate-900">
                                            {formatCurrency(
                                              item.estimatedShoppingCost ?? 0,
                                              item.currency
                                            )}
                                          </p>
                                          {item.availableInPantry > 0 &&
                                            item.fullRecipeCost !==
                                              item.estimatedShoppingCost && (
                                              <p className="text-[11px] text-slate-400">
                                                Full:{' '}
                                                {formatCurrency(
                                                  item.fullRecipeCost,
                                                  item.currency
                                                )}
                                              </p>
                                            )}
                                        </div>
                                      ) : (
                                        <span className="text-xs font-sans text-slate-500">
                                          {item.priceReason === 'incompatible_unit'
                                            ? 'Unit mismatch'
                                            : 'Estimate unavailable'}
                                        </span>
                                      )}
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-4 text-xs">
                          <span className="text-slate-500">
                            {summary?.fetchedAt
                              ? `Live prices & pantry checked at ${new Date(
                                  summary.fetchedAt
                                ).toLocaleTimeString()}`
                              : 'Select a household to view live prices and pantry coverage.'}
                          </span>

                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              onClick={handleCopyShoppingList}
                              className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                            >
                              {copiedList ? 'Copied Shopping List ✓' : 'Copy Shopping List'}
                            </button>
                            {selectedHouseholdId && (
                              <button
                                type="button"
                                disabled={syncingGrocery}
                                onClick={handleSyncRecipeToGroceryList}
                                className="rounded-lg bg-slate-900 px-3.5 py-2 font-medium text-white hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
                              >
                                {syncingGrocery
                                  ? 'Syncing...'
                                  : 'Plan & Add to Household Grocery List'}
                              </button>
                            )}
                          </div>
                        </div>
                      </>
                    );
                  })()}
                </section>

                {/* SECTION 2: Dedicated Full-Width Cooking Instructions */}
                <section className="rounded-xl border border-slate-200 bg-white p-6 sm:p-8 shadow-sm space-y-5">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                      <h2 className="text-xl font-bold text-slate-900">
                        Cooking Recipe Instructions
                      </h2>
                      <p className="mt-1 text-sm text-slate-600">
                        {recipe.instructions.length} step-by-step{' '}
                        {recipe.instructions.length === 1 ? 'instruction' : 'instructions'}{' '}
                        &middot; Total {recipe.totalTime} mins
                      </p>
                    </div>

                    <button
                      type="button"
                      disabled={startingCook}
                      onClick={() => handleStartCooking({ restart: false })}
                      className="inline-flex items-center justify-center rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-50 cursor-pointer"
                    >
                      {activeCookingSession
                        ? `Resume Cooking Mode (Step ${activeCookingSession.currentStepIndex + 1}/${activeCookingSession.totalSteps})`
                        : 'Open Step-by-Step Cooking Mode'}
                    </button>
                  </div>

                  <ol className="space-y-3">
                    {recipe.instructions.map((step, idx) => (
                      <li
                        key={idx}
                        className="flex items-start gap-4 rounded-xl border border-slate-200 bg-slate-50/70 p-4 sm:p-5"
                      >
                        <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-slate-900 text-sm font-bold text-white">
                          {idx + 1}
                        </span>
                        <p className="pt-0.5 text-base leading-relaxed text-slate-800">
                          {step}
                        </p>
                      </li>
                    ))}
                  </ol>
                </section>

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
