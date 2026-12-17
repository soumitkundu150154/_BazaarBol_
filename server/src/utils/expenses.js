import AppError from './AppError.js';
import { roundCurrency } from './pricing.js';

export const toMinorUnits = (amount) => Math.round(Number(amount || 0) * 100);

export const fromMinorUnits = (cents) => {
  const val = Math.round(Number(cents || 0)) / 100;
  return Object.is(val, -0) ? 0 : val;
};

export const extractUserId = (ref) => {
  if (!ref) return '';
  if (typeof ref === 'object' && ref._id) return String(ref._id);
  if (typeof ref === 'object' && ref.id) return String(ref.id);
  return String(ref);
};

export const extractMemberLookup = (household) => {
  const membersMap = new Map();
  const orderedMembers = [];

  for (const entry of household?.members || []) {
    const userObj = entry.user && typeof entry.user === 'object' && entry.user._id
      ? entry.user
      : null;
    const id = extractUserId(entry.user);
    if (!id || membersMap.has(id)) continue;

    const memberInfo = {
      userId: id,
      name: userObj?.name || 'Member',
      email: userObj?.email || '',
      role: entry.role || 'member',
    };
    membersMap.set(id, memberInfo);
    orderedMembers.push(memberInfo);
  }

  return { membersMap, orderedMembers };
};

export const computeEqualSplits = ({ totalAmount, participantIds = [] }) => {
  const uniqueIds = [];
  const seen = new Set();
  for (const rawId of participantIds) {
    const id = extractUserId(rawId);
    if (id && !seen.has(id)) {
      seen.add(id);
      uniqueIds.push(id);
    }
  }

  if (uniqueIds.length === 0) {
    throw new AppError('At least one household member must be included in the split.', 400);
  }

  const totalCents = toMinorUnits(totalAmount);
  if (totalCents <= 0) {
    throw new AppError('Total expense amount must be greater than zero.', 400);
  }

  const count = uniqueIds.length;
  const baseCents = Math.floor(totalCents / count);
  const remainderCents = totalCents % count;

  return uniqueIds.map((userId, index) => ({
    user: userId,
    shareAmount: fromMinorUnits(baseCents + (index < remainderCents ? 1 : 0)),
  }));
};

export const resolveExpenseSplits = ({
  totalAmount,
  splitMethod,
  participantIds = [],
  customSplits = [],
  allowedMemberIds = new Set(),
}) => {
  const totalCents = toMinorUnits(totalAmount);
  if (totalCents <= 0) {
    throw new AppError('Total expense amount must be greater than zero.', 400);
  }

  if (splitMethod === 'equal') {
    const normalizedIds = [];
    const seen = new Set();
    for (const rawId of participantIds) {
      const id = extractUserId(rawId);
      if (!id) continue;
      if (!allowedMemberIds.has(id)) {
        throw new AppError(
          'All split participants must belong to this household.',
          400
        );
      }
      if (!seen.has(id)) {
        seen.add(id);
        normalizedIds.push(id);
      }
    }

    if (normalizedIds.length === 0) {
      throw new AppError('Select at least one household member for the split.', 400);
    }

    return computeEqualSplits({
      totalAmount: fromMinorUnits(totalCents),
      participantIds: normalizedIds,
    });
  }

  // Custom split
  if (!Array.isArray(customSplits) || customSplits.length === 0) {
    throw new AppError('Custom split requires individual share amounts for participants.', 400);
  }

  const seen = new Set();
  const resolved = [];
  let sumCents = 0;

  for (const item of customSplits) {
    const id = extractUserId(item.userId || item.user);
    if (!id || !allowedMemberIds.has(id)) {
      throw new AppError(
        'All custom split participants must belong to this household.',
        400
      );
    }
    if (seen.has(id)) {
      throw new AppError('Duplicate participant in custom split.', 400);
    }
    seen.add(id);

    const shareCents = toMinorUnits(item.shareAmount);
    if (!Number.isFinite(shareCents) || shareCents < 0) {
      throw new AppError('Custom split share amount cannot be negative.', 400);
    }

    sumCents += shareCents;
    resolved.push({
      user: id,
      shareAmount: fromMinorUnits(shareCents),
    });
  }

  if (sumCents !== totalCents) {
    throw new AppError(
      `Custom split shares (${fromMinorUnits(sumCents).toFixed(2)}) must add up exactly to the expense total (${fromMinorUnits(totalCents).toFixed(2)}).`,
      400
    );
  }

  return resolved;
};

export const computeSuggestedTransfers = ({ memberLedgers = [], currency = 'INR' }) => {
  const debtors = memberLedgers
    .filter((m) => m.netBalanceCents < 0)
    .map((m) => ({
      userId: m.userId,
      name: m.name,
      email: m.email,
      remainingCents: Math.abs(m.netBalanceCents),
    }))
    .sort((a, b) => b.remainingCents - a.remainingCents || a.userId.localeCompare(b.userId));

  const creditors = memberLedgers
    .filter((m) => m.netBalanceCents > 0)
    .map((m) => ({
      userId: m.userId,
      name: m.name,
      email: m.email,
      remainingCents: m.netBalanceCents,
    }))
    .sort((a, b) => b.remainingCents - a.remainingCents || a.userId.localeCompare(b.userId));

  const transfers = [];
  let i = 0;
  let j = 0;

  while (i < debtors.length && j < creditors.length) {
    const debtor = debtors[i];
    const creditor = creditors[j];
    const transferCents = Math.min(debtor.remainingCents, creditor.remainingCents);

    if (transferCents > 0) {
      transfers.push({
        fromUserId: debtor.userId,
        fromMember: {
          id: debtor.userId,
          name: debtor.name,
          email: debtor.email,
        },
        toUserId: creditor.userId,
        toMember: {
          id: creditor.userId,
          name: creditor.name,
          email: creditor.email,
        },
        amount: fromMinorUnits(transferCents),
        currency,
      });
    }

    debtor.remainingCents -= transferCents;
    creditor.remainingCents -= transferCents;

    if (debtor.remainingCents === 0) i += 1;
    if (creditor.remainingCents === 0) j += 1;
  }

  return transfers;
};

