import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import Navbar from '../components/Navbar';
import {
  applyBudgetAlternative,
  clearGroceryList,
  deleteGroceryItem,
  fetchGroceryList,
  fetchHouseholdDetails,
  fetchWeeklyMealPlans,
  generateGroceryList,
  refreshHouseholdPrices,
  suggestBudgetAlternatives,
  updateGroceryItem,
} from '../services/api';
import {
  addDaysIsoDate,
  formatCurrency,
  getMondayIsoDate,
  getPriceStatusMeta,
  MEAL_TYPE_LABELS,
} from '../utils/mealUtils';

export default function GroceryListPage() {
  const { householdId } = useParams();

  const [weekStart, setWeekStart] = useState(() => getMondayIsoDate());
  const [household, setHousehold] = useState(null);
  const [weeklyMeals, setWeeklyMeals] = useState([]);
  const [selectedMealIds, setSelectedMealIds] = useState([]);
  const [useWeekScope, setUseWeekScope] = useState(true);

  const [groceryData, setGroceryData] = useState({
    items: [],
    pendingItems: [],
    purchasedItems: [],
    counts: { total: 0, pending: 0, purchased: 0, manualReview: 0 },
    costSummary: null,
    budgetSummaries: [],
    summary: null,
  });

  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState('');
  const [actionError, setActionError] = useState('');
  const [busyId, setBusyId] = useState('');
  const [refreshingPrices, setRefreshingPrices] = useState(false);

  const handleRefreshPrices = async () => {
    setRefreshingPrices(true);
    try {
      await refreshHouseholdPrices(householdId);
      const updated = await fetchGroceryList(householdId);
      setGroceryData(updated);
    } catch (err) {
      setError(err.message || 'Unable to refresh live prices.');
    } finally {
      setRefreshingPrices(false);
    }
  };

  // AI Smart Alternatives state
  const [altPreferences, setAltPreferences] = useState('');
  const [loadingAlts, setLoadingAlts] = useState(false);
  const [altsError, setAltsError] = useState('');
  const [altsResult, setAltsResult] = useState(null);
  const [applyingAltIndex, setApplyingAltIndex] = useState(-1);
  const [altSuccessMsg, setAltSuccessMsg] = useState('');

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [hhData, mealsData, listData] = await Promise.all([
        fetchHouseholdDetails(householdId),
        fetchWeeklyMealPlans(householdId, weekStart),
        fetchGroceryList(householdId),
      ]);
      setHousehold(hhData);
      setWeeklyMeals(mealsData.mealPlans);
      setSelectedMealIds(mealsData.mealPlans.map((m) => m.id));
      setGroceryData({
        ...listData,
        summary: null,
      });
      setError('');
    } catch (err) {
      setError(err.message || 'Unable to load grocery list.');
    } finally {
      setLoading(false);
    }
  }, [householdId, weekStart]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const syncRefreshedList = (refreshed) => {
    setGroceryData((prev) => ({
      ...refreshed,
      summary: prev.summary
        ? {
            ...prev.summary,
            missingItemsCount:
              refreshed.counts?.pending ?? refreshed.pendingItems?.length ?? 0,
            manualReviewCount: refreshed.counts?.manualReview ?? 0,
          }
        : null,
    }));
  };

  const toggleMealSelection = (mealId) => {
    setUseWeekScope(false);
    setSelectedMealIds((prev) =>
      prev.includes(mealId)
        ? prev.filter((id) => id !== mealId)
        : [...prev, mealId]
    );
  };

  const handleGenerate = async () => {
    setGenerating(true);
    setActionError('');

    try {
      const payload =
        !useWeekScope && selectedMealIds.length > 0
          ? { mealPlanIds: selectedMealIds }
          : { weekStart };

      const result = await generateGroceryList(householdId, payload);
      setGroceryData(result);
    } catch (err) {
      setActionError(err.message || 'Unable to generate grocery list.');
    } finally {
      setGenerating(false);
    }
  };

  const handleToggleStatus = async (item) => {
    const nextStatus = item.status === 'purchased' ? 'pending' : 'purchased';
    setBusyId(item.id);
    setActionError('');

    try {
      await updateGroceryItem(householdId, item.id, { status: nextStatus });
      const refreshed = await fetchGroceryList(householdId);
      syncRefreshedList(refreshed);
    } catch (err) {
      setActionError(err.message || 'Unable to update item status.');
    } finally {
      setBusyId('');
    }
  };

  const handleAssignMember = async (itemId, memberId) => {
    setBusyId(itemId);
    setActionError('');

    try {
      await updateGroceryItem(householdId, itemId, {
        assignedTo: memberId || null,
      });
      const refreshed = await fetchGroceryList(householdId);
      syncRefreshedList(refreshed);
    } catch (err) {
      setActionError(err.message || 'Unable to assign grocery item.');
    } finally {
      setBusyId('');
    }
  };

  const handleDeleteItem = async (itemId) => {
    setBusyId(itemId);
    setActionError('');
    try {
      await deleteGroceryItem(householdId, itemId);
      const refreshed = await fetchGroceryList(householdId);
      syncRefreshedList(refreshed);
    } catch (err) {
      setActionError(err.message || 'Unable to delete grocery item.');
    } finally {
      setBusyId('');
    }
  };

  const handleClearPurchased = async () => {
    setActionError('');
    try {
      await clearGroceryList(householdId, 'purchased');
      const refreshed = await fetchGroceryList(householdId);
      syncRefreshedList(refreshed);
    } catch (err) {
      setActionError(err.message || 'Unable to clear purchased items.');
    }
  };

  const handleSuggestAlternatives = async () => {
    setLoadingAlts(true);
    setAltsError('');
    setAltSuccessMsg('');

    try {
      const overBudget = (groceryData.budgetSummaries || []).find((b) => b.isOverBudget);
      const data = await suggestBudgetAlternatives(householdId, {
        scope: 'grocery-list',
        periodType: overBudget?.periodType,
        preferences: altPreferences,
      });
      setAltsResult(data);
    } catch (err) {
      setAltsError(err.message || 'Unable to fetch AI budget alternatives.');
    } finally {
      setLoadingAlts(false);
    }
  };

  const handleApproveAlternative = async (suggestion, index) => {
    if (!suggestion.groceryItemId) {
      setAltsError(
        `Could not match "${suggestion.originalIngredient}" to a pending grocery item.`
      );
      return;
    }

    setApplyingAltIndex(index);
    setAltsError('');
    setAltSuccessMsg('');

    try {
      const updated = await applyBudgetAlternative(householdId, {
        targetType: 'grocery-item',
        groceryItemId: suggestion.groceryItemId,
        originalIngredient: suggestion.originalIngredient,
        replacementIngredient: suggestion.replacementIngredient,
        replacementQuantity: suggestion.replacementQuantity,
        replacementUnit: suggestion.replacementUnit,
      });

      syncRefreshedList(updated);
      setAltsResult((prev) =>
        prev
          ? {
              ...prev,
              suggestions: prev.suggestions.filter((_, i) => i !== index),
            }
          : null
      );
      setAltSuccessMsg(
        `Replaced "${suggestion.originalIngredient}" with "${suggestion.replacementIngredient}" and recalculated costs.`
      );
    } catch (err) {
      setAltsError(err.message || 'Unable to apply substitution.');
    } finally {
      setApplyingAltIndex(-1);
    }
  };

  const handleRejectAlternative = (index) => {
    setAltsResult((prev) =>
      prev
        ? {
            ...prev,
            suggestions: prev.suggestions.filter((_, i) => i !== index),
          }
        : null
    );
  };

  const overBudgetList = (groceryData.budgetSummaries || []).filter((b) => b.isOverBudget);
  const costSummary = groceryData.costSummary;

  const renderGrocerySection = (title, items, emptyText) => (
    <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-semibold text-slate-900">
          {title} ({items.length})
        </h2>
        {title === 'Purchased' && items.length > 0 && (
          <button
            type="button"
            onClick={handleClearPurchased}
            className="text-xs font-medium text-rose-700 underline hover:text-rose-900 cursor-pointer"
          >
            Clear Purchased
          </button>
        )}
      </div>

      {items.length === 0 ? (
        <p className="text-sm text-slate-500">{emptyText}</p>
      ) : (
        <ul className="divide-y divide-slate-200">
          {items.map((item) => (
            <li
              key={item.id}
              className="py-4 first:pt-0 last:pb-0 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between"
            >
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={busyId === item.id}
                    onClick={() => handleToggleStatus(item)}
                    className={`rounded-md border px-2.5 py-1 text-xs font-medium cursor-pointer ${
                      item.status === 'purchased'
                        ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                        : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    {item.status === 'purchased' ? 'Purchased ✓' : 'Mark Purchased'}
                  </button>

                  <span
                    className={`font-semibold ${
                      item.status === 'purchased'
                        ? 'line-through text-slate-400'
                        : 'text-slate-900'
                    }`}
                  >
                    {item.name}
                  </span>

                  {item.pricing?.priceAvailable ? (
                    <>
                      <span className="rounded-full bg-slate-100 px-2.5 py-0.5 font-mono text-xs font-semibold text-slate-800">
                        Est. {formatCurrency(item.pricing.estimatedCost, item.pricing.currency)}
                      </span>
                      {(() => {
                        const badge = getPriceStatusMeta(
                          item.pricing.priceStatus,
                          item.pricing.isStale
                        );
                        return (
                          <span
                            className={`rounded-full border px-2 py-0.5 text-[11px] font-medium ${badge.className}`}
                          >
                            {badge.label}
                          </span>
                        );
                      })()}
                    </>
                  ) : (
                    <span className="rounded-full bg-amber-50 px-2.5 py-0.5 text-xs font-medium text-amber-700">
                      {item.pricing?.reason === 'incompatible_unit'
                        ? 'Price unit mismatch'
                        : 'Unavailable Price'}
                    </span>
                  )}

                  {item.needsManualReview && (
                    <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-medium text-amber-800">
                      Needs Manual Review
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap gap-4 text-xs text-slate-600">
                  <span>
                    Required:{' '}
                    <strong className="font-mono text-slate-800">
                      {item.requiredQuantity} {item.unit}
                    </strong>
                  </span>
                  <span>
                    In Pantry:{' '}
                    <strong className="font-mono text-emerald-700">
                      {item.availableQuantity} {item.unit}
                    </strong>
                  </span>
                  <span>
                    Missing:{' '}
                    <strong className="font-mono text-rose-700">
                      {item.missingQuantity} {item.unit}
                    </strong>
                  </span>
                  {item.pricing?.priceEntry && (
                    <span>
                      Rate:{' '}
                      <strong className="font-mono text-slate-700">
                        {formatCurrency(
                          item.pricing.priceEntry.priceAmount,
                          item.pricing.priceEntry.currency
                        )}{' '}
                        / {item.pricing.priceEntry.basisQuantity}{' '}
                        {item.pricing.priceEntry.basisUnit || 'unit'}
                      </strong>
                      {item.pricing.priceEntry.source && (
                        <> ({item.pricing.priceEntry.source})</>
                      )}
                      {item.pricing.priceEntry.productUrl && (
                        <>
                          {' · '}
                          <a
                            href={item.pricing.priceEntry.productUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="underline text-slate-700"
                          >
                            Listing
                          </a>
                        </>
                      )}
                      {(item.pricing.priceEntry.fetchedAt ||
                        item.pricing.priceEntry.updatedAt) && (
                        <>
                          {' · '}
                          {new Date(
                            item.pricing.priceEntry.fetchedAt ||
                              item.pricing.priceEntry.updatedAt
                          ).toLocaleDateString()}
                        </>
                      )}
                    </span>
                  )}
                </div>

                {item.needsManualReview && item.reviewReason && (
                  <p className="text-xs text-amber-700">{item.reviewReason}</p>
                )}

                {item.sourceMealPlans?.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {item.sourceMealPlans.map((src, idx) => (
                      <span
                        key={`${src.mealPlanId}-${idx}`}
                        className="rounded bg-slate-100 px-2 py-0.5 text-[11px] text-slate-600"
                      >
                        {src.recipeName} ({src.date} &middot;{' '}
                        {MEAL_TYPE_LABELS[src.mealType] || src.mealType}:{' '}
                        {src.quantity} {src.unit})
                      </span>
                    ))}
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <label className="text-xs text-slate-500">Assign:</label>
                <select
                  disabled={busyId === item.id}
                  value={item.assignedTo?.id || ''}
                  onChange={(e) => handleAssignMember(item.id, e.target.value)}
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-800"
                >
                  <option value="">Unassigned</option>
                  {(household?.members || []).map((member) => (
                    <option key={member.id} value={member.id}>
                      {member.name}
                    </option>
                  ))}
                </select>

                <button
                  type="button"
                  disabled={busyId === item.id}
                  onClick={() => handleDeleteItem(item.id)}
                  className="rounded-lg border border-rose-200 bg-white px-2.5 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-50 disabled:opacity-50 cursor-pointer"
                >
                  Remove
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );

  return (
    <div className="min-h-screen bg-slate-50">
      <Navbar />

      <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6 space-y-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <Link
              to={`/households/${householdId}`}
              className="text-sm font-medium text-slate-600 hover:text-slate-900"
            >
              &larr; Back to {household?.name || 'Household'}
            </Link>
            <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-900">
              Household Grocery List &amp; Budget
            </h1>
            <p className="mt-1 text-sm text-slate-600">
              Shopping costs include only missing quantities after subtracting pantry inventory.
            </p>
          </div>

          <div className="flex flex-wrap gap-2 text-sm">
            <Link
              to={`/households/${householdId}/meal-plan`}
              className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 font-medium text-slate-700 hover:bg-slate-50"
            >
              Meal Planner
            </Link>
            <Link
              to={`/households/${householdId}/pantry`}
              className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 font-medium text-slate-700 hover:bg-slate-50"
            >
              Pantry &amp; Prices
            </Link>
            <Link
              to={`/households/${householdId}/expenses`}
              state={{
                prefillExpense: costSummary
                  ? {
                      description: `${household?.name || 'Household'} Grocery Run`,
                      totalAmount:
                        costSummary.totalShoppingCost > 0
                          ? costSummary.totalShoppingCost
                          : '',
                      currency: costSummary.currency || 'INR',
                      linkedGroceryIds: [
                        ...(groceryData.purchasedItems || []),
                        ...(groceryData.pendingItems || []),
                      ].map((i) => i.id),
                    }
                  : null,
              }}
              className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 font-medium text-slate-700 hover:bg-slate-50"
            >
              Expenses &amp; Split
            </Link>
          </div>
        </div>

        {!loading && costSummary && (
          <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm space-y-4">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="text-lg font-semibold text-slate-900">
                  Shopping Cost &amp; Budget Overview
                </h2>
                {groceryData.pricingMeta?.locationLabel && (
                  <p className="text-xs text-slate-500">
                    Pricing region: <strong>{groceryData.pricingMeta.locationLabel}</strong>
                    {' · '}
                    Auto Est.:{' '}
                    <span className="font-mono text-sky-800">
                      {formatCurrency(
                        costSummary.automaticEstimatedCost ?? 0,
                        costSummary.currency
                      )}
                    </span>
                    {' · '}
                    Overrides:{' '}
                    <span className="font-mono text-indigo-800">
                      {formatCurrency(
                        costSummary.manualOverrideCost ?? 0,
                        costSummary.currency
                      )}
                    </span>
                  </p>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  disabled={refreshingPrices}
                  onClick={handleRefreshPrices}
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
                >
                  {refreshingPrices ? 'Refreshing...' : 'Refresh Live Prices'}
                </button>
                <Link
                  to={`/households/${householdId}`}
                  className="text-xs font-medium text-slate-700 underline"
                >
                  Configure Budgets &amp; Location
                </Link>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 text-xs">
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                <p className="text-slate-500">Est. Total Shopping</p>
                <p className="mt-1 font-mono text-base font-bold text-slate-900">
                  {formatCurrency(costSummary.totalShoppingCost, costSummary.currency)}
                </p>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                <p className="text-slate-500">Pending Cost</p>
                <p className="mt-1 font-mono text-base font-bold text-rose-700">
                  {formatCurrency(costSummary.pendingCost, costSummary.currency)}
                </p>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                <p className="text-slate-500">Purchased Cost</p>
                <p className="mt-1 font-mono text-base font-bold text-emerald-700">
                  {formatCurrency(costSummary.purchasedCost, costSummary.currency)}
                </p>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                <p className="text-slate-500">Missing Prices</p>
                <p className="mt-1 font-mono text-base font-bold text-amber-700">
                  {costSummary.missingPriceCount} / {costSummary.totalItemsCount}
                </p>
              </div>
            </div>

            {costSummary.missingPriceCount > 0 && (
              <p className="text-xs text-amber-700">
                {costSummary.missingPriceCount} grocery{' '}
                {costSummary.missingPriceCount === 1 ? 'item has' : 'items have'} no
                compatible price yet (
                {costSummary.missingPriceItems.map((i) => i.name).join(', ')}).{' '}
                <Link
                  to={`/households/${householdId}/pantry`}
                  className="font-medium underline"
                >
                  Add prices in Pantry &amp; Prices
                </Link>
                .
              </p>
            )}

            {(groceryData.budgetSummaries || []).length > 0 && (
              <div className="grid gap-4 sm:grid-cols-2">
                {groceryData.budgetSummaries.map((budget) => (
                  <div
                    key={budget.id}
                    className={`rounded-lg border p-4 space-y-2 ${
                      budget.isOverBudget
                        ? 'border-rose-300 bg-rose-50'
                        : 'border-slate-200 bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center justify-between text-sm">
                      <span className="font-semibold capitalize text-slate-900">
                        {budget.periodType} Budget:{' '}
                        {formatCurrency(budget.amount, budget.currency)}
                      </span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-xs font-medium ${
                          budget.isOverBudget
                            ? 'bg-rose-600 text-white'
                            : 'bg-emerald-100 text-emerald-800'
                        }`}
                      >
                        {budget.isOverBudget
                          ? `Over by ${formatCurrency(budget.overBudgetAmount, budget.currency)}`
                          : `${formatCurrency(budget.remainingBudget, budget.currency)} left`}
                      </span>
                    </div>

                    <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200">
                      <div
                        className={`h-full ${
                          budget.isOverBudget ? 'bg-rose-600' : 'bg-emerald-600'
                        }`}
                        style={{
                          width: `${Math.min(100, Math.max(0, budget.utilizationPercentage))}%`,
                        }}
                      />
                    </div>

                    <p className="text-xs text-slate-600">
                      Utilization: <strong>{budget.utilizationPercentage}%</strong>
                    </p>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}

        {!loading && groceryData.pendingItems.length > 0 && (
          <section
            className={`rounded-xl border p-6 shadow-sm space-y-4 ${
              overBudgetList.length > 0
                ? 'border-amber-300 bg-amber-50/40'
                : 'border-slate-200 bg-white'
            }`}
          >
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="text-lg font-semibold text-slate-900">
                  AI Smart Budget Alternatives
                </h2>
                <p className="text-xs text-slate-600">
                  {overBudgetList.length > 0
                    ? 'Your estimated shopping cost exceeds a household budget. Generate cheaper ingredient swaps and review before applying.'
                    : 'Optionally explore cheaper ingredient substitutions. Nothing changes unless you approve a swap.'}
                </p>
              </div>
            </div>

            <div className="flex flex-col gap-3 sm:flex-row">
              <input
                type="text"
                value={altPreferences}
                onChange={(e) => setAltPreferences(e.target.value)}
                placeholder="Optional dietary/cooking preferences (e.g., vegetarian, dairy-free, quick)"
                className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              />
              <button
                type="button"
                disabled={loadingAlts}
                onClick={handleSuggestAlternatives}
                className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-60 cursor-pointer"
              >
                {loadingAlts
                  ? 'Finding Cheaper Alternatives...'
                  : 'Suggest Cheaper Alternatives'}
              </button>
            </div>

            {altsError && (
              <div
                role="alert"
                className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700"
              >
                {altsError}
              </div>
            )}

            {altSuccessMsg && (
              <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
                {altSuccessMsg}
              </div>
            )}

            {altsResult && (
              <div className="space-y-3">
                {altsResult.summary && (
                  <p className="text-sm text-slate-700">{altsResult.summary}</p>
                )}

                {altsResult.suggestions.length === 0 ? (
                  <p className="text-xs text-slate-500">
                    All suggested substitutions have been reviewed.
                  </p>
                ) : (
                  <div className="grid gap-3 md:grid-cols-2">
                    {altsResult.suggestions.map((sug, idx) => (
                      <div
                        key={`${sug.originalIngredient}-${sug.replacementIngredient}-${idx}`}
                        className="rounded-lg border border-slate-200 bg-white p-4 space-y-2.5"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="text-sm">
                            <p className="font-semibold text-slate-900">
                              {sug.originalIngredient} &rarr; {sug.replacementIngredient}
                            </p>
                            <p className="text-xs text-slate-600">
                              Suggested qty:{' '}
                              <span className="font-mono font-medium">
                                {sug.replacementQuantity} {sug.replacementUnit}
                              </span>
                            </p>
                          </div>

                          {sug.savingsCalculable ? (
                            <span
                              className={`rounded-full px-2.5 py-0.5 font-mono text-xs font-semibold ${
                                sug.estimatedSavings > 0
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : 'bg-slate-100 text-slate-700'
                              }`}
                            >
                              {sug.estimatedSavings >= 0
                                ? `Save ${formatCurrency(sug.estimatedSavings, sug.currency)}`
                                : `+${formatCurrency(Math.abs(sug.estimatedSavings), sug.currency)}`}
                            </span>
                          ) : (
                            <span className="rounded-full bg-amber-50 px-2.5 py-0.5 text-[11px] font-medium text-amber-700">
                              Savings N/A
                            </span>
                          )}
                        </div>

                        <p className="text-xs text-slate-700">{sug.reason}</p>
                        {sug.compatibilityNote && (
                          <p className="text-[11px] text-slate-500">
                            {sug.compatibilityNote}
                          </p>
                        )}
                        {!sug.savingsCalculable && sug.savingsNote && (
                          <p className="text-[11px] text-amber-700">{sug.savingsNote}</p>
                        )}

                        <div className="flex gap-2 pt-1">
                          <button
                            type="button"
                            disabled={applyingAltIndex === idx || !sug.groceryItemId}
                            onClick={() => handleApproveAlternative(sug, idx)}
                            className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
                          >
                            {applyingAltIndex === idx ? 'Applying...' : 'Approve Swap'}
                          </button>
                          <button
                            type="button"
                            disabled={applyingAltIndex === idx}
                            onClick={() => handleRejectAlternative(idx)}
                            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                          >
                            Reject
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {altsResult.meta && (
                  <p className="text-[11px] text-slate-500">
                    Suggested via <span className="uppercase">{altsResult.meta.provider}</span> ({altsResult.meta.model}).{' '}
                    {altsResult.meta.pricingDisclaimer}
                  </p>
                )}
              </div>
            )}
          </section>
        )}

        <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm space-y-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-lg font-semibold text-slate-900">
                Generate from Planned Meals
              </h2>
              <p className="text-xs text-slate-500">
                Week starting {weekStart}. Regenerating refreshes quantities from
                your latest pantry without duplicating items.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setUseWeekScope(true);
                  setWeekStart((prev) => addDaysIsoDate(prev, -7));
                }}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                &larr; Prev Week
              </button>
              <button
                type="button"
                onClick={() => {
                  setUseWeekScope(true);
                  setWeekStart(getMondayIsoDate());
                }}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                This Week
              </button>
              <button
                type="button"
                onClick={() => {
                  setUseWeekScope(true);
                  setWeekStart((prev) => addDaysIsoDate(prev, 7));
                }}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Next Week &rarr;
              </button>
            </div>
          </div>

          {!loading && weeklyMeals.length === 0 ? (
            <p className="text-sm text-slate-500">
              No planned meals in this week.{' '}
              <Link
                to={`/households/${householdId}/meal-plan`}
                className="font-medium underline"
              >
                Schedule meals
              </Link>{' '}
              first to generate missing groceries.
            </p>
          ) : (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="text-slate-600">
                  Selected meals ({selectedMealIds.length} of {weeklyMeals.length}):
                </span>
                <div className="flex gap-3">
                  <button
                    type="button"
                    onClick={() => {
                      setUseWeekScope(true);
                      setSelectedMealIds(weeklyMeals.map((m) => m.id));
                    }}
                    className="font-medium text-slate-700 underline cursor-pointer"
                  >
                    Select All
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setUseWeekScope(false);
                      setSelectedMealIds([]);
                    }}
                    className="font-medium text-slate-700 underline cursor-pointer"
                  >
                    Clear Selection
                  </button>
                </div>
              </div>

              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {weeklyMeals.map((meal) => (
                  <label
                    key={meal.id}
                    className="flex items-start gap-2 rounded-lg border border-slate-200 bg-slate-50 p-2.5 text-xs cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      checked={selectedMealIds.includes(meal.id)}
                      onChange={() => toggleMealSelection(meal.id)}
                      className="mt-0.5 rounded border-slate-300"
                    />
                    <div>
                      <p className="font-semibold text-slate-800">
                        {meal.recipe.name}
                      </p>
                      <p className="text-slate-500">
                        {meal.date} &middot;{' '}
                        {MEAL_TYPE_LABELS[meal.mealType] || meal.mealType} &middot;{' '}
                        {meal.servings} srv
                      </p>
                    </div>
                  </label>
                ))}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <p className="text-xs text-slate-500">
                  Marking an item purchased tracks shopping progress and does not
                  auto-deduct pantry quantities.
                </p>
                <button
                  type="button"
                  disabled={generating || (!useWeekScope && selectedMealIds.length === 0)}
                  onClick={handleGenerate}
                  className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
                >
                  {generating
                    ? 'Calculating Missing Items...'
                    : 'Generate / Refresh Grocery List'}
                </button>
              </div>
            </div>
          )}

          {actionError && (
            <div
              role="alert"
              className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700"
            >
              {actionError}
            </div>
          )}

          {!loading && (
            <div className="grid grid-cols-2 gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3 text-center text-xs sm:grid-cols-5">
              <div>
                <p className="text-slate-500">Pending Items</p>
                <p className="font-semibold text-rose-700">
                  {groceryData.counts?.pending ?? 0}
                </p>
              </div>
              <div>
                <p className="text-slate-500">Purchased Items</p>
                <p className="font-semibold text-emerald-700">
                  {groceryData.counts?.purchased ?? 0}
                </p>
              </div>
              <div>
                <p className="text-slate-500">Manual Review</p>
                <p className="font-semibold text-amber-700">
                  {groceryData.counts?.manualReview ?? 0}
                </p>
              </div>
              <div>
                <p className="text-slate-500">Meals Analyzed</p>
                <p className="font-semibold text-slate-900">
                  {groceryData.summary ? groceryData.summary.selectedMealPlansCount : '—'}
                </p>
              </div>
              <div>
                <p className="text-slate-500">Covered by Pantry</p>
                <p className="font-semibold text-emerald-700">
                  {groceryData.summary ? groceryData.summary.coveredByPantryCount : '—'}
                </p>
              </div>
            </div>
          )}
        </section>

        {loading && (
          <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500 shadow-sm">
            Loading grocery list...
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
          <div className="space-y-6">
            {renderGrocerySection(
              'Pending',
              groceryData.pendingItems,
              'No pending grocery items. Generate from planned meals above or check purchased items.'
            )}
            {renderGrocerySection(
              'Purchased',
              groceryData.purchasedItems,
              'No items marked as purchased yet.'
            )}
          </div>
        )}
      </main>
    </div>
  );
}
