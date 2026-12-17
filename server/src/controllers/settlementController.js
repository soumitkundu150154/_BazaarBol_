import mongoose from 'mongoose';
import Settlement from '../models/Settlement.js';
import AppError from '../utils/AppError.js';
import { extractMemberLookup, extractUserId } from '../utils/expenses.js';
import { roundCurrency } from '../utils/pricing.js';
import {
  formatDateOnly,
  validateCreateSettlementInput,
  validateReverseSettlementInput,
} from '../utils/validators.js';
import { buildHouseholdFinancialLedger } from './expenseController.js';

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

export const sanitizeSettlement = (settlement, membersMap) => ({
  id: String(settlement._id || settlement.id),
  householdId: String(
    settlement.household?._id ? settlement.household._id : settlement.household
  ),
  payer: sanitizeUserRef(settlement.payer, membersMap),
  receiver: sanitizeUserRef(settlement.receiver, membersMap),
  amount: roundCurrency(settlement.amount),
  currency: (settlement.currency || 'INR').toUpperCase(),
  settlementDate: formatDateOnly(
    settlement.settlementDate || settlement.createdAt
  ),
  note: settlement.note || '',
  status: settlement.status || 'completed',
  reversedAt: settlement.reversedAt || null,
  reversedBy: sanitizeUserRef(settlement.reversedBy, membersMap),
  reversalReason: settlement.reversalReason || '',
  createdBy: sanitizeUserRef(settlement.createdBy, membersMap),
  createdAt: settlement.createdAt,
  updatedAt: settlement.updatedAt,
});

export const listSettlements = async (req, res, next) => {
  try {
    const { membersMap } = extractMemberLookup(req.household);
    const ledger = await buildHouseholdFinancialLedger(req.household);

    res.status(200).json({
      status: 'ok',
      data: {
        householdId: String(req.household._id),
        settlements: ledger.settlements.map((s) =>
          sanitizeSettlement(s, membersMap)
        ),
        balances: ledger.balances,
      },
    });
  } catch (error) {
    next(error);
  }
};

export const createSettlement = async (req, res, next) => {
  try {
    const {
      payer,
      receiver,
      amount,
      currency,
      settlementDate,
      note,
      idempotencyKey,
    } = validateCreateSettlementInput(req.body);

    const { membersMap } = extractMemberLookup(req.household);
    const allowedMemberIds = new Set(membersMap.keys());

    if (!allowedMemberIds.has(payer)) {
      throw new AppError(
        'Settlement payer must be a member of this household.',
        400
      );
    }
    if (!allowedMemberIds.has(receiver)) {
      throw new AppError(
        'Settlement receiver must be a member of this household.',
        400
      );
    }

    const roundedAmount = roundCurrency(amount);

    if (idempotencyKey) {
      const existingByKey = await Settlement.findOne({
        household: req.household._id,
        idempotencyKey,
      });
      if (existingByKey) {
        throw new AppError(
          'Duplicate settlement request detected for this household.',
          409
        );
      }
    }

    const recentDuplicate = await Settlement.findOne({
      household: req.household._id,
      payer,
      receiver,
      amount: roundedAmount,
      currency,
      settlementDate,
      status: 'completed',
      createdAt: { $gte: new Date(Date.now() - 60_000) },
    });

    if (recentDuplicate) {
      throw new AppError(
        'A matching settlement was just recorded. Refresh balances before retrying.',
        409
      );
    }

    const created = await Settlement.create({
      household: req.household._id,
      payer,
      receiver,
      amount: roundedAmount,
      currency,
      settlementDate,
      note,
      status: 'completed',
      ...(idempotencyKey ? { idempotencyKey } : {}),
      createdBy: req.user._id,
    });

    const populated = await Settlement.findById(created._id)
      .populate('payer', 'name email')
      .populate('receiver', 'name email')
      .populate('createdBy', 'name email');

    const ledger = await buildHouseholdFinancialLedger(req.household);

    res.status(201).json({
      status: 'ok',
      data: {
        householdId: String(req.household._id),
        settlement: sanitizeSettlement(populated || created, membersMap),
        settlements: ledger.settlements.map((s) =>
          sanitizeSettlement(s, membersMap)
        ),
        balances: ledger.balances,
      },
    });
  } catch (error) {
    next(error);
  }
};

export const reverseSettlement = async (req, res, next) => {
  try {
    const { settlementId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(settlementId)) {
      throw new AppError('Invalid settlement ID.', 400);
    }

    const { reversalReason } = validateReverseSettlementInput(req.body);
    const { membersMap } = extractMemberLookup(req.household);

    const existing = await Settlement.findOne({
      _id: settlementId,
      household: req.household._id,
    });
    if (!existing) {
      throw new AppError('Settlement not found in this household.', 404);
    }

    if (existing.status === 'reversed') {
      throw new AppError('This settlement has already been reversed.', 409);
    }

    existing.status = 'reversed';
    existing.reversedAt = new Date();
    existing.reversedBy = req.user._id;
    existing.reversalReason = reversalReason;
    await existing.save();

    const populated = await Settlement.findById(existing._id)
      .populate('payer', 'name email')
      .populate('receiver', 'name email')
      .populate('reversedBy', 'name email')
      .populate('createdBy', 'name email');

    const ledger = await buildHouseholdFinancialLedger(req.household);

    res.status(200).json({
      status: 'ok',
      data: {
        householdId: String(req.household._id),
        settlement: sanitizeSettlement(populated || existing, membersMap),
        settlements: ledger.settlements.map((s) =>
          sanitizeSettlement(s, membersMap)
        ),
        balances: ledger.balances,
      },
    });
  } catch (error) {
    next(error);
  }
};
