import mongoose from 'mongoose';
import Expense from '../models/Expense.js';
import GroceryItem from '../models/GroceryItem.js';
import Settlement from '../models/Settlement.js';
import AppError from '../utils/AppError.js';
import {
  calculateHouseholdBalances,
  extractMemberLookup,
  extractUserId,
  resolveExpenseSplits,
} from '../utils/expenses.js';
import { roundCurrency } from '../utils/pricing.js';
import {
  formatDateOnly,
  validateCreateExpenseInput,
  validateUpdateExpenseInput,
} from '../utils/validators.js';

const sanitizeUserRef = (user, membersMap) => {
  if (!user) return null;
  const id = extractUserId(user);
  if (typeof user === 'object' && user._id && user.name) {
    return {
      id,
      name: user.name,
      email: user.email || '',
    };
  }
  const member = membersMap?.get(id);
  if (member) {
    return {
      id,
      name: member.name,
      email: member.email,
    };
  }
  return { id, name: 'Member', email: '' };
};

const sanitizeGroceryRef = (item) => {
  if (!item) return null;
  if (typeof item === 'object' && item._id) {
    return {
      id: String(item._id),
      name: item.name,
      missingQuantity: item.missingQuantity,
      unit: item.unit || '',
      status: item.status,
    };
  }
  return { id: String(item) };
};

export const sanitizeExpense = (expense, membersMap) => ({
  id: String(expense._id || expense.id),
  householdId: String(
    expense.household?._id ? expense.household._id : expense.household
  ),
  description: expense.description,
  totalAmount: roundCurrency(expense.totalAmount),
  currency: (expense.currency || 'INR').toUpperCase(),
  paidBy: sanitizeUserRef(expense.paidBy, membersMap),
  expenseDate: formatDateOnly(expense.expenseDate || expense.createdAt),
  linkedGroceryItems: (expense.linkedGroceryItems || [])
    .map(sanitizeGroceryRef)
    .filter(Boolean),
  splitMethod: expense.splitMethod,
  splits: (expense.splits || []).map((split) => ({
    user: sanitizeUserRef(split.user, membersMap),
    shareAmount: roundCurrency(split.shareAmount),
  })),
  createdBy: sanitizeUserRef(expense.createdBy, membersMap),
  updatedBy: sanitizeUserRef(expense.updatedBy, membersMap),
  createdAt: expense.createdAt,
  updatedAt: expense.updatedAt,
});

export const buildHouseholdFinancialLedger = async (household) => {
  const [expenses, settlements] = await Promise.all([
    Expense.find({ household: household._id })
      .populate('paidBy', 'name email')
      .populate('splits.user', 'name email')
      .populate('linkedGroceryItems', 'name missingQuantity unit status')
      .populate('createdBy', 'name email')
      .sort({ expenseDate: -1, createdAt: -1 }),
    Settlement.find({ household: household._id })
      .populate('payer', 'name email')
      .populate('receiver', 'name email')
      .populate('reversedBy', 'name email')
      .populate('createdBy', 'name email')
      .sort({ settlementDate: -1, createdAt: -1 }),
  ]);

  const balances = calculateHouseholdBalances({
    household,
    expenses,
    settlements,
  });

  return {
    expenses,
    settlements,
    balances,
  };
};

const verifyLinkedGroceryItemsBelongToHousehold = async (
  groceryItemIds,
  householdId
) => {
  if (!Array.isArray(groceryItemIds) || groceryItemIds.length === 0) {
    return;
  }
  const found = await GroceryItem.find({
    _id: { $in: groceryItemIds },
    household: householdId,
  });
  if (found.length !== groceryItemIds.length) {
    throw new AppError(
      'One or more linked grocery items do not belong to this household.',
      400
    );
  }
};

export const listExpenses = async (req, res, next) => {
  try {
    const { membersMap } = extractMemberLookup(req.household);
    const ledger = await buildHouseholdFinancialLedger(req.household);

    let filteredExpenses = ledger.expenses;
    if (typeof req.query.currency === 'string' && req.query.currency.trim()) {
      const targetCurrency = req.query.currency.trim().toUpperCase();
      filteredExpenses = filteredExpenses.filter(
        (exp) => (exp.currency || 'INR').toUpperCase() === targetCurrency
      );
    }
    if (typeof req.query.paidBy === 'string' && req.query.paidBy.trim()) {
      const targetPaidBy = req.query.paidBy.trim();
      filteredExpenses = filteredExpenses.filter(
        (exp) => extractUserId(exp.paidBy) === targetPaidBy
      );
    }

    res.status(200).json({
      status: 'ok',
      data: {
        householdId: String(req.household._id),
        expenses: filteredExpenses.map((e) => sanitizeExpense(e, membersMap)),
        balances: ledger.balances,
      },
    });
  } catch (error) {
    next(error);
  }
};

