import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import Navbar from '../components/Navbar';
import {
  deleteHouseholdBudget,
  fetchCookingSessions,
  fetchHouseholdBalances,
  fetchHouseholdBudgets,
  fetchHouseholdDetails,
  updateHouseholdLocation,
  upsertHouseholdBudget,
} from '../services/api';
import {
  formatCurrency,
  INDIAN_CITY_PRESETS,
  SUPPORTED_CURRENCIES,
} from '../utils/mealUtils';

export default function HouseholdDetailsPage() {
  const { householdId } = useParams();

  const [household, setHousehold] = useState(null);
  const [budgetData, setBudgetData] = useState({
    budgets: [],
    costSummary: null,
  });
  const [balancesData, setBalancesData] = useState(null);
  const [activeCookingSessions, setActiveCookingSessions] = useState([]);
  const [budgetForm, setBudgetForm] = useState({
    periodType: 'weekly',
    amount: '',
    currency: 'INR',
  });
  const [savingBudget, setSavingBudget] = useState(false);
  const [budgetError, setBudgetError] = useState('');

  // Household pricing location config
  const [locationForm, setLocationForm] = useState({
    country: 'India',
    state: '',
    city: '',
    pincode: '',
    currency: 'INR',
  });
  const [savingLocation, setSavingLocation] = useState(false);
  const [locationMsg, setLocationMsg] = useState('');
  const [locationError, setLocationError] = useState('');

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);

  const loadDetails = useCallback(async () => {
    setLoading(true);
    try {
      const [hhData, budgetsInfo, balancesInfo, cookingInfo] = await Promise.all([
        fetchHouseholdDetails(householdId),
        fetchHouseholdBudgets(householdId),
        fetchHouseholdBalances(householdId).catch(() => null),
        fetchCookingSessions(householdId, { status: 'active' }).catch(() => []),
      ]);
      setHousehold(hhData);
      if (hhData?.pricingLocation) {
        setLocationForm({
          country: hhData.pricingLocation.country || 'India',
          state: hhData.pricingLocation.state || '',
          city: hhData.pricingLocation.city || '',
          pincode: hhData.pricingLocation.pincode || '',
          currency: hhData.pricingLocation.currency || 'INR',
        });
      }
      setBudgetData(budgetsInfo);
      if (balancesInfo?.balances) {
        setBalancesData(balancesInfo.balances);
      }
      setActiveCookingSessions(cookingInfo || []);
      setError('');
    } catch (err) {
      setError(err.message || 'Unable to load household details.');
    } finally {
      setLoading(false);
    }
  }, [householdId]);

  useEffect(() => {
    loadDetails();
  }, [loadDetails]);

  const handleCopyInviteCode = async () => {
    if (!household?.inviteCode) {
      return;
    }
    try {
      await navigator.clipboard.writeText(household.inviteCode);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard API may be unavailable in non-HTTPS contexts.
    }
  };

  const handleSaveBudget = async (event) => {
    event.preventDefault();
    setBudgetError('');
    setSavingBudget(true);
    try {
      const result = await upsertHouseholdBudget(householdId, {
        periodType: budgetForm.periodType,
        amount: Number(budgetForm.amount),
        currency: budgetForm.currency,
      });
      setBudgetData({
        budgets: result.budgets,
        costSummary: result.costSummary,
      });
      setBudgetForm((prev) => ({ ...prev, amount: '' }));
    } catch (err) {
      setBudgetError(err.message || 'Unable to save household budget.');
    } finally {
      setSavingBudget(false);
    }
  };

  const handleDeleteBudget = async (periodType) => {
    setBudgetError('');
    try {
      const result = await deleteHouseholdBudget(householdId, periodType);
      setBudgetData({
        budgets: result.budgets,
        costSummary: result.costSummary,
      });
    } catch (err) {
      setBudgetError(err.message || 'Unable to remove budget.');
    }
  };

  const handleApplyCityPreset = (presetLabel) => {
    const preset = INDIAN_CITY_PRESETS.find((p) => p.label === presetLabel);
    if (!preset) return;
    setLocationForm((prev) => ({
      ...prev,
      country: 'India',
      state: preset.state,
      city: preset.city,
      pincode: preset.pincode,
    }));
  };

  const handleSaveLocation = async (event) => {
    event.preventDefault();
    setSavingLocation(true);
    setLocationError('');
    setLocationMsg('');
    try {
      const res = await updateHouseholdLocation(householdId, locationForm);
      setHousehold(res.household);
      const refreshedBudgets = await fetchHouseholdBudgets(householdId);
      setBudgetData(refreshedBudgets);
      setLocationMsg(
        `Updated location to ${
          res.pricingRefresh?.locationLabel || locationForm.city || locationForm.country
        } and refreshed regional estimates.`
      );
    } catch (err) {
      setLocationError(err.message || 'Unable to update pricing location.');
    } finally {
      setSavingLocation(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50">
      <Navbar />

      <main className="mx-auto max-w-4xl px-4 py-8 sm:px-6 space-y-6">
        <div>
          <Link
            to="/households"
            className="text-sm font-medium text-slate-600 hover:text-slate-900"
          >
            &larr; Back to Households
          </Link>
        </div>

        {loading && (
          <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-600 shadow-sm">
            Loading household details...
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

        {!loading && !error && household && (
          <>
            <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
              <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                <div>
                  <h1 className="text-2xl font-bold tracking-tight text-slate-900">
                    {household.name}
                  </h1>
                  {household.description && (
                    <p className="mt-1 text-sm text-slate-600">
                      {household.description}
                    </p>
                  )}
                  <p className="mt-2 text-xs text-slate-500">
                    Created by {household.createdBy?.name || 'Member'}
                  </p>
                  <div className="mt-4 flex flex-wrap gap-2">
                    <Link
                      to={`/households/${household.id}/meal-plan`}
                      className="inline-flex items-center rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800"
                    >
                      Weekly Meal Planner
                    </Link>
                    <Link
                      to={`/households/${household.id}/pantry`}
                      className="inline-flex items-center rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                    >
                      Pantry &amp; Prices
                    </Link>
                    <Link
                      to={`/households/${household.id}/grocery-list`}
                      className="inline-flex items-center rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                    >
                      Grocery List
                    </Link>
                    <Link
                      to={`/households/${household.id}/expenses`}
                      className="inline-flex items-center rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                    >
                      Expenses &amp; Balances
                    </Link>
                  </div>
                </div>

                <div className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-3">
                  <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
                    Invite Code
                  </p>
                  <div className="mt-1 flex items-center gap-3">
                    <span className="font-mono text-lg font-bold tracking-wider text-slate-900">
                      {household.inviteCode}
                    </span>
                    <button
                      type="button"
                      onClick={handleCopyInviteCode}
                      className="rounded border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 cursor-pointer"
                    >
                      {copied ? 'Copied' : 'Copy'}
                    </button>
                  </div>
                </div>
              </div>
            </section>

            {activeCookingSessions.length > 0 && (
              <section className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-5 shadow-sm space-y-3">
                <h2 className="text-sm font-semibold uppercase tracking-wide text-emerald-900">
                  Active Cooking Sessions ({activeCookingSessions.length})
                </h2>
                <ul className="grid gap-3 sm:grid-cols-2">
                  {activeCookingSessions.map((session) => (
                    <li
                      key={session.id}
                      className="flex items-center justify-between gap-3 rounded-lg border border-emerald-200 bg-white px-4 py-3 text-sm"
                    >
                      <div>
                        <p className="font-semibold text-slate-900">
                          {session.recipe?.name || 'Recipe'}
                        </p>
                        <p className="text-xs text-slate-500">
                          Step {session.currentStepIndex + 1} of {session.totalSteps} &middot;{' '}
                          {session.progressPercentage}% complete
                        </p>
                      </div>
                      <Link
                        to={`/households/${household.id}/cook/${session.id}`}
                        className="rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800"
                      >
                        Resume
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm space-y-5">
              <div>
                <h2 className="text-lg font-semibold text-slate-900">
                  Household Budgets
                </h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  Configure weekly and monthly spending limits. Estimated spending is calculated from your missing grocery list and household ingredient prices.
                </p>
              </div>

              {budgetError && (
                <div
                  role="alert"
                  className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700"
                >
                  {budgetError}
                </div>
              )}

              <form onSubmit={handleSaveBudget} className="grid gap-3 sm:grid-cols-12">
                <div className="sm:col-span-3">
                  <label className="block text-xs font-medium text-slate-700">
                    Period
                  </label>
                  <select
                    value={budgetForm.periodType}
                    onChange={(e) =>
                      setBudgetForm((prev) => ({ ...prev, periodType: e.target.value }))
                    }
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm capitalize"
                  >
                    <option value="weekly">Weekly</option>
                    <option value="monthly">Monthly</option>
                  </select>
                </div>

                <div className="sm:col-span-4">
                  <label className="block text-xs font-medium text-slate-700">
                    Budget Amount
                  </label>
                  <input
                    type="number"
                    step="any"
                    min={0}
                    required
                    value={budgetForm.amount}
                    onChange={(e) =>
                      setBudgetForm((prev) => ({ ...prev, amount: e.target.value }))
                    }
                    placeholder="e.g., 2000"
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700">
                    Currency
                  </label>
                  <select
                    value={budgetForm.currency}
                    onChange={(e) =>
                      setBudgetForm((prev) => ({ ...prev, currency: e.target.value }))
                    }
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                  >
                    {SUPPORTED_CURRENCIES.map((cur) => (
                      <option key={cur} value={cur}>
                        {cur}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="sm:col-span-3 flex items-end">
                  <button
                    type="submit"
                    disabled={savingBudget}
                    className="w-full rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-60 cursor-pointer"
                  >
                    {savingBudget ? 'Saving...' : 'Save Budget'}
                  </button>
                </div>
              </form>

              {budgetData.budgets.length === 0 ? (
                <p className="text-sm text-slate-500">
                  No budgets configured yet. Add a weekly or monthly budget above.
                </p>
              ) : (
                <div className="grid gap-4 sm:grid-cols-2">
                  {budgetData.budgets.map((budget) => (
                    <div
                      key={budget.id}
                      className={`rounded-xl border p-4 space-y-3 ${
                        budget.isOverBudget
                          ? 'border-rose-300 bg-rose-50/50'
                          : 'border-slate-200 bg-slate-50'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <h3 className="font-semibold capitalize text-slate-900">
                            {budget.periodType} Budget
                          </h3>
                          {budget.isOverBudget && (
                            <span className="rounded-full bg-rose-600 px-2 py-0.5 text-[11px] font-medium text-white">
                              Over Budget
                            </span>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => handleDeleteBudget(budget.periodType)}
                          className="text-xs text-rose-700 underline cursor-pointer"
                        >
                          Remove
                        </button>
                      </div>

                      <div className="grid grid-cols-2 gap-2 text-xs">
                        <div>
                          <p className="text-slate-500">Limit</p>
                          <p className="font-mono font-semibold text-slate-900">
                            {formatCurrency(budget.amount, budget.currency)}
                          </p>
                        </div>
                        <div>
                          <p className="text-slate-500">Est. Shopping</p>
                          <p className="font-mono font-semibold text-slate-900">
                            {formatCurrency(budget.estimatedSpending, budget.currency)}
                          </p>
                        </div>
                        <div>
                          <p className="text-slate-500">Auto/Regional Est.</p>
                          <p className="font-mono text-sky-800">
                            {formatCurrency(
                              budget.automaticEstimatedSpending ?? 0,
                              budget.currency
                            )}
                          </p>
                        </div>
                        <div>
                          <p className="text-slate-500">Corrected (Overrides)</p>
                          <p className="font-mono text-indigo-800">
                            {formatCurrency(
                              budget.actualOverrideSpending ?? 0,
                              budget.currency
                            )}
                          </p>
                        </div>
                        <div>
                          <p className="text-slate-500">Remaining</p>
                          <p
                            className={`font-mono font-semibold ${
                              budget.isOverBudget ? 'text-rose-700' : 'text-emerald-700'
                            }`}
                          >
                            {formatCurrency(budget.remainingBudget, budget.currency)}
                          </p>
                        </div>
                        <div>
                          <p className="text-slate-500">Utilization</p>
                          <p className="font-mono font-semibold text-slate-900">
                            {budget.utilizationPercentage}%
                          </p>
                        </div>
                      </div>

                      <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200">
                        <div
                          className={`h-full transition-all ${
                            budget.isOverBudget ? 'bg-rose-600' : 'bg-emerald-600'
                          }`}
                          style={{
                            width: `${Math.min(100, Math.max(0, budget.utilizationPercentage))}%`,
                          }}
                        />
                      </div>

                      {budget.isOverBudget && (
                        <p className="text-xs text-rose-700">
                          Exceeds budget by{' '}
                          {formatCurrency(budget.overBudgetAmount, budget.currency)}.{' '}
                          <Link
                            to={`/households/${household.id}/grocery-list`}
                            className="font-medium underline"
                          >
                            Review AI Alternatives
                          </Link>
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm space-y-4">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h2 className="text-lg font-semibold text-slate-900">
                    Household Pricing Location
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-500">
                    Automatic market estimates and live pricing adapt to your selected city/state without requiring GPS.
                  </p>
                </div>
                <select
                  aria-label="City Preset"
                  defaultValue=""
                  onChange={(e) => {
                    if (e.target.value) handleApplyCityPreset(e.target.value);
                  }}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700"
                >
                  <option value="" disabled>
                    Quick Select Indian City...
                  </option>
                  {INDIAN_CITY_PRESETS.map((preset) => (
                    <option key={preset.label} value={preset.label}>
                      {preset.label}
                    </option>
                  ))}
                </select>
              </div>

              {locationError && (
                <div
                  role="alert"
                  className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700"
                >
                  {locationError}
                </div>
              )}
              {locationMsg && (
                <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
                  {locationMsg}
                </div>
              )}

              <form onSubmit={handleSaveLocation} className="grid gap-3 sm:grid-cols-12">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700">
                    Country
                  </label>
                  <input
                    type="text"
                    required
                    value={locationForm.country}
                    onChange={(e) =>
                      setLocationForm((p) => ({ ...p, country: e.target.value }))
                    }
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div className="sm:col-span-3">
                  <label className="block text-xs font-medium text-slate-700">
                    State
                  </label>
                  <input
                    type="text"
                    value={locationForm.state}
                    onChange={(e) =>
                      setLocationForm((p) => ({ ...p, state: e.target.value }))
                    }
                    placeholder="e.g., Karnataka"
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div className="sm:col-span-3">
                  <label className="block text-xs font-medium text-slate-700">
                    City
                  </label>
                  <input
                    type="text"
                    value={locationForm.city}
                    onChange={(e) =>
                      setLocationForm((p) => ({ ...p, city: e.target.value }))
                    }
                    placeholder="e.g., Bengaluru"
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700">
                    PIN Code
                  </label>
                  <input
                    type="text"
                    value={locationForm.pincode}
                    onChange={(e) =>
                      setLocationForm((p) => ({ ...p, pincode: e.target.value }))
                    }
                    placeholder="560001"
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div className="sm:col-span-2 flex items-end">
                  <button
                    type="submit"
                    disabled={savingLocation}
                    className="w-full rounded-lg bg-slate-900 px-3 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-60 cursor-pointer"
                  >
                    {savingLocation ? 'Updating...' : 'Save Location'}
                  </button>
                </div>
              </form>
            </section>

            <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm space-y-4">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h2 className="text-lg font-semibold text-slate-900">
                    Contributions &amp; Expense Balances
                  </h2>
                  <p className="text-xs text-slate-500">
                    Summary of household expense sharing across members.
                  </p>
                </div>
                <Link
                  to={`/households/${household.id}/expenses`}
                  className="text-sm font-medium text-slate-900 underline"
                >
                  Open Expenses &amp; Settlements &rarr;
                </Link>
              </div>

              {balancesData?.byCurrency &&
              (balancesData.currencies || []).some(
                (cur) => balancesData.byCurrency[cur]?.expensesCount > 0
              ) ? (
                <div className="space-y-3">
                  {balancesData.currencies.map((cur) => {
                    const ledger = balancesData.byCurrency[cur];
                    if (!ledger || ledger.expensesCount === 0) return null;
                    return (
                      <div
                        key={cur}
                        className="rounded-lg border border-slate-200 bg-slate-50 p-3.5 space-y-2"
                      >
                        <div className="flex items-center justify-between text-xs text-slate-600">
                          <span>
                            {cur} Total Expenses:{' '}
                            <strong className="font-mono text-slate-900">
                              {formatCurrency(ledger.totalExpensesAmount, cur)}
                            </strong>
                          </span>
                          <span>
                            {ledger.suggestedTransfers.length === 0
                              ? 'All settled'
                              : `${ledger.suggestedTransfers.length} pending settlement(s)`}
                          </span>
                        </div>
                        <div className="flex flex-wrap gap-2">
                          {ledger.members.map((m) => (
                            <span
                              key={m.userId}
                              className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${
                                m.netBalance > 0
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : m.netBalance < 0
                                    ? 'bg-rose-100 text-rose-800'
                                    : 'bg-slate-200 text-slate-700'
                              }`}
                            >
                              {m.name}: {m.netBalance > 0 ? '+' : ''}
                              {formatCurrency(m.netBalance, cur)}
                            </span>
                          ))}
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <p className="text-sm text-slate-500">
                  No shared expenses recorded yet. Log expenses and split costs with household members.
                </p>
              )}
            </section>

            <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
              <div className="flex items-center justify-between">
                <h2 className="text-lg font-semibold text-slate-900">
                  Members ({household.members.length})
                </h2>
              </div>

              <ul className="mt-4 divide-y divide-slate-200">
                {household.members.map((member) => (
                  <li
                    key={member.id}
                    className="flex items-center justify-between py-3 first:pt-0 last:pb-0"
                  >
                    <div>
                      <p className="font-medium text-slate-900">{member.name}</p>
                      <p className="text-xs text-slate-500">{member.email}</p>
                    </div>

                    <span
                      className={`rounded-full px-2.5 py-0.5 text-xs font-medium capitalize ${
                        member.role === 'owner'
                          ? 'bg-slate-900 text-white'
                          : 'bg-slate-100 text-slate-700'
                      }`}
                    >
                      {member.role}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          </>
        )}
      </main>
    </div>
  );
}
