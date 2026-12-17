import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import Navbar from '../components/Navbar';
import { useAuth } from '../context/AuthContext';
import {
  createHouseholdExpense,
  createHouseholdSettlement,
  deleteHouseholdExpense,
  fetchGroceryList,
  fetchHouseholdDetails,
  fetchHouseholdExpenses,
  fetchHouseholdSettlements,
  reverseHouseholdSettlement,
  updateHouseholdExpense,
} from '../services/api';
import { formatCurrency, SUPPORTED_CURRENCIES } from '../utils/mealUtils';

const todayDateString = () => new Date().toISOString().slice(0, 10);

const computeEqualPreviewShares = (totalAmount, participantIds) => {
  const count = participantIds.length;
  const totalCents = Math.round(Number(totalAmount || 0) * 100);
  if (count === 0 || !Number.isFinite(totalCents) || totalCents <= 0) {
    return {};
  }
  const baseCents = Math.floor(totalCents / count);
  const remainder = totalCents % count;
  const map = {};
  participantIds.forEach((id, idx) => {
    map[id] = (baseCents + (idx < remainder ? 1 : 0)) / 100;
  });
  return map;
};

export default function ExpensesPage() {
  const { householdId } = useParams();
  const location = useLocation();
  const { user } = useAuth();

  const [household, setHousehold] = useState(null);
  const [expenses, setExpenses] = useState([]);
  const [settlements, setSettlements] = useState([]);
  const [balances, setBalances] = useState({
    currencies: ['INR'],
    hasMultipleCurrencies: false,
    currencyNotice: '',
    byCurrency: {},
  });
  const [groceryItems, setGroceryItems] = useState([]);
  const [activeCurrency, setActiveCurrency] = useState('INR');

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Expense form state
  const [editingExpenseId, setEditingExpenseId] = useState(null);
  const [description, setDescription] = useState('');
  const [totalAmount, setTotalAmount] = useState('');
  const [currency, setCurrency] = useState('INR');
  const [expenseDate, setExpenseDate] = useState(todayDateString());
  const [paidBy, setPaidBy] = useState('');
  const [splitMethod, setSplitMethod] = useState('equal');
  const [selectedParticipants, setSelectedParticipants] = useState([]);
  const [customShares, setCustomShares] = useState({});
  const [linkedGroceryIds, setLinkedGroceryIds] = useState([]);
  const [savingExpense, setSavingExpense] = useState(false);
  const [expenseError, setExpenseError] = useState('');
  const [expenseSuccess, setExpenseSuccess] = useState('');

  // Settlement form state
  const [stlPayer, setStlPayer] = useState('');
  const [stlReceiver, setStlReceiver] = useState('');
  const [stlAmount, setStlAmount] = useState('');
  const [stlCurrency, setStlCurrency] = useState('INR');
  const [stlDate, setStlDate] = useState(todayDateString());
  const [stlNote, setStlNote] = useState('');
  const [savingSettlement, setSavingSettlement] = useState(false);
  const [settlementError, setSettlementError] = useState('');
  const [settlementSuccess, setSettlementSuccess] = useState('');
  const [reversingId, setReversingId] = useState(null);
  const [reverseReason, setReverseReason] = useState('');

  const syncLedger = useCallback((nextBalances, nextExpenses = null, nextSettlements = null) => {
    if (nextBalances) {
      setBalances(nextBalances);
      setActiveCurrency((prev) =>
        nextBalances.currencies?.includes(prev)
          ? prev
          : nextBalances.currencies?.[0] || 'INR'
      );
    }
    if (nextExpenses !== null) setExpenses(nextExpenses);
    if (nextSettlements !== null) setSettlements(nextSettlements);
  }, []);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [hh, expData, stlData, groData] = await Promise.all([
        fetchHouseholdDetails(householdId),
        fetchHouseholdExpenses(householdId),
        fetchHouseholdSettlements(householdId),
        fetchGroceryList(householdId).catch(() => ({
          pendingItems: [],
          purchasedItems: [],
        })),
      ]);

      setHousehold(hh);
      setExpenses(expData.expenses || []);
      setSettlements(stlData.settlements || []);
      const bal = expData.balances || stlData.balances;
      if (bal) {
        setBalances(bal);
        setActiveCurrency((prev) =>
          bal.currencies?.includes(prev) ? prev : bal.currencies?.[0] || 'INR'
        );
      }

      const combinedGroceries = [
        ...(groData.pendingItems || []),
        ...(groData.purchasedItems || []),
      ];
      setGroceryItems(combinedGroceries);

      const memberIds = (hh.members || []).map((m) => m.id);
      const currentUserId = user?.id && memberIds.includes(user.id) ? user.id : memberIds[0] || '';
      setPaidBy((prev) => (prev && memberIds.includes(prev) ? prev : currentUserId));
      setSelectedParticipants((prev) =>
        prev.length > 0 ? prev.filter((id) => memberIds.includes(id)) : memberIds
      );
      setStlPayer((prev) => (prev && memberIds.includes(prev) ? prev : currentUserId));
      setStlReceiver((prev) => {
        if (prev && memberIds.includes(prev)) return prev;
        return memberIds.find((id) => id !== currentUserId) || memberIds[0] || '';
      });

      // Handle optional prefill passed from GroceryListPage
      const prefill = location.state?.prefillExpense;
      if (prefill) {
        if (prefill.description) setDescription(prefill.description);
        if (prefill.totalAmount) setTotalAmount(String(prefill.totalAmount));
        if (prefill.currency) setCurrency(prefill.currency);
        if (Array.isArray(prefill.linkedGroceryIds)) {
          setLinkedGroceryIds(prefill.linkedGroceryIds);
        }
      }

      setError('');
    } catch (err) {
      setError(err.message || 'Unable to load household expenses.');
    } finally {
      setLoading(false);
    }
  }, [householdId, location.state, user?.id]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const members = useMemo(() => household?.members || [], [household]);

  const resetExpenseForm = () => {
    const memberIds = members.map((m) => m.id);
    const defaultPayer = user?.id && memberIds.includes(user.id) ? user.id : memberIds[0] || '';
    setEditingExpenseId(null);
    setDescription('');
    setTotalAmount('');
    setCurrency(activeCurrency || 'INR');
    setExpenseDate(todayDateString());
    setPaidBy(defaultPayer);
    setSplitMethod('equal');
    setSelectedParticipants(memberIds);
    setCustomShares({});
    setLinkedGroceryIds([]);
  };

  const toggleParticipant = (memberId) => {
    setSelectedParticipants((prev) => {
      const exists = prev.includes(memberId);
      const next = exists ? prev.filter((id) => id !== memberId) : [...prev, memberId];
      if (!exists && customShares[memberId] === undefined) {
        setCustomShares((shares) => ({ ...shares, [memberId]: '0' }));
      }
      return next;
    });
  };

  const toggleLinkedGrocery = (itemId) => {
    setLinkedGroceryIds((prev) =>
      prev.includes(itemId) ? prev.filter((id) => id !== itemId) : [...prev, itemId]
    );
  };

  const equalPreviewMap = useMemo(
    () => computeEqualPreviewShares(totalAmount, selectedParticipants),
    [totalAmount, selectedParticipants]
  );

  const customAllocatedCents = useMemo(() => {
    return selectedParticipants.reduce((sum, id) => {
      const cents = Math.round(Number(customShares[id] || 0) * 100);
      return sum + (Number.isFinite(cents) ? cents : 0);
    }, 0);
  }, [selectedParticipants, customShares]);

  const totalAmountCents = useMemo(() => {
    const cents = Math.round(Number(totalAmount || 0) * 100);
    return Number.isFinite(cents) ? cents : 0;
  }, [totalAmount]);

  const customDifferenceCents = totalAmountCents - customAllocatedCents;

  const handleEditExpense = (expense) => {
    setEditingExpenseId(expense.id);
    setDescription(expense.description);
    setTotalAmount(String(expense.totalAmount));
    setCurrency(expense.currency || 'INR');
    setExpenseDate(expense.expenseDate || todayDateString());
    setPaidBy(expense.paidBy?.id || members[0]?.id || '');
    setSplitMethod(expense.splitMethod || 'equal');

    const participantIds = (expense.splits || [])
      .map((s) => s.user?.id)
      .filter(Boolean);
    setSelectedParticipants(participantIds);

    const shareMap = {};
    for (const s of expense.splits || []) {
      if (s.user?.id) {
        shareMap[s.user.id] = String(s.shareAmount);
      }
    }
    setCustomShares(shareMap);
    setLinkedGroceryIds(
      (expense.linkedGroceryItems || []).map((g) => g.id).filter(Boolean)
    );
    setExpenseError('');
    setExpenseSuccess('');
  };

  const handleSubmitExpense = async (event) => {
    event.preventDefault();
    setExpenseError('');
    setExpenseSuccess('');

    if (selectedParticipants.length === 0) {
      setExpenseError('Select at least one household member in the split.');
      return;
    }

    if (splitMethod === 'custom' && customDifferenceCents !== 0) {
      setExpenseError(
        `Custom shares must equal ${formatCurrency(
          totalAmountCents / 100,
          currency
        )} (difference: ${formatCurrency(customDifferenceCents / 100, currency)}).`
      );
      return;
    }

    const payload = {
      description: description.trim(),
      totalAmount: Number(totalAmount),
      currency,
      paidBy,
      expenseDate,
      linkedGroceryItems: linkedGroceryIds,
      splitMethod,
      ...(splitMethod === 'equal'
        ? { participantIds: selectedParticipants }
        : {
            splits: selectedParticipants.map((id) => ({
              userId: id,
              shareAmount: Number(customShares[id] || 0),
            })),
          }),
    };

    setSavingExpense(true);
    try {
      if (editingExpenseId) {
        const res = await updateHouseholdExpense(householdId, editingExpenseId, payload);
        setExpenses((prev) =>
          prev.map((item) => (item.id === editingExpenseId ? res.expense : item))
        );
        syncLedger(res.balances);
        setExpenseSuccess(`Updated "${res.expense.description}".`);
      } else {
        const res = await createHouseholdExpense(householdId, payload);
        setExpenses((prev) => [res.expense, ...prev]);
        syncLedger(res.balances);
        setExpenseSuccess(`Added "${res.expense.description}".`);
      }
      resetExpenseForm();
    } catch (err) {
      setExpenseError(err.message || 'Unable to save expense.');
    } finally {
      setSavingExpense(false);
    }
  };

  const handleDeleteExpense = async (expenseId, desc) => {
    setExpenseError('');
    setExpenseSuccess('');
    try {
      const res = await deleteHouseholdExpense(householdId, expenseId);
      setExpenses((prev) => prev.filter((e) => e.id !== expenseId));
      syncLedger(res.balances);
      if (editingExpenseId === expenseId) {
        resetExpenseForm();
      }
      setExpenseSuccess(`Deleted "${desc}".`);
    } catch (err) {
      setExpenseError(err.message || 'Unable to delete expense.');
    }
  };

  const handlePrefillSettlement = (transfer) => {
    setStlPayer(transfer.fromUserId);
    setStlReceiver(transfer.toUserId);
    setStlAmount(String(transfer.amount));
    setStlCurrency(transfer.currency || activeCurrency);
    setStlDate(todayDateString());
    setStlNote(
      `Settling balance (${transfer.fromMember?.name || 'Member'} -> ${
        transfer.toMember?.name || 'Member'
      })`
    );
    setSettlementError('');
    setSettlementSuccess('');
  };

  const handleRecordSettlement = async (event) => {
    event.preventDefault();
    setSettlementError('');
    setSettlementSuccess('');

    if (stlPayer === stlReceiver) {
      setSettlementError('Payer and receiver must be different household members.');
      return;
    }

    setSavingSettlement(true);
    try {
      const idempotencyKey =
        typeof crypto !== 'undefined' && crypto.randomUUID
          ? crypto.randomUUID()
          : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

      const res = await createHouseholdSettlement(householdId, {
        payer: stlPayer,
        receiver: stlReceiver,
        amount: Number(stlAmount),
        currency: stlCurrency,
        settlementDate: stlDate,
        note: stlNote.trim(),
        idempotencyKey,
      });

      syncLedger(res.balances, null, res.settlements);
      setStlAmount('');
      setStlNote('');
      setSettlementSuccess('Settlement recorded and balances recalculated.');
    } catch (err) {
      setSettlementError(err.message || 'Unable to record settlement.');
    } finally {
      setSavingSettlement(false);
    }
  };

  const handleConfirmReverse = async (settlementId) => {
    setSettlementError('');
    setSettlementSuccess('');
    try {
      const res = await reverseHouseholdSettlement(
        householdId,
        settlementId,
        reverseReason.trim()
      );
      syncLedger(res.balances, null, res.settlements);
      setReversingId(null);
      setReverseReason('');
      setSettlementSuccess('Settlement reversed and prior balances restored.');
    } catch (err) {
      setSettlementError(err.message || 'Unable to reverse settlement.');
    }
  };

  const activeLedger =
    balances.byCurrency?.[activeCurrency] ||
    Object.values(balances.byCurrency || {})[0] ||
    null;

  return (
    <div className="min-h-screen bg-slate-50">
      <Navbar />

      <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6 space-y-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <Link
              to={`/households/${householdId}`}
              className="text-sm font-medium text-slate-600 hover:text-slate-900"
            >
              &larr; Back to {household?.name || 'Household'}
            </Link>
            <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-900">
              Household Expenses &amp; Balances
            </h1>
            <p className="mt-1 text-sm text-slate-600">
              Track shared costs, split equally or with custom shares, and record settlements deterministically.
            </p>
          </div>

          <div className="flex flex-wrap gap-2 text-sm">
            <Link
              to={`/households/${householdId}/pantry`}
              className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 font-medium text-slate-700 hover:bg-slate-50"
            >
              Pantry &amp; Prices
            </Link>
            <Link
              to={`/households/${householdId}/grocery-list`}
              className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 font-medium text-slate-700 hover:bg-slate-50"
            >
              Grocery List
            </Link>
          </div>
        </div>

        {loading && (
          <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-600 shadow-sm">
            Loading household expenses and balances...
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
            {/* Individual Contributions & Who Owes Whom */}
            <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm space-y-5">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h2 className="text-lg font-semibold text-slate-900">
                    Contributions &amp; Net Balances
                  </h2>
                  <p className="text-xs text-slate-500">
                    Positive balance (+) means member is owed money; negative balance (-) means member owes money.
                  </p>
                </div>

                {(balances.currencies || []).length > 1 && (
                  <div className="flex flex-wrap gap-1.5">
                    {balances.currencies.map((cur) => (
                      <button
                        key={cur}
                        type="button"
                        onClick={() => setActiveCurrency(cur)}
                        className={`rounded-lg px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                          activeCurrency === cur
                            ? 'bg-slate-900 text-white'
                            : 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        {cur} Ledger
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {balances.hasMultipleCurrencies && balances.currencyNotice && (
                <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                  {balances.currencyNotice}
                </div>
              )}

              {activeLedger && (
                <>
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 text-xs">
                    <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                      <p className="text-slate-500">Total Expenses ({activeLedger.currency})</p>
                      <p className="mt-1 font-mono text-base font-bold text-slate-900">
                        {formatCurrency(activeLedger.totalExpensesAmount, activeLedger.currency)}
                      </p>
                    </div>
                    <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                      <p className="text-slate-500">Expenses Count</p>
                      <p className="mt-1 font-mono text-base font-bold text-slate-900">
                        {activeLedger.expensesCount}
                      </p>
                    </div>
                    <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                      <p className="text-slate-500">Completed Settlements</p>
                      <p className="mt-1 font-mono text-base font-bold text-emerald-700">
                        {formatCurrency(
                          activeLedger.totalCompletedSettlementsAmount,
                          activeLedger.currency
                        )}
                      </p>
                    </div>
                    <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                      <p className="text-slate-500">Pending Transfers</p>
                      <p className="mt-1 font-mono text-base font-bold text-slate-900">
                        {activeLedger.suggestedTransfers.length}
                      </p>
                    </div>
                  </div>

                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm">
                      <thead className="border-b border-slate-200 text-xs uppercase text-slate-500">
                        <tr>
                          <th className="py-2 pr-4">Member</th>
                          <th className="py-2 px-3 text-right">Total Paid</th>
                          <th className="py-2 px-3 text-right">Share Owed</th>
                          <th className="py-2 px-3 text-right">Settled (Net)</th>
                          <th className="py-2 pl-3 text-right">Net Balance</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {activeLedger.members.map((m) => {
                          const settledNet = Number(
                            (m.settlementsPaid - m.settlementsReceived).toFixed(2)
                          );
                          return (
                            <tr key={m.userId}>
                              <td className="py-2.5 pr-4">
                                <p className="font-medium text-slate-900">{m.name}</p>
                                <p className="text-xs text-slate-500">{m.email}</p>
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono text-slate-800">
                                {formatCurrency(m.totalPaid, activeLedger.currency)}
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono text-slate-800">
                                {formatCurrency(m.totalShareOwed, activeLedger.currency)}
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono text-slate-600">
                                {settledNet >= 0 ? '+' : ''}
                                {formatCurrency(settledNet, activeLedger.currency)}
                              </td>
                              <td className="py-2.5 pl-3 text-right">
                                <span
                                  className={`inline-flex items-center rounded-full px-2.5 py-0.5 font-mono text-xs font-semibold ${
                                    m.netBalance > 0
                                      ? 'bg-emerald-100 text-emerald-800'
                                      : m.netBalance < 0
                                        ? 'bg-rose-100 text-rose-800'
                                        : 'bg-slate-100 text-slate-700'
                                  }`}
                                >
                                  {m.netBalance > 0 ? '+' : ''}
                                  {formatCurrency(m.netBalance, activeLedger.currency)}
                                  {m.netBalance > 0
                                    ? ' (Receives)'
                                    : m.netBalance < 0
                                      ? ' (Owes)'
                                      : ' (Settled)'}
                                </span>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  {/* Who Owes Whom Summary */}
                  <div className="border-t border-slate-200 pt-4 space-y-2.5">
                    <h3 className="text-sm font-semibold text-slate-900">
                      Who Owes Whom ({activeLedger.currency})
                    </h3>
                    {activeLedger.suggestedTransfers.length === 0 ? (
                      <p className="text-sm text-emerald-700">
                        All {activeLedger.currency} balances are settled up.
                      </p>
                    ) : (
                      <ul className="grid gap-2.5 sm:grid-cols-2">
                        {activeLedger.suggestedTransfers.map((transfer, idx) => (
                          <li
                            key={`${transfer.fromUserId}-${transfer.toUserId}-${idx}`}
                            className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm"
                          >
                            <div>
                              <span className="font-semibold text-slate-900">
                                {transfer.fromMember.name}
                              </span>{' '}
                              <span className="text-slate-600">owes</span>{' '}
                              <span className="font-semibold text-slate-900">
                                {transfer.toMember.name}
                              </span>{' '}
                              <span className="font-mono font-bold text-rose-700">
                                {formatCurrency(transfer.amount, transfer.currency)}
                              </span>
                            </div>
                            <button
                              type="button"
                              onClick={() => handlePrefillSettlement(transfer)}
                              className="rounded-md bg-slate-900 px-2.5 py-1 text-xs font-medium text-white hover:bg-slate-800 cursor-pointer"
                            >
                              Settle
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </>
              )}
            </section>

            {/* Add / Edit Expense & Record Settlement */}
            <div className="grid gap-6 lg:grid-cols-12">
              <section className="lg:col-span-7 rounded-xl border border-slate-200 bg-white p-6 shadow-sm space-y-4">
                <div className="flex items-center justify-between">
                  <h2 className="text-lg font-semibold text-slate-900">
                    {editingExpenseId ? 'Edit Expense' : 'Add Shared Expense'}
                  </h2>
                  {editingExpenseId && (
                    <button
                      type="button"
                      onClick={resetExpenseForm}
                      className="text-xs font-medium text-slate-600 underline cursor-pointer"
                    >
                      Cancel Edit
                    </button>
                  )}
                </div>

                {expenseError && (
                  <div
                    role="alert"
                    className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700"
                  >
                    {expenseError}
                  </div>
                )}
                {expenseSuccess && (
                  <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
                    {expenseSuccess}
                  </div>
                )}

                <form onSubmit={handleSubmitExpense} className="space-y-4">
                  <div className="grid gap-3 sm:grid-cols-12">
                    <div className="sm:col-span-6">
                      <label className="block text-xs font-medium text-slate-700">
                        Description
                      </label>
                      <input
                        type="text"
                        required
                        maxLength={200}
                        value={description}
                        onChange={(e) => setDescription(e.target.value)}
                        placeholder="e.g., Weekly vegetables & dairy"
                        className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                      />
                    </div>

                    <div className="sm:col-span-4">
                      <label className="block text-xs font-medium text-slate-700">
                        Total Amount
                      </label>
                      <input
                        type="number"
                        step="0.01"
                        min="0.01"
                        required
                        value={totalAmount}
                        onChange={(e) => setTotalAmount(e.target.value)}
                        placeholder="e.g., 450"
                        className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                      />
                    </div>

                    <div className="sm:col-span-2">
                      <label className="block text-xs font-medium text-slate-700">
                        Currency
                      </label>
                      <select
                        value={currency}
                        onChange={(e) => setCurrency(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-sm"
                      >
                        {SUPPORTED_CURRENCIES.map((cur) => (
                          <option key={cur} value={cur}>
                            {cur}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <label className="block text-xs font-medium text-slate-700">
                        Paid By
                      </label>
                      <select
                        value={paidBy}
                        onChange={(e) => setPaidBy(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                      >
                        {members.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.name} ({m.email})
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-700">
                        Expense Date
                      </label>
                      <input
                        type="date"
                        required
                        value={expenseDate}
                        onChange={(e) => setExpenseDate(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                      />
                    </div>
                  </div>

                  {/* Split Method & Participants */}
                  <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-semibold uppercase tracking-wide text-slate-700">
                        Split Method
                      </span>
                      <div className="inline-flex rounded-lg border border-slate-300 bg-white p-0.5 text-xs">
                        <button
                          type="button"
                          onClick={() => setSplitMethod('equal')}
                          className={`rounded-md px-3 py-1 font-medium cursor-pointer ${
                            splitMethod === 'equal'
                              ? 'bg-slate-900 text-white'
                              : 'text-slate-700 hover:bg-slate-50'
                          }`}
                        >
                          Equal Split
                        </button>
                        <button
                          type="button"
                          onClick={() => setSplitMethod('custom')}
                          className={`rounded-md px-3 py-1 font-medium cursor-pointer ${
                            splitMethod === 'custom'
                              ? 'bg-slate-900 text-white'
                              : 'text-slate-700 hover:bg-slate-50'
                          }`}
                        >
                          Custom Split
                        </button>
                      </div>
                    </div>

                    <ul className="space-y-2">
                      {members.map((member) => {
                        const checked = selectedParticipants.includes(member.id);
                        return (
                          <li
                            key={member.id}
                            className="flex items-center justify-between gap-3 rounded-md border border-slate-200 bg-white px-3 py-2 text-sm"
                          >
                            <label className="flex items-center gap-2 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => toggleParticipant(member.id)}
                                className="h-4 w-4 rounded border-slate-300"
                              />
                              <span className="font-medium text-slate-800">{member.name}</span>
                            </label>

                            {splitMethod === 'equal' ? (
                              <span className="font-mono text-xs text-slate-600">
                                {checked && equalPreviewMap[member.id] !== undefined
                                  ? formatCurrency(equalPreviewMap[member.id], currency)
                                  : '—'}
                              </span>
                            ) : (
                              <input
                                type="number"
                                step="0.01"
                                min="0"
                                disabled={!checked}
                                value={checked ? customShares[member.id] ?? '' : ''}
                                onChange={(e) =>
                                  setCustomShares((prev) => ({
                                    ...prev,
                                    [member.id]: e.target.value,
                                  }))
                                }
                                placeholder="0.00"
                                className="w-28 rounded border border-slate-300 px-2 py-1 text-right font-mono text-xs disabled:bg-slate-100"
                              />
                            )}
                          </li>
                        );
                      })}
                    </ul>

                    {splitMethod === 'custom' && totalAmountCents > 0 && (
                      <p
                        className={`text-xs font-medium ${
                          customDifferenceCents === 0 ? 'text-emerald-700' : 'text-rose-700'
                        }`}
                      >
                        Allocated: {formatCurrency(customAllocatedCents / 100, currency)} /{' '}
                        {formatCurrency(totalAmountCents / 100, currency)}
                        {customDifferenceCents !== 0 &&
                          ` (${
                            customDifferenceCents > 0 ? 'remaining' : 'excess'
                          }: ${formatCurrency(Math.abs(customDifferenceCents) / 100, currency)})`}
                      </p>
                    )}
                  </div>

                  {/* Optional Linked Grocery Items */}
                  {groceryItems.length > 0 && (
                    <div className="space-y-1.5">
                      <p className="text-xs font-medium text-slate-700">
                        Link Grocery Items (optional)
                      </p>
                      <div className="flex max-h-28 flex-wrap gap-1.5 overflow-y-auto rounded-lg border border-slate-200 bg-slate-50 p-2.5">
                        {groceryItems.map((item) => {
                          const selected = linkedGroceryIds.includes(item.id);
                          return (
                            <button
                              key={item.id}
                              type="button"
                              onClick={() => toggleLinkedGrocery(item.id)}
                              className={`rounded-full px-2.5 py-1 text-xs font-medium cursor-pointer ${
                                selected
                                  ? 'bg-slate-900 text-white'
                                  : 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
                              }`}
                            >
                              {item.name}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={savingExpense}
                    className="w-full rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-60 cursor-pointer"
                  >
                    {savingExpense
                      ? 'Saving...'
                      : editingExpenseId
                        ? 'Save Expense Changes'
                        : 'Add Expense'}
                  </button>
                </form>
              </section>

              {/* Record Settlement Form */}
              <section className="lg:col-span-5 rounded-xl border border-slate-200 bg-white p-6 shadow-sm space-y-4">
                <div>
                  <h2 className="text-lg font-semibold text-slate-900">Record Settlement</h2>
                  <p className="text-xs text-slate-500">
                    Log a repayment between household members to update net balances.
                  </p>
                </div>

                {settlementError && (
                  <div
                    role="alert"
                    className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700"
                  >
                    {settlementError}
                  </div>
                )}
                {settlementSuccess && (
                  <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
                    {settlementSuccess}
                  </div>
                )}

                <form onSubmit={handleRecordSettlement} className="space-y-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700">
                      Payer (Who Paid)
                    </label>
                    <select
                      value={stlPayer}
                      onChange={(e) => setStlPayer(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                    >
                      {members.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700">
                      Receiver (Who Received)
                    </label>
                    <select
                      value={stlReceiver}
                      onChange={(e) => setStlReceiver(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                    >
                      {members.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="grid grid-cols-3 gap-2">
                    <div className="col-span-2">
                      <label className="block text-xs font-medium text-slate-700">
                        Amount
                      </label>
                      <input
                        type="number"
                        step="0.01"
                        min="0.01"
                        required
                        value={stlAmount}
                        onChange={(e) => setStlAmount(e.target.value)}
                        placeholder="e.g., 150"
                        className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700">
                        Currency
                      </label>
                      <select
                        value={stlCurrency}
                        onChange={(e) => setStlCurrency(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-sm"
                      >
                        {SUPPORTED_CURRENCIES.map((cur) => (
                          <option key={cur} value={cur}>
                            {cur}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700">
                      Settlement Date
                    </label>
                    <input
                      type="date"
                      required
                      value={stlDate}
                      onChange={(e) => setStlDate(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700">
                      Note (optional)
                    </label>
                    <input
                      type="text"
                      maxLength={300}
                      value={stlNote}
                      onChange={(e) => setStlNote(e.target.value)}
                      placeholder="e.g., UPI transfer"
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={savingSettlement || members.length < 2}
                    className="w-full rounded-lg bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800 disabled:opacity-60 cursor-pointer"
                  >
                    {savingSettlement ? 'Recording...' : 'Record Settlement'}
                  </button>
                </form>
              </section>
            </div>

            {/* Expense History */}
            <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm space-y-4">
              <h2 className="text-lg font-semibold text-slate-900">
                Expense History ({expenses.length})
              </h2>

              {expenses.length === 0 ? (
                <p className="text-sm text-slate-500">
                  No expenses logged in this household yet. Add your first shared expense above.
                </p>
              ) : (
                <ul className="divide-y divide-slate-200">
                  {expenses.map((expense) => (
                    <li
                      key={expense.id}
                      className="flex flex-col gap-3 py-4 first:pt-0 last:pb-0 sm:flex-row sm:items-start sm:justify-between"
                    >
                      <div className="space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="font-semibold text-slate-900">
                            {expense.description}
                          </h3>
                          <span className="rounded-full bg-slate-100 px-2.5 py-0.5 font-mono text-xs font-semibold text-slate-900">
                            {formatCurrency(expense.totalAmount, expense.currency)}
                          </span>
                          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium capitalize text-slate-700">
                            {expense.splitMethod} split
                          </span>
                        </div>

                        <p className="text-xs text-slate-600">
                          Paid by <strong>{expense.paidBy?.name || 'Member'}</strong> on{' '}
                          {expense.expenseDate}
                        </p>

                        <div className="flex flex-wrap gap-1.5 text-xs">
                          {(expense.splits || []).map((split) => (
                            <span
                              key={split.user?.id}
                              className="rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-slate-700"
                            >
                              {split.user?.name || 'Member'}:{' '}
                              <span className="font-mono font-medium">
                                {formatCurrency(split.shareAmount, expense.currency)}
                              </span>
                            </span>
                          ))}
                        </div>

                        {(expense.linkedGroceryItems || []).length > 0 && (
                          <p className="text-xs text-slate-500">
                            Linked groceries:{' '}
                            {expense.linkedGroceryItems.map((g) => g.name).join(', ')}
                          </p>
                        )}
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleEditExpense(expense)}
                          className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            handleDeleteExpense(expense.id, expense.description)
                          }
                          className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-100 cursor-pointer"
                        >
                          Delete
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            {/* Settlement History */}
            <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm space-y-4">
              <h2 className="text-lg font-semibold text-slate-900">
                Settlement History ({settlements.length})
              </h2>

              {settlements.length === 0 ? (
                <p className="text-sm text-slate-500">No settlements recorded yet.</p>
              ) : (
                <ul className="divide-y divide-slate-200">
                  {settlements.map((stl) => (
                    <li
                      key={stl.id}
                      className="flex flex-col gap-3 py-3.5 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2 text-sm">
                          <span className="font-semibold text-slate-900">
                            {stl.payer?.name || 'Member'}
                          </span>
                          <span className="text-slate-600">paid</span>
                          <span className="font-semibold text-slate-900">
                            {stl.receiver?.name || 'Member'}
                          </span>
                          <span className="font-mono font-bold text-slate-900">
                            {formatCurrency(stl.amount, stl.currency)}
                          </span>
                          <span
                            className={`rounded-full px-2 py-0.5 text-[11px] font-medium capitalize ${
                              stl.status === 'reversed'
                                ? 'bg-amber-100 text-amber-800'
                                : 'bg-emerald-100 text-emerald-800'
                            }`}
                          >
                            {stl.status}
                          </span>
                        </div>
                        <p className="text-xs text-slate-500">
                          Date: {stl.settlementDate}
                          {stl.note ? ` · ${stl.note}` : ''}
                          {stl.status === 'reversed' && stl.reversalReason
                            ? ` · Reversed: ${stl.reversalReason}`
                            : ''}
                        </p>
                      </div>

                      {stl.status === 'completed' && (
                        <div>
                          {reversingId === stl.id ? (
                            <div className="flex items-center gap-2">
                              <input
                                type="text"
                                placeholder="Reason (optional)"
                                value={reverseReason}
                                onChange={(e) => setReverseReason(e.target.value)}
                                className="rounded border border-slate-300 px-2 py-1 text-xs"
                              />
                              <button
                                type="button"
                                onClick={() => handleConfirmReverse(stl.id)}
                                className="rounded bg-amber-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-amber-700 cursor-pointer"
                              >
                                Confirm Reverse
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setReversingId(null);
                                  setReverseReason('');
                                }}
                                className="text-xs text-slate-600 underline cursor-pointer"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => {
                                setReversingId(stl.id);
                                setReverseReason('');
                              }}
                              className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-medium text-amber-800 hover:bg-amber-100 cursor-pointer"
                            >
                              Reverse Settlement
                            </button>
                          )}
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </>
        )}
      </main>
    </div>
  );
}
