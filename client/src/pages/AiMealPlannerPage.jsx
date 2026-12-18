import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import Navbar from '../components/Navbar';
import RecipeForm from '../components/RecipeForm';
import {
  createIngredientPrice,
  createRecipe,
  estimatePlanCost,
  fetchMyHouseholds,
  generateAiMealPlan,
  saveGeneratedMealToHousehold,
  updateIngredientPrice,
} from '../services/api';
import {
  formatCurrency,
  getPriceStatusMeta,
  MEAL_TYPES,
  MEAL_TYPE_LABELS,
  SUPPORTED_CURRENCIES,
} from '../utils/mealUtils';

export default function AiMealPlannerPage() {
  const [prompt, setPrompt] = useState('');

  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState('');
  const [lastPayload, setLastPayload] = useState(null);

  const [aiResult, setAiResult] = useState(null);
  const [draftPlan, setDraftPlan] = useState(null);
  const [planCostData, setPlanCostData] = useState(null);
  const [estimatingCosts, setEstimatingCosts] = useState(false);
  const [editing, setEditing] = useState(false);

  // Inline live price editor state inside generated plan / alternatives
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

  const refreshPlanCosts = useCallback(
    async (householdId, plan) => {
      if (!householdId || !plan?.recipe) {
        setPlanCostData(null);
        return;
      }
      setEstimatingCosts(true);
      try {
        const estimated = await estimatePlanCost(householdId, {
          recipe: {
            servings: plan.recipe.servings,
            ingredients: plan.recipe.ingredients || [],
          },
          alternatives: (plan.alternatives || []).map((alt) => ({
            title: alt.title,
            ingredients: alt.ingredients || [],
          })),
        });
        setPlanCostData(estimated);
      } catch {
        // Non-blocking fallback
      } finally {
        setEstimatingCosts(false);
      }
    },
    []
  );

  useEffect(() => {
    if (saveForm.householdId && draftPlan?.recipe) {
      refreshPlanCosts(saveForm.householdId, draftPlan);
    }
  }, [saveForm.householdId, draftPlan, refreshPlanCosts]);

  const buildRequestPayload = (overridePrompt, overrideHouseholdId) => {
    const targetHh = overrideHouseholdId ?? saveForm.householdId;
    return {
      prompt: (overridePrompt ?? prompt).trim(),
      ...(targetHh ? { householdId: targetHh } : {}),
    };
  };

  const runGeneration = async (payload) => {
    setGenerating(true);
    setError('');
    setLastPayload(payload);
    setEditingPriceKey('');
    setInlinePriceError('');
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
      const nextDraft = {
        recipe: data.mealPlan.recipe,
        notes: data.mealPlan.notes || '',
        alternatives: data.mealPlan.alternatives || [],
      };
      setDraftPlan(nextDraft);
      if (data.pricing || data.shoppingList || data.alternativesPricing) {
        setPlanCostData({
          pricing: data.pricing || null,
          shoppingList: data.shoppingList || null,
          alternativesPricing: data.alternativesPricing || [],
        });
      } else {
        setPlanCostData(null);
      }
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

  const openInlinePriceEditor = (key, ingredient, existingPriceEntry = null) => {
    const hasHouseholdDocId =
      existingPriceEntry?.id &&
      existingPriceEntry.priceType !== 'regional_estimate' &&
      !String(existingPriceEntry.id).startsWith('regional_') &&
      !String(existingPriceEntry.id).startsWith('live_');
    setEditingPriceKey(key);
    setInlinePriceError('');
    setInlinePriceForm({
      priceId: hasHouseholdDocId ? existingPriceEntry.id : '',
      name: ingredient.name,
      priceAmount: existingPriceEntry ? String(existingPriceEntry.priceAmount) : '',
      basisQuantity: existingPriceEntry
        ? String(existingPriceEntry.basisQuantity)
        : String(ingredient.quantity || ingredient.requiredQuantity || 1),
      basisUnit: existingPriceEntry
        ? existingPriceEntry.basisUnit
        : ingredient.unit || '',
      currency: existingPriceEntry?.currency || 'INR',
      source: 'Household manual override',
    });
  };

  const handleSaveInlinePrice = async (event) => {
    event.preventDefault();
    if (!saveForm.householdId) return;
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
          saveForm.householdId,
          inlinePriceForm.priceId,
          payload
        );
      } else {
        await createIngredientPrice(saveForm.householdId, payload);
      }
      setEditingPriceKey('');
      await refreshPlanCosts(saveForm.householdId, draftPlan);
    } catch (err) {
      setInlinePriceError(err.message || 'Unable to save ingredient price.');
    } finally {
      setSavingInlinePrice(false);
    }
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    const payload = buildRequestPayload();
    if (!payload.prompt) {
      setError('Please describe what you would like to cook.');
      return;
    }
    await runGeneration(payload);
  };

  const handleRetry = async () => {
    if (!lastPayload) return;
    await runGeneration(lastPayload);
  };

  const handleTryAlternative = async (altTitle) => {
    const servingsCount = draftPlan?.recipe?.servings;
    const nextPrompt = servingsCount
      ? `${altTitle} for ${servingsCount} people`
      : altTitle;
    setPrompt(nextPrompt);
    await runGeneration(buildRequestPayload(nextPrompt));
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
      const { recipe: createdRecipe } = await saveGeneratedMealToHousehold(
        saveForm.householdId,
        {
          recipe: draftPlan.recipe,
          date: saveForm.date,
          mealType: saveForm.mealType,
          servings: draftPlan.recipe.servings,
          notes: draftPlan.notes,
        }
      );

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
                placeholder="e.g., Chicken biriyani for 6 people, or spicy lentil dinner for 4 under 500 BDT using spinach and garlic"
                className="mt-1.5 w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 focus:border-slate-500 focus:outline-none"
              />
              <p className="mt-1.5 text-xs text-slate-500">
                Dish name, number of people, budget, ingredients, and dietary
                preferences are automatically detected from your text.
              </p>
            </div>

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

                  <div className="grid grid-cols-2 gap-4 rounded-lg border border-slate-200 bg-slate-50 p-4 text-center text-sm sm:grid-cols-6">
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
                    <div>
                      <p className="text-xs text-slate-500">Est. Full Recipe Cost</p>
                      <p className="font-mono font-semibold text-slate-900">
                        {planCostData?.pricing
                          ? formatCurrency(
                              planCostData.pricing.totalEstimatedCost,
                              planCostData.pricing.currency
                            )
                          : saveForm.householdId
                            ? '...'
                            : 'Select household'}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs text-slate-500">Cost / Serving</p>
                      <p className="font-mono font-semibold text-slate-900">
                        {planCostData?.pricing
                          ? formatCurrency(
                              planCostData.pricing.costPerServing,
                              planCostData.pricing.currency
                            )
                          : saveForm.householdId
                            ? '...'
                            : '—'}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs text-slate-500">Est. Shopping (To Buy)</p>
                      <p className="font-mono font-bold text-emerald-700">
                        {planCostData?.shoppingList?.summary
                          ? formatCurrency(
                              planCostData.shoppingList.summary.totalShoppingCost,
                              planCostData.shoppingList.summary.currency
                            )
                          : saveForm.householdId
                            ? '...'
                            : 'Select household'}
                      </p>
                    </div>
                  </div>

                  {households.length > 0 && (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-4 py-2.5 text-xs">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-slate-600">Pricing Household:</span>
                        <select
                          value={saveForm.householdId}
                          onChange={(e) =>
                            setSaveForm((prev) => ({
                              ...prev,
                              householdId: e.target.value,
                            }))
                          }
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
                          disabled={estimatingCosts}
                          onClick={() =>
                            refreshPlanCosts(saveForm.householdId, draftPlan)
                          }
                          className="rounded border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50 cursor-pointer"
                        >
                          {estimatingCosts ? 'Updating...' : 'Refresh Live Prices'}
                        </button>
                      </div>

                      {planCostData?.pricing && (
                        <span className="text-slate-600">
                          {planCostData.pricing.pricedCount} /{' '}
                          {planCostData.pricing.totalIngredientsCount} ingredients priced
                          {planCostData.pricing.missingPriceCount > 0 && (
                            <>
                              {' '}
                              &middot;{' '}
                              <Link
                                to={`/households/${saveForm.householdId}/pantry`}
                                className="font-medium text-amber-700 underline"
                              >
                                {planCostData.pricing.missingPriceCount} unpriced
                              </Link>
                            </>
                          )}
                        </span>
                      )}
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

                  {/* Separated Spacious Ingredients + Estimated Prices Section */}
                  <div className="space-y-3 border-t border-slate-200 pt-5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-base font-semibold text-slate-900">
                        Required Ingredients &amp; Estimated Pricing
                      </h3>
                      {planCostData?.pricing && (
                        <span className="font-mono text-sm font-semibold text-slate-900">
                          Full Cost:{' '}
                          {formatCurrency(
                            planCostData.pricing.totalEstimatedCost,
                            planCostData.pricing.currency
                          )}
                        </span>
                      )}
                    </div>

                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-sm">
                        <thead className="border-b border-slate-200 text-xs uppercase tracking-wide text-slate-500">
                          <tr>
                            <th className="py-2 pr-4">Ingredient</th>
                            <th className="py-2 px-3 text-right">Required Qty</th>
                            {saveForm.householdId && (
                              <th className="py-2 px-3 text-right">In Pantry</th>
                            )}
                            {planCostData?.pricing && (
                              <>
                                <th className="py-2 px-3 text-right">Price Reference</th>
                                <th className="py-2 pl-3 text-right">Estimated Cost</th>
                              </>
                            )}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {draftPlan.recipe.ingredients.map((item, idx) => {
                            const pricedItem = planCostData?.pricing?.items?.[idx];
                            const shoppingItem = (
                              planCostData?.shoppingList?.items || []
                            ).find(
                              (s) =>
                                s.name.toLowerCase() === item.name.toLowerCase()
                            );
                            const rowKey = `main-${idx}`;
                            const isEditingPrice = editingPriceKey === rowKey;

                            return (
                              <tr key={`${item.name}-${idx}`} className="align-top">
                                <td className="py-2.5 pr-4">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <span className="font-medium text-slate-800">
                                      {item.name}
                                    </span>
                                    {pricedItem?.priceStatus && (
                                      <span
                                        className={`rounded-full border px-2 py-0.5 text-[10px] font-medium ${
                                          getPriceStatusMeta(
                                            pricedItem.priceStatus,
                                            pricedItem.isStale
                                          ).className
                                        }`}
                                      >
                                        {
                                          getPriceStatusMeta(
                                            pricedItem.priceStatus,
                                            pricedItem.isStale
                                          ).shortLabel
                                        }
                                      </span>
                                    )}
                                  </div>
                                  {pricedItem?.conversionAssumption && (
                                    <p className="mt-0.5 text-[11px] text-slate-500 italic">
                                      {pricedItem.conversionAssumption}
                                    </p>
                                  )}
                                  {isEditingPrice && saveForm.householdId && (
                                    <form
                                      onSubmit={handleSaveInlinePrice}
                                      className="mt-2 flex flex-wrap items-end gap-2 rounded-lg border border-slate-200 bg-slate-50 p-2 text-xs"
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
                                <td className="py-2.5 px-3 text-right font-mono text-slate-700">
                                  {item.quantity} {item.unit}
                                </td>
                                {saveForm.householdId && (
                                  <td className="py-2.5 px-3 text-right font-mono text-emerald-700">
                                    {shoppingItem?.availableInPantry > 0
                                      ? `${shoppingItem.availableInPantry} ${shoppingItem.unit}`
                                      : '0'}
                                  </td>
                                )}
                                {planCostData?.pricing && (
                                  <>
                                    <td className="py-2.5 px-3 text-right text-xs">
                                      {pricedItem?.priceEntry ? (
                                        <div className="space-y-0.5">
                                          <p className="font-mono text-slate-700">
                                            {formatCurrency(
                                              pricedItem.priceEntry.priceAmount,
                                              pricedItem.priceEntry.currency
                                            )}
                                            /{pricedItem.priceEntry.basisQuantity}
                                            {pricedItem.priceEntry.basisUnit || 'u'}
                                          </p>
                                          {saveForm.householdId && (
                                            <button
                                              type="button"
                                              onClick={() =>
                                                openInlinePriceEditor(
                                                  rowKey,
                                                  item,
                                                  pricedItem.priceEntry
                                                )
                                              }
                                              className="text-[11px] font-medium text-slate-500 underline hover:text-slate-900 cursor-pointer"
                                            >
                                              {pricedItem.isManualOverride
                                                ? 'Edit override'
                                                : 'Correct price'}
                                            </button>
                                          )}
                                        </div>
                                      ) : saveForm.householdId ? (
                                        <button
                                          type="button"
                                          onClick={() =>
                                            openInlinePriceEditor(rowKey, item)
                                          }
                                          className="text-[11px] font-medium text-slate-500 underline hover:text-slate-900 cursor-pointer"
                                        >
                                          Optional: Correct price
                                        </button>
                                      ) : (
                                        <span className="text-slate-400">—</span>
                                      )}
                                    </td>
                                    <td className="py-2.5 pl-3 text-right font-mono text-sm">
                                      {pricedItem?.priceAvailable ? (
                                        <span className="font-semibold text-slate-900">
                                          {formatCurrency(
                                            pricedItem.estimatedCost,
                                            pricedItem.currency
                                          )}
                                        </span>
                                      ) : (
                                        <span className="font-sans text-xs text-slate-500">
                                          Unavailable
                                        </span>
                                      )}
                                    </td>
                                  </>
                                )}
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  {/* Separated Spacious Cooking Instructions Section */}
                  <div className="space-y-3 border-t border-slate-200 pt-5">
                    <h3 className="text-base font-semibold text-slate-900">
                      Cooking Instructions
                    </h3>
                    <ol className="space-y-2.5">
                      {draftPlan.recipe.instructions.map((step, idx) => (
                        <li
                          key={idx}
                          className="flex items-start gap-3 rounded-lg border border-slate-200 bg-slate-50/70 p-3.5 text-sm text-slate-800"
                        >
                          <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-slate-900 text-xs font-bold text-white">
                            {idx + 1}
                          </span>
                          <span className="pt-0.5 leading-relaxed">{step}</span>
                        </li>
                      ))}
                    </ol>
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
                  <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm space-y-4">
                    <div>
                      <h3 className="text-base font-semibold text-slate-900">
                        Alternative Suggestions &amp; Cost Comparison
                      </h3>
                      <p className="text-xs text-slate-500">
                        Estimated costs below are resolved automatically per ingredient (household overrides, live market rates, regional references, or fallback estimates).
                      </p>
                    </div>

                    <div className="grid gap-4 lg:grid-cols-3">
                      {draftPlan.alternatives.map((alt, idx) => {
                        const altCost = planCostData?.alternativesPricing?.[idx];
                        const altPricing = altCost?.pricing;
                        const altShopping = altCost?.shoppingList?.summary;
                        const altIngredients = alt.ingredients || [];

                        return (
                          <div
                            key={`${alt.title}-${idx}`}
                            className="flex flex-col justify-between rounded-lg border border-slate-200 bg-slate-50 p-4 space-y-3"
                          >
                            <div className="space-y-2">
                              <div className="flex items-start justify-between gap-2">
                                <p className="font-semibold text-slate-900 text-sm">
                                  {alt.title}
                                </p>
                                {altPricing && altCost?.hasIngredients && (
                                  <span className="shrink-0 rounded-full bg-slate-900 px-2.5 py-0.5 font-mono text-xs font-bold text-white">
                                    {formatCurrency(
                                      altPricing.totalEstimatedCost,
                                      altPricing.currency
                                    )}
                                  </span>
                                )}
                              </div>

                              <p className="text-xs text-slate-600">{alt.reason}</p>

                              {alt.substitutionSummary && (
                                <p className="text-xs text-slate-500">
                                  {alt.substitutionSummary}
                                </p>
                              )}

                              {altCost?.hasIngredients && altPricing && (
                                <div className="rounded-md border border-slate-200 bg-white p-2.5 text-xs space-y-1">
                                  <div className="flex items-center justify-between">
                                    <span className="text-slate-500">Est. Full Cost:</span>
                                    <span className="font-mono font-semibold text-slate-900">
                                      {formatCurrency(
                                        altPricing.totalEstimatedCost,
                                        altPricing.currency
                                      )}
                                    </span>
                                  </div>
                                  <div className="flex items-center justify-between">
                                    <span className="text-slate-500">Cost / Serving:</span>
                                    <span className="font-mono font-medium text-slate-700">
                                      {formatCurrency(
                                        altPricing.costPerServing,
                                        altPricing.currency
                                      )}
                                    </span>
                                  </div>
                                  {altShopping && (
                                    <div className="flex items-center justify-between">
                                      <span className="text-slate-500">
                                        To Buy (After Pantry):
                                      </span>
                                      <span className="font-mono font-semibold text-emerald-700">
                                        {formatCurrency(
                                          altShopping.totalShoppingCost,
                                          altShopping.currency
                                        )}
                                      </span>
                                    </div>
                                  )}
                                  {altCost.savingsVsMain !== null && (
                                    <div className="flex items-center justify-between border-t border-slate-100 pt-1">
                                      <span className="text-slate-500">Vs Main Dish:</span>
                                      <span
                                        className={`font-mono font-bold ${
                                          altCost.savingsVsMain > 0
                                            ? 'text-emerald-700'
                                            : altCost.savingsVsMain < 0
                                              ? 'text-rose-700'
                                              : 'text-slate-700'
                                        }`}
                                      >
                                        {altCost.savingsVsMain > 0
                                          ? `Save ${formatCurrency(
                                              altCost.savingsVsMain,
                                              altPricing.currency
                                            )}`
                                          : altCost.savingsVsMain < 0
                                            ? `+${formatCurrency(
                                                Math.abs(altCost.savingsVsMain),
                                                altPricing.currency
                                              )} more`
                                            : 'Same priced cost'}
                                      </span>
                                    </div>
                                  )}
                                </div>
                              )}

                              {altIngredients.length > 0 && (
                                <div className="space-y-1 pt-1">
                                  <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                                    Ingredients &amp; Prices
                                  </p>
                                  <ul className="divide-y divide-slate-200 rounded border border-slate-200 bg-white px-2.5 text-xs">
                                    {altIngredients.map((ing, ingIdx) => {
                                      const pricedAltIng =
                                        altPricing?.items?.[ingIdx];
                                      const altKey = `alt-${idx}-${ingIdx}`;
                                      return (
                                        <li key={ingIdx} className="py-1.5 space-y-1">
                                          <div className="flex items-start justify-between gap-2">
                                            <div className="min-w-0">
                                              <span className="text-slate-800 font-medium">
                                                {ing.name}{' '}
                                                <span className="font-mono font-normal text-slate-500">
                                                  ({ing.quantity} {ing.unit})
                                                </span>
                                              </span>
                                              {pricedAltIng?.priceEntry && (
                                                <p className="text-[10px] text-slate-500">
                                                  {formatCurrency(
                                                    pricedAltIng.priceEntry.priceAmount,
                                                    pricedAltIng.priceEntry.currency
                                                  )}
                                                  /{pricedAltIng.priceEntry.basisQuantity}
                                                  {pricedAltIng.priceEntry.basisUnit || 'u'} ·{' '}
                                                  {
                                                    getPriceStatusMeta(
                                                      pricedAltIng.priceStatus,
                                                      pricedAltIng.isStale
                                                    ).shortLabel
                                                  }
                                                </p>
                                              )}
                                            </div>
                                            {pricedAltIng?.priceAvailable ? (
                                              saveForm.householdId ? (
                                                <button
                                                  type="button"
                                                  title="Optional: Correct price"
                                                  onClick={() =>
                                                    openInlinePriceEditor(
                                                      altKey,
                                                      ing,
                                                      pricedAltIng.priceEntry
                                                    )
                                                  }
                                                  className="shrink-0 font-mono font-semibold text-slate-900 underline cursor-pointer"
                                                >
                                                  {formatCurrency(
                                                    pricedAltIng.estimatedCost,
                                                    pricedAltIng.currency
                                                  )}
                                                </button>
                                              ) : (
                                                <span className="shrink-0 font-mono font-semibold text-slate-900">
                                                  {formatCurrency(
                                                    pricedAltIng.estimatedCost,
                                                    pricedAltIng.currency
                                                  )}
                                                </span>
                                              )
                                            ) : saveForm.householdId ? (
                                              <button
                                                type="button"
                                                onClick={() =>
                                                  openInlinePriceEditor(altKey, ing)
                                                }
                                                className="shrink-0 text-[11px] font-medium text-slate-500 underline cursor-pointer"
                                              >
                                                Correct price
                                              </button>
                                            ) : (
                                              <span className="text-[11px] text-slate-400">
                                                —
                                              </span>
                                            )}
                                          </div>

                                          {editingPriceKey === altKey &&
                                            saveForm.householdId && (
                                              <form
                                                onSubmit={handleSaveInlinePrice}
                                                className="flex flex-wrap items-end gap-1.5 rounded bg-slate-50 p-1.5 text-[11px]"
                                              >
                                                <input
                                                  type="number"
                                                  step="0.01"
                                                  min="0"
                                                  required
                                                  placeholder="Price"
                                                  value={inlinePriceForm.priceAmount}
                                                  onChange={(e) =>
                                                    setInlinePriceForm((prev) => ({
                                                      ...prev,
                                                      priceAmount: e.target.value,
                                                    }))
                                                  }
                                                  className="w-16 rounded border border-slate-300 bg-white px-1.5 py-0.5"
                                                />
                                                <span>/</span>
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
                                                  className="w-12 rounded border border-slate-300 bg-white px-1 py-0.5"
                                                />
                                                <input
                                                  type="text"
                                                  value={inlinePriceForm.basisUnit}
                                                  onChange={(e) =>
                                                    setInlinePriceForm((prev) => ({
                                                      ...prev,
                                                      basisUnit: e.target.value,
                                                    }))
                                                  }
                                                  className="w-12 rounded border border-slate-300 bg-white px-1 py-0.5"
                                                />
                                                <button
                                                  type="submit"
                                                  disabled={savingInlinePrice}
                                                  className="rounded bg-slate-900 px-2 py-0.5 font-medium text-white cursor-pointer"
                                                >
                                                  Save
                                                </button>
                                                <button
                                                  type="button"
                                                  onClick={() =>
                                                    setEditingPriceKey('')
                                                  }
                                                  className="text-slate-500 underline cursor-pointer"
                                                >
                                                  X
                                                </button>
                                              </form>
                                            )}
                                        </li>
                                      );
                                    })}
                                  </ul>
                                </div>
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
                        );
                      })}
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
