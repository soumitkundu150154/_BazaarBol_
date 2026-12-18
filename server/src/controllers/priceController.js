import mongoose from 'mongoose';
import { seedRegionalPricesIfNeeded } from '../data/indianRegionalPrices.js';
import GroceryItem from '../models/GroceryItem.js';
import IngredientPrice from '../models/IngredientPrice.js';
import MealPlan from '../models/MealPlan.js';
import PantryItem from '../models/PantryItem.js';
import RegionalPrice from '../models/RegionalPrice.js';
import defaultPriceResolver, {
  buildLocationKey,
  formatLocationLabel,
  selectBestRegionalCandidate,
} from '../pricing/priceResolver.js';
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

export const sanitizeIngredientPrice = (entry) => {
  const priceType =
    entry.priceType ||
    (entry.isManualOverride === false ? 'regional_estimate' : 'manual_override');
  const isManualOverride =
    entry.isManualOverride !== undefined
      ? Boolean(entry.isManualOverride)
      : priceType === 'manual_override';
  const now = new Date();
  const isExpiredLive =
    priceType === 'live_market' &&
    entry.expiresAt &&
    new Date(entry.expiresAt) <= now;

  return {
    id: String(entry._id || entry.id),
    householdId: entry.household
      ? String(entry.household?._id ? entry.household._id : entry.household)
      : null,
    name: entry.name,
    normalizedName: entry.normalizedName,
    priceAmount: entry.priceAmount,
    basisQuantity: entry.basisQuantity,
    basisUnit: entry.basisUnit || '',
    normalizedUnit: entry.normalizedUnit || '',
    unitGroup: entry.unitGroup || 'unitless',
    currency: entry.currency || 'INR',
    source: entry.source || 'user-entered',
    priceType,
    isManualOverride,
    isEstimate: Boolean(entry.isEstimate || priceType === 'regional_estimate'),
    isStale: Boolean(entry.isStale || isExpiredLive),
    staleReason: entry.staleReason || (isExpiredLive ? 'cache_expired' : ''),
    reliability: entry.reliability || (isManualOverride ? 'high' : 'medium'),
    productName: entry.productName || '',
    retailer: entry.retailer || '',
    productUrl: entry.productUrl || '',
    locationLabel: entry.locationLabel || '',
    locationKey: entry.locationKey || '',
    fetchedAt: entry.fetchedAt || null,
    expiresAt: entry.expiresAt || null,
    hasSavedAutomaticPrice: Boolean(entry.lastAutomaticPrice),
    createdBy: sanitizeUserRef(entry.createdBy),
    updatedBy: sanitizeUserRef(entry.updatedBy),
    createdAt: entry.createdAt,
    updatedAt: entry.updatedAt,
  };
};

const loadRegionalEstimatesForHousehold = async (household, storedPrices, searchRaw = '') => {
  if (typeof RegionalPrice.find !== 'function') {
    return [];
  }
  await seedRegionalPricesIfNeeded().catch(() => {});

  const filter = {};
  if (typeof searchRaw === 'string' && searchRaw.trim()) {
    const rawSearch = searchRaw.trim();
    const normSearch = normalizeIngredientName(rawSearch);
    filter.$or = [
      { name: new RegExp(escapeRegex(rawSearch), 'i') },
      { normalizedName: new RegExp(escapeRegex(normSearch || rawSearch), 'i') },
    ];
  }

  const regionalDocs = await RegionalPrice.find(filter);
  const location = {
    country: household?.pricingLocation?.country || 'India',
    state: household?.pricingLocation?.state || '',
    city: household?.pricingLocation?.city || '',
    pincode: household?.pricingLocation?.pincode || '',
  };

  const storedKeys = new Set(
    storedPrices.map(
      (p) => `${p.normalizedName || normalizeIngredientName(p.name)}__${p.unitGroup}`
    )
  );

  const byBucket = new Map();
  for (const doc of regionalDocs) {
    const ug = doc.unitGroup || normalizeUnit(doc.basisUnit || '').group;
    const norm = doc.normalizedName || normalizeIngredientName(doc.name);
    const key = `${norm}__${ug}`;
    if (storedKeys.has(key)) continue;
    if (!byBucket.has(key)) byBucket.set(key, []);
    byBucket.get(key).push(doc);
  }

  const estimates = [];
  for (const [, candidates] of byBucket.entries()) {
    const ug = candidates[0]?.unitGroup || normalizeUnit(candidates[0]?.basisUnit || '').group;
    const best = selectBestRegionalCandidate({
      candidates,
      unitGroup: ug,
      location,
    });
    if (!best) continue;
    const regionLabel =
      best.city && best.city !== 'All-India'
        ? `${best.city}, ${best.state || location.country}`
        : `${location.country} Average`;

    estimates.push({
      id: String(best._id || `regional_${best.normalizedName}_${ug}`),
      householdId: String(household._id),
      name: best.name,
      normalizedName: best.normalizedName,
      category: best.category || 'general',
      priceAmount: best.priceAmount,
      basisQuantity: best.basisQuantity,
      basisUnit: best.basisUnit || '',
      normalizedUnit: best.normalizedUnit || best.basisUnit || '',
      unitGroup: ug,
      currency: best.currency || 'INR',
      source: best.dataSource,
      priceType: 'regional_estimate',
      isManualOverride: false,
      isEstimate: true,
      isStale: false,
      reliability: best.confidence || 'medium',
      locationLabel: regionLabel,
      locationKey: buildLocationKey(location),
      updatedAt: best.lastUpdated,
    });
  }

  return estimates.sort((a, b) => a.name.localeCompare(b.name));
};

