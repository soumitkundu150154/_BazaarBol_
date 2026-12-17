import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import Navbar from '../components/Navbar';
import {
  clearGroceryList,
  deleteGroceryItem,
  fetchGroceryList,
  fetchHouseholdDetails,
  fetchWeeklyMealPlans,
  generateGroceryList,
  updateGroceryItem,
} from '../services/api';
import {
  addDaysIsoDate,
  getMondayIsoDate,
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
    summary: null,
  });

  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState('');
  const [actionError, setActionError] = useState('');
  const [busyId, setBusyId] = useState('');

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

  const syncRefreshedList = (refreshed) => {
    setGroceryData((prev) => ({
      ...refreshed,
      summary: prev.summary
        ? {
            ...prev.summary,
            missingItemsCount: refreshed.counts?.pending ?? refreshed.pendingItems?.length ?? 0,
            manualReviewCount: refreshed.counts?.manualReview ?? 0,
          }
        : null,
    }));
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
              Household Grocery List
            </h1>
            <p className="mt-1 text-sm text-slate-600">
              Generate missing ingredients from your planned meals compared against your pantry.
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
              Pantry Inventory
            </Link>
          </div>
        </div>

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
