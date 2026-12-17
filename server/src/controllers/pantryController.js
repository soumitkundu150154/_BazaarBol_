import mongoose from 'mongoose';
import PantryItem from '../models/PantryItem.js';
import AppError from '../utils/AppError.js';
import {
  convertQuantity,
  normalizeIngredientName,
  normalizeUnit,
  PANTRY_CATEGORIES,
} from '../utils/ingredients.js';
import { roundQuantity } from '../utils/scaling.js';
import {
  validateCreatePantryItemInput,
  validateUpdatePantryItemInput,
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

export const sanitizePantryItem = (item) => ({
  id: String(item._id || item.id),
  householdId: String(item.household?._id ? item.household._id : item.household),
  name: item.name,
  normalizedName: item.normalizedName,
  quantity: item.quantity,
  unit: item.unit || '',
  normalizedUnit: item.normalizedUnit || '',
  unitGroup: item.unitGroup || 'unitless',
  category: item.category || 'other',
  createdBy: sanitizeUserRef(item.createdBy),
  updatedBy: sanitizeUserRef(item.updatedBy),
  createdAt: item.createdAt,
  updatedAt: item.updatedAt,
});

export const listPantryItems = async (req, res, next) => {
  try {
    const filter = { household: req.household._id };

    if (typeof req.query.category === 'string' && req.query.category.trim()) {
      const category = req.query.category.trim().toLowerCase();
      if (!PANTRY_CATEGORIES.includes(category)) {
        throw new AppError(`Category must be one of: ${PANTRY_CATEGORIES.join(', ')}.`, 400);
      }
      filter.category = category;
    }

    if (typeof req.query.search === 'string' && req.query.search.trim()) {
      const rawSearch = req.query.search.trim();
      const normalizedSearch = normalizeIngredientName(rawSearch);
      const rawPattern = new RegExp(escapeRegex(rawSearch), 'i');
      const normPattern = normalizedSearch
        ? new RegExp(escapeRegex(normalizedSearch), 'i')
        : rawPattern;

      filter.$or = [{ name: rawPattern }, { normalizedName: normPattern }];
    }

    const items = await PantryItem.find(filter)
      .populate('createdBy', 'name email')
      .populate('updatedBy', 'name email')
      .sort({ name: 1 });

    res.status(200).json({
      status: 'ok',
      data: {
        householdId: String(req.household._id),
        items: items.map(sanitizePantryItem),
      },
    });
  } catch (error) {
    next(error);
  }
};

export const createPantryItem = async (req, res, next) => {
  try {
    const { name, quantity, unit, category, merge } = validateCreatePantryItemInput(req.body);
    const normalizedName = normalizeIngredientName(name);
    if (!normalizedName) {
      throw new AppError('Ingredient name must contain valid characters.', 400);
    }

    const unitInfo = normalizeUnit(unit);
    const existing = await PantryItem.findOne({
      household: req.household._id,
      normalizedName,
      unitGroup: unitInfo.group,
    });

    if (existing) {
      if (!merge) {
        throw new AppError(
          `"${existing.name}" already exists in pantry (${existing.quantity} ${existing.unit || 'units'}). Update the existing item or choose merge.`,
          409
        );
      }

      const convertedQty = convertQuantity(quantity, unit, existing.unit);
      const addedQty = convertedQty !== null ? convertedQty : quantity;
      existing.quantity = roundQuantity(existing.quantity + addedQty);
      if (category !== 'other') {
        existing.category = category;
      }
      existing.updatedBy = req.user._id;
      await existing.save();

      const populated = await PantryItem.findById(existing._id)
        .populate('createdBy', 'name email')
        .populate('updatedBy', 'name email');

      return res.status(200).json({
        status: 'ok',
        data: {
          merged: true,
          item: sanitizePantryItem(populated || existing),
        },
      });
    }

    const created = await PantryItem.create({
      household: req.household._id,
      name,
      normalizedName,
      quantity,
      unit: unitInfo.canonical || unit,
      normalizedUnit: unitInfo.canonical,
      unitGroup: unitInfo.group,
      category,
      createdBy: req.user._id,
      updatedBy: req.user._id,
    });

    const populated = await PantryItem.findById(created._id)
      .populate('createdBy', 'name email')
      .populate('updatedBy', 'name email');

    return res.status(201).json({
      status: 'ok',
      data: {
        merged: false,
        item: sanitizePantryItem(populated || created),
      },
    });
  } catch (error) {
    next(error);
  }
};

export const updatePantryItem = async (req, res, next) => {
  try {
    const { itemId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(itemId)) {
      throw new AppError('Invalid pantry item ID.', 400);
    }

    const existing = await PantryItem.findOne({
      _id: itemId,
      household: req.household._id,
    });
    if (!existing) {
      throw new AppError('Pantry item not found in this household.', 404);
    }

    const updates = validateUpdatePantryItemInput(req.body);
    const nextName = updates.name ?? existing.name;
    const nextNormalizedName = normalizeIngredientName(nextName);
    if (!nextNormalizedName) {
      throw new AppError('Ingredient name must contain valid characters.', 400);
    }

    const nextRawUnit = updates.unit !== undefined ? updates.unit : existing.unit;
    const nextUnitInfo = normalizeUnit(nextRawUnit);

    const conflict = await PantryItem.findOne({
      _id: { $ne: existing._id },
      household: req.household._id,
      normalizedName: nextNormalizedName,
      unitGroup: nextUnitInfo.group,
    });

    if (conflict) {
      throw new AppError(
        `Another pantry item "${conflict.name}" already uses a compatible unit in this household.`,
        409
      );
    }

    if (updates.name !== undefined) {
      existing.name = updates.name;
      existing.normalizedName = nextNormalizedName;
    }
    if (updates.quantity !== undefined) {
      existing.quantity = roundQuantity(updates.quantity);
    }
    if (updates.unit !== undefined) {
      existing.unit = nextUnitInfo.canonical || updates.unit;
      existing.normalizedUnit = nextUnitInfo.canonical;
      existing.unitGroup = nextUnitInfo.group;
    }
    if (updates.category !== undefined) {
      existing.category = updates.category;
    }
    existing.updatedBy = req.user._id;

    await existing.save();

    const populated = await PantryItem.findById(existing._id)
      .populate('createdBy', 'name email')
      .populate('updatedBy', 'name email');

    res.status(200).json({
      status: 'ok',
      data: {
        item: sanitizePantryItem(populated || existing),
      },
    });
  } catch (error) {
    next(error);
  }
};

export const deletePantryItem = async (req, res, next) => {
  try {
    const { itemId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(itemId)) {
      throw new AppError('Invalid pantry item ID.', 400);
    }

    const deleted = await PantryItem.findOneAndDelete({
      _id: itemId,
      household: req.household._id,
    });

    if (!deleted) {
      throw new AppError('Pantry item not found in this household.', 404);
    }

    res.status(200).json({
      status: 'ok',
      message: 'Pantry item deleted successfully.',
    });
  } catch (error) {
    next(error);
  }
};