const snapshotAutomaticPrice = (existing) => ({
  priceAmount: existing.priceAmount,
  basisQuantity: existing.basisQuantity,
  basisUnit: existing.basisUnit,
  normalizedUnit: existing.normalizedUnit,
  unitGroup: existing.unitGroup,
  currency: existing.currency,
  source: existing.source,
  priceType: existing.priceType,
  reliability: existing.reliability,
  productName: existing.productName || '',
  retailer: existing.retailer || '',
  productUrl: existing.productUrl || '',
  locationKey: existing.locationKey || '',
  fetchedAt: existing.fetchedAt || null,
  expiresAt: existing.expiresAt || null,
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

    const sanitizedPrices = prices.map(sanitizeIngredientPrice);
    const regionalEstimates = await loadRegionalEstimatesForHousehold(
      req.household,
      prices,
      req.query.search
    );

    const location = {
      country: req.household.pricingLocation?.country || 'India',
      state: req.household.pricingLocation?.state || '',
      city: req.household.pricingLocation?.city || '',
      pincode: req.household.pricingLocation?.pincode || '',
      currency: (req.household.pricingLocation?.currency || 'INR').toUpperCase(),
    };

    res.status(200).json({
      status: 'ok',
      data: {
        householdId: String(req.household._id),
        location,
        locationLabel: formatLocationLabel(location),
        prices: sanitizedPrices,
        regionalEstimates,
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

    const overrideSource =
      source && source !== 'user-entered' ? source : 'Household manual override';

    if (existing) {
      const existingIsManual =
        existing.isManualOverride !== false &&
        (existing.priceType || 'manual_override') === 'manual_override';

      if (existingIsManual) {
        throw new AppError(
          `A price for "${existing.name}" with a compatible unit (${existing.basisQuantity} ${existing.basisUnit || 'units'}) already exists in this household.`,
          409
        );
      }

      // Upgrade cached live/regional record cleanly into a manual override
      existing.lastAutomaticPrice = snapshotAutomaticPrice(existing);
      existing.name = name;
      existing.normalizedName = normalizedName;
      existing.priceAmount = roundCurrency(priceAmount);
      existing.basisQuantity = basisQuantity;
      existing.basisUnit = unitInfo.canonical || basisUnit;
      existing.normalizedUnit = unitInfo.canonical;
      existing.unitGroup = unitInfo.group;
      existing.currency = currency;
      existing.source = overrideSource;
      existing.priceType = 'manual_override';
      existing.isManualOverride = true;
      existing.reliability = 'high';
      existing.updatedBy = req.user._id;
      await existing.save();

      const populated = await IngredientPrice.findById(existing._id)
        .populate('createdBy', 'name email')
        .populate('updatedBy', 'name email');

      return res.status(201).json({
        status: 'ok',
        data: {
          price: sanitizeIngredientPrice(populated || existing),
        },
      });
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
      source: overrideSource,
      priceType: 'manual_override',
      isManualOverride: true,
      reliability: 'high',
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

    if (
      existing.isManualOverride === false &&
      !existing.lastAutomaticPrice
    ) {
      existing.lastAutomaticPrice = snapshotAutomaticPrice(existing);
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
    } else if (existing.isManualOverride === false) {
      existing.source = 'Household manual override';
    }
    existing.priceType = 'manual_override';
    existing.isManualOverride = true;
    existing.reliability = 'high';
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

export const restoreAutomaticPrice = async (req, res, next) => {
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

    const targetInput = {
      name: existing.name,
      normalizedName: existing.normalizedName,
      unit: existing.basisUnit,
    };

    if (
      existing.lastAutomaticPrice &&
      existing.lastAutomaticPrice.priceType === 'live_market' &&
      existing.lastAutomaticPrice.priceAmount !== undefined
    ) {
      const snap = existing.lastAutomaticPrice;
      existing.priceAmount = snap.priceAmount;
      existing.basisQuantity = snap.basisQuantity;
      existing.basisUnit = snap.basisUnit;
      existing.normalizedUnit = snap.normalizedUnit;
      existing.unitGroup = snap.unitGroup;
      existing.currency = snap.currency;
      existing.source = snap.source;
      existing.priceType = 'live_market';
      existing.isManualOverride = false;
      existing.reliability = snap.reliability || 'high';
      existing.productName = snap.productName || '';
      existing.retailer = snap.retailer || '';
      existing.productUrl = snap.productUrl || '';
      existing.locationKey = snap.locationKey || '';
      existing.fetchedAt = snap.fetchedAt || null;
      existing.expiresAt = snap.expiresAt || null;
      existing.lastAutomaticPrice = null;
      existing.updatedBy = req.user._id;
      await existing.save();

      return res.status(200).json({
        status: 'ok',
        message: 'Restored live market price.',
        data: {
          deletedOverride: false,
          price: sanitizeIngredientPrice(existing),
        },
      });
    }

    // Remove the manual override so regional/live fallback automatically takes over
    await IngredientPrice.findOneAndDelete({
      _id: existing._id,
      household: req.household._id,
    });

    const resolved = await defaultPriceResolver.resolveHouseholdPriceEntries({
      household: req.household,
      userId: req.user._id,
      ingredientInputs: [targetInput],
      forceRefresh: true,
      persistAutoEntries: true,
    });

    const autoMatch = resolved.entries.find(
      (e) =>
        (e.normalizedName || normalizeIngredientName(e.name)) ===
          targetInput.normalizedName &&
        (e.unitGroup || normalizeUnit(e.basisUnit || '').group) ===
          existing.unitGroup
    );

    res.status(200).json({
      status: 'ok',
      message: autoMatch
        ? 'Manual override removed and automatic price restored.'
        : 'Manual override removed. No automatic estimate is currently available for this ingredient.',
      data: {
        deletedOverride: true,
        price: autoMatch ? sanitizeIngredientPrice(autoMatch) : null,
      },
    });
  } catch (error) {
    next(error);
  }
};

export const refreshHouseholdPrices = async (req, res, next) => {
  try {
    const [groceryDocs, pantryDocs, mealPlanDocs, storedPrices] = await Promise.all([
      typeof GroceryItem.find === 'function'
        ? GroceryItem.find({ household: req.household._id })
        : [],
      typeof PantryItem.find === 'function'
        ? PantryItem.find({ household: req.household._id })
        : [],
      typeof MealPlan.find === 'function'
        ? MealPlan.find({ household: req.household._id }).populate('recipe')
        : [],
      IngredientPrice.find({ household: req.household._id }),
    ]);

    const ingredientInputs = [];
    for (const g of groceryDocs) {
      ingredientInputs.push({ name: g.name, normalizedName: g.normalizedName, unit: g.unit });
    }
    for (const p of pantryDocs) {
      ingredientInputs.push({ name: p.name, normalizedName: p.normalizedName, unit: p.unit });
    }
    for (const mp of mealPlanDocs) {
      for (const ing of mp.recipe?.ingredients || []) {
        ingredientInputs.push({ name: ing.name, unit: ing.unit });
      }
    }
    for (const sp of storedPrices) {
      ingredientInputs.push({
        name: sp.name,
        normalizedName: sp.normalizedName,
        unit: sp.basisUnit,
      });
    }

    const resolved = await defaultPriceResolver.resolveHouseholdPriceEntries({
      household: req.household,
      userId: req.user._id,
      ingredientInputs,
      forceRefresh: true,
      allowLiveFetch: true,
      persistAutoEntries: true,
    });

    const refreshedStored = await IngredientPrice.find({
      household: req.household._id,
    })
      .populate('createdBy', 'name email')
      .populate('updatedBy', 'name email')
      .sort({ name: 1 });

    const regionalEstimates = await loadRegionalEstimatesForHousehold(
      req.household,
      refreshedStored
    );

    res.status(200).json({
      status: 'ok',
      data: {
        householdId: String(req.household._id),
        location: resolved.location,
        locationLabel: resolved.locationLabel,
        liveProviderConfigured: resolved.liveProviderConfigured,
        liveProviderName: resolved.liveProviderName,
        prices: refreshedStored.map(sanitizeIngredientPrice),
        regionalEstimates,
      },
    });
  } catch (error) {
    next(error);
  }
};
