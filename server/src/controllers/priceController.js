import mongoose from 'mongoose';
import IngredientPrice from '../models/IngredientPrice.js';
import AppError from '../utils/AppError.js';
import { normalizeIngredientName, normalizeUnit } from '../utils/ingredients.js';
import { roundCurrency } from '../utils/pricing.js';
import {
  validateCreateIngredientPriceInput,
  validateUpdateIngredientPriceInput,
} from '../utils/validators.js';

const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const sanitizeUserRef = (user) => {
  if (!user) return null;
  if (typeof user === 'object' && user._id) {
    return {
      id: String(user._id),
      name: user.name,
      email: user.email,
    };
  }
  return { id: String(user) };
};

export const sanitizeIngredientPrice = (entry) => ({
  id: String(entry._id || entry.id),
  householdId: String(entry.household?._id ? entry.household._id : entry.household),
  name: entry.name,
  normalizedName: entry.normalizedName,
  priceAmount: entry.priceAmount,
  basisQuantity: entry.basisQuantity,
  basisUnit: entry.basisUnit || '',
  normalizedUnit: entry.normalizedUnit || '',
  unitGroup: entry.unitGroup || 'unitless',
  currency: entry.currency || 'INR',
  source: entry.source || 'user-entered',
  createdBy: sanitizeUserRef(entry.createdBy),
  updatedBy: sanitizeUserRef(entry.updatedBy),
  createdAt: entry.createdAt,
  updatedAt: entry.updatedAt,
});

export const listIngredientPrices = async (req, res, next) => {
  try {
    const filter = { household: req.household._id };

    if (typeof req.query.search === 'string' && req.query.search.trim()) {
      const rawSearch = req.query.search.trim();
      const normalizedSearch = normalizeIngredientName(rawSearch);
      const rawPattern = new RegExp(escapeRegex(rawSearch), 'i');
      const normPattern = normalizedSearch
        ? new RegExp(escapeRegex(normalizedSearch), 'i')
        : rawPattern;
      filter.$or = [{ name: rawPattern }, { normalizedName: normPattern }];
    }

    const prices = await IngredientPrice.find(filter)
      .populate('createdBy', 'name email')
      .populate('updatedBy', 'name email')
      .sort({ name: 1 });

    res.status(200).json({
      status: 'ok',
      data: {
        householdId: String(req.household._id),
        prices: prices.map(sanitizeIngredientPrice),
      },
    });
  } catch (error) {
    next(error);
  }
};

export const createIngredientPrice = async (req, res, next) => {
  try {
    const {
      name,
      priceAmount,
      basisQuantity,
      basisUnit,
      currency,
      source,
    } = validateCreateIngredientPriceInput(req.body);

    const normalizedName = normalizeIngredientName(name);
    if (!normalizedName) {
      throw new AppError('Ingredient name must contain valid characters.', 400);
    }

    const unitInfo = normalizeUnit(basisUnit);
    const existing = await IngredientPrice.findOne({
      household: req.household._id,
      normalizedName,
      unitGroup: unitInfo.group,
    });

    if (existing) {
      throw new AppError(
        `A price for "${existing.name}" with a compatible unit (${existing.basisQuantity} ${existing.basisUnit || 'units'}) already exists in this household.`,
        409
      );
    }

    const created = await IngredientPrice.create({
      household: req.household._id,
      name,
      normalizedName,
      priceAmount: roundCurrency(priceAmount),
      basisQuantity,
      basisUnit: unitInfo.canonical || basisUnit,
      normalizedUnit: unitInfo.canonical,
      unitGroup: unitInfo.group,
      currency,
      source,
      createdBy: req.user._id,
      updatedBy: req.user._id,
    });

    const populated = await IngredientPrice.findById(created._id)
      .populate('createdBy', 'name email')
      .populate('updatedBy', 'name email');

    res.status(201).json({
      status: 'ok',
      data: {
        price: sanitizeIngredientPrice(populated || created),
      },
    });
  } catch (error) {
    next(error);
  }
};

export const updateIngredientPrice = async (req, res, next) => {
  try {
    const { priceId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(priceId)) {
      throw new AppError('Invalid ingredient price ID.', 400);
    }

    const existing = await IngredientPrice.findOne({
      _id: priceId,
      household: req.household._id,
    });
    if (!existing) {
      throw new AppError('Ingredient price not found in this household.', 404);
    }

    const updates = validateUpdateIngredientPriceInput(req.body);
    const nextName = updates.name ?? existing.name;
    const nextNormalizedName = normalizeIngredientName(nextName);
    if (!nextNormalizedName) {
      throw new AppError('Ingredient name must contain valid characters.', 400);
    }

    const nextRawUnit =
      updates.basisUnit !== undefined ? updates.basisUnit : existing.basisUnit;
    const nextUnitInfo = normalizeUnit(nextRawUnit);

    const conflict = await IngredientPrice.findOne({
      _id: { $ne: existing._id },
      household: req.household._id,
      normalizedName: nextNormalizedName,
      unitGroup: nextUnitInfo.group,
    });

    if (conflict) {
      throw new AppError(
        `Another price entry for "${conflict.name}" already uses a compatible unit in this household.`,
        409
      );
    }

    if (updates.name !== undefined) {
      existing.name = updates.name;
      existing.normalizedName = nextNormalizedName;
    }
    if (updates.priceAmount !== undefined) {
      existing.priceAmount = roundCurrency(updates.priceAmount);
    }
    if (updates.basisQuantity !== undefined) {
      existing.basisQuantity = updates.basisQuantity;
    }
    if (updates.basisUnit !== undefined) {
      existing.basisUnit = nextUnitInfo.canonical || updates.basisUnit;
      existing.normalizedUnit = nextUnitInfo.canonical;
      existing.unitGroup = nextUnitInfo.group;
    }
    if (updates.currency !== undefined) {
      existing.currency = updates.currency;
    }
    if (updates.source !== undefined) {
      existing.source = updates.source;
    }
    existing.updatedBy = req.user._id;

    await existing.save();

    const populated = await IngredientPrice.findById(existing._id)
      .populate('createdBy', 'name email')
      .populate('updatedBy', 'name email');

    res.status(200).json({
      status: 'ok',
      data: {
        price: sanitizeIngredientPrice(populated || existing),
      },
    });
  } catch (error) {
    next(error);
  }
};

export const deleteIngredientPrice = async (req, res, next) => {
  try {
    const { priceId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(priceId)) {
      throw new AppError('Invalid ingredient price ID.', 400);
    }

    const deleted = await IngredientPrice.findOneAndDelete({
      _id: priceId,
      household: req.household._id,
    });

    if (!deleted) {
      throw new AppError('Ingredient price not found in this household.', 404);
    }

    res.status(200).json({
      status: 'ok',
      message: 'Ingredient price deleted successfully.',
    });
  } catch (error) {
    next(error);
  }
};