export const createExpense = async (req, res, next) => {
  try {
    const {
      description,
      totalAmount,
      currency,
      paidBy,
      expenseDate,
      linkedGroceryItems,
      splitMethod,
      participantIds,
      customSplits,
    } = validateCreateExpenseInput(req.body);

    const { membersMap } = extractMemberLookup(req.household);
    const allowedMemberIds = new Set(membersMap.keys());

    if (!allowedMemberIds.has(paidBy)) {
      throw new AppError(
        'The payer (paidBy) must be a member of this household.',
        400
      );
    }

    await verifyLinkedGroceryItemsBelongToHousehold(
      linkedGroceryItems,
      req.household._id
    );

    const resolvedSplits = resolveExpenseSplits({
      totalAmount,
      splitMethod,
      participantIds,
      customSplits,
      allowedMemberIds,
    });

    const created = await Expense.create({
      household: req.household._id,
      description,
      totalAmount: roundCurrency(totalAmount),
      currency,
      paidBy,
      expenseDate,
      linkedGroceryItems,
      splitMethod,
      splits: resolvedSplits,
      createdBy: req.user._id,
      updatedBy: req.user._id,
    });

    const populated = await Expense.findById(created._id)
      .populate('paidBy', 'name email')
      .populate('splits.user', 'name email')
      .populate('linkedGroceryItems', 'name missingQuantity unit status')
      .populate('createdBy', 'name email');

    const ledger = await buildHouseholdFinancialLedger(req.household);

    res.status(201).json({
      status: 'ok',
      data: {
        householdId: String(req.household._id),
        expense: sanitizeExpense(populated || created, membersMap),
        balances: ledger.balances,
      },
    });
  } catch (error) {
    next(error);
  }
};

export const updateExpense = async (req, res, next) => {
  try {
    const { expenseId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(expenseId)) {
      throw new AppError('Invalid expense ID.', 400);
    }

    const existing = await Expense.findOne({
      _id: expenseId,
      household: req.household._id,
    });
    if (!existing) {
      throw new AppError('Expense not found in this household.', 404);
    }

    const updates = validateUpdateExpenseInput(req.body);
    const { membersMap } = extractMemberLookup(req.household);
    const allowedMemberIds = new Set(membersMap.keys());

    if (updates.paidBy !== undefined) {
      if (!allowedMemberIds.has(updates.paidBy)) {
        throw new AppError(
          'The payer (paidBy) must be a member of this household.',
          400
        );
      }
      existing.paidBy = updates.paidBy;
    }

    if (updates.linkedGroceryItems !== undefined) {
      await verifyLinkedGroceryItemsBelongToHousehold(
        updates.linkedGroceryItems,
        req.household._id
      );
      existing.linkedGroceryItems = updates.linkedGroceryItems;
    }

    if (updates.description !== undefined) {
      existing.description = updates.description;
    }
    if (updates.currency !== undefined) {
      existing.currency = updates.currency;
    }
    if (updates.expenseDate !== undefined) {
      existing.expenseDate = updates.expenseDate;
    }

    const nextTotal =
      updates.totalAmount !== undefined
        ? roundCurrency(updates.totalAmount)
        : roundCurrency(existing.totalAmount);

    if (updates.splitInput) {
      existing.splitMethod = updates.splitInput.splitMethod;
      existing.splits = resolveExpenseSplits({
        totalAmount: nextTotal,
        splitMethod: updates.splitInput.splitMethod,
        participantIds: updates.splitInput.participantIds,
        customSplits: updates.splitInput.customSplits,
        allowedMemberIds,
      });
    } else if (updates.totalAmount !== undefined) {
      if (existing.splitMethod === 'equal') {
        const currentParticipantIds = (existing.splits || []).map((s) =>
          extractUserId(s.user)
        );
        existing.splits = resolveExpenseSplits({
          totalAmount: nextTotal,
          splitMethod: 'equal',
          participantIds: currentParticipantIds,
          allowedMemberIds,
        });
      } else {
        existing.splits = resolveExpenseSplits({
          totalAmount: nextTotal,
          splitMethod: 'custom',
          customSplits: (existing.splits || []).map((s) => ({
            userId: extractUserId(s.user),
            shareAmount: s.shareAmount,
          })),
          allowedMemberIds,
        });
      }
    }

    existing.totalAmount = nextTotal;
    existing.updatedBy = req.user._id;
    await existing.save();

    const populated = await Expense.findById(existing._id)
      .populate('paidBy', 'name email')
      .populate('splits.user', 'name email')
      .populate('linkedGroceryItems', 'name missingQuantity unit status')
      .populate('createdBy', 'name email');

    const ledger = await buildHouseholdFinancialLedger(req.household);

    res.status(200).json({
      status: 'ok',
      data: {
        householdId: String(req.household._id),
        expense: sanitizeExpense(populated || existing, membersMap),
        balances: ledger.balances,
      },
    });
  } catch (error) {
    next(error);
  }
};

export const deleteExpense = async (req, res, next) => {
  try {
    const { expenseId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(expenseId)) {
      throw new AppError('Invalid expense ID.', 400);
    }

    const deleted = await Expense.findOneAndDelete({
      _id: expenseId,
      household: req.household._id,
    });
    if (!deleted) {
      throw new AppError('Expense not found in this household.', 404);
    }

    const ledger = await buildHouseholdFinancialLedger(req.household);

    res.status(200).json({
      status: 'ok',
      message: 'Expense deleted successfully.',
      data: {
        householdId: String(req.household._id),
        balances: ledger.balances,
      },
    });
  } catch (error) {
    next(error);
  }
};

export const getHouseholdBalances = async (req, res, next) => {
  try {
    const ledger = await buildHouseholdFinancialLedger(req.household);

    res.status(200).json({
      status: 'ok',
      data: {
        householdId: String(req.household._id),
        balances: ledger.balances,
      },
    });
  } catch (error) {
    next(error);
  }
};