export const calculateHouseholdBalances = ({
  household,
  expenses = [],
  settlements = [],
  defaultCurrency = 'INR',
}) => {
  const { membersMap, orderedMembers } = extractMemberLookup(household);
  const completedSettlements = (settlements || []).filter((s) => s.status === 'completed');

  const currencySet = new Set();
  for (const exp of expenses) {
    currencySet.add((exp.currency || defaultCurrency).toUpperCase());
  }
  for (const stl of completedSettlements) {
    currencySet.add((stl.currency || defaultCurrency).toUpperCase());
  }

  if (currencySet.size === 0) {
    currencySet.add(defaultCurrency);
  }

  const currencies = [...currencySet];
  const byCurrency = {};

  for (const currency of currencies) {
    const accMap = new Map();
    const ensureAccount = (userRef) => {
      const id = extractUserId(userRef);
      if (!id) return null;
      if (!accMap.has(id)) {
        const known = membersMap.get(id);
        const populatedObj =
          userRef && typeof userRef === 'object' && userRef._id ? userRef : null;
        accMap.set(id, {
          userId: id,
          name: known?.name || populatedObj?.name || 'Former Member',
          email: known?.email || populatedObj?.email || '',
          isCurrentMember: Boolean(known),
          totalPaidCents: 0,
          totalShareOwedCents: 0,
          settlementsPaidCents: 0,
          settlementsReceivedCents: 0,
        });
      }
      return accMap.get(id);
    };

    for (const member of orderedMembers) {
      ensureAccount(member.userId);
    }

    let totalExpensesCents = 0;
    let totalCompletedSettlementsCents = 0;
    let expensesCount = 0;
    let completedSettlementsCount = 0;

    for (const exp of expenses) {
      const expCurrency = (exp.currency || defaultCurrency).toUpperCase();
      if (expCurrency !== currency) continue;

      expensesCount += 1;
      const totalCents = toMinorUnits(exp.totalAmount);
      totalExpensesCents += totalCents;

      const payerAcc = ensureAccount(exp.paidBy);
      if (payerAcc) {
        payerAcc.totalPaidCents += totalCents;
      }

      for (const split of exp.splits || []) {
        const shareCents = toMinorUnits(split.shareAmount);
        const splitAcc = ensureAccount(split.user);
        if (splitAcc) {
          splitAcc.totalShareOwedCents += shareCents;
        }
      }
    }

    for (const stl of completedSettlements) {
      const stlCurrency = (stl.currency || defaultCurrency).toUpperCase();
      if (stlCurrency !== currency) continue;

      completedSettlementsCount += 1;
      const stlCents = toMinorUnits(stl.amount);
      totalCompletedSettlementsCents += stlCents;

      const payerAcc = ensureAccount(stl.payer);
      if (payerAcc) {
        payerAcc.settlementsPaidCents += stlCents;
      }
      const receiverAcc = ensureAccount(stl.receiver);
      if (receiverAcc) {
        receiverAcc.settlementsReceivedCents += stlCents;
      }
    }

    const memberLedgers = [...accMap.values()].map((acc) => {
      // Positive net balance => member should receive money.
      // Negative net balance => member owes money.
      const netBalanceCents =
        acc.totalPaidCents -
        acc.totalShareOwedCents +
        acc.settlementsPaidCents -
        acc.settlementsReceivedCents;

      return {
        userId: acc.userId,
        name: acc.name,
        email: acc.email,
        isCurrentMember: acc.isCurrentMember,
        currency,
        totalPaid: fromMinorUnits(acc.totalPaidCents),
        totalShareOwed: fromMinorUnits(acc.totalShareOwedCents),
        settlementsPaid: fromMinorUnits(acc.settlementsPaidCents),
        settlementsReceived: fromMinorUnits(acc.settlementsReceivedCents),
        netBalance: fromMinorUnits(netBalanceCents),
        netBalanceCents,
      };
    });

    const suggestedTransfers = computeSuggestedTransfers({
      memberLedgers,
      currency,
    });

    byCurrency[currency] = {
      currency,
      expensesCount,
      completedSettlementsCount,
      totalExpensesAmount: roundCurrency(fromMinorUnits(totalExpensesCents)),
      totalCompletedSettlementsAmount: roundCurrency(
        fromMinorUnits(totalCompletedSettlementsCents)
      ),
      members: memberLedgers.map(({ netBalanceCents: _omit, ...rest }) => rest),
      suggestedTransfers,
    };
  }

  return {
    currencies,
    hasMultipleCurrencies: currencies.length > 1,
    currencyNotice:
      currencies.length > 1
        ? 'Balances are tracked separately per currency without exchange-rate conversion.'
        : '',
    byCurrency,
  };
};
