import mongoose from 'mongoose';
import GroceryItem from '../models/GroceryItem.js';
import MealPlan from '../models/MealPlan.js';
import PantryItem from '../models/PantryItem.js';
import HouseholdBudget from '../models/HouseholdBudget.js';
import defaultPriceResolver from '../pricing/priceResolver.js';
import AppError from '../utils/AppError.js';
import {
  buildMissingGroceryItems,
  computeGroceryBucketFromSources,
  groupPantryByName,
  normalizeUnit,
} from '../utils/ingredients.js';
import {
  calculateBudgetSummary,
  calculateGroceryListCost,
  groupPricesByNormalizedName,
} from '../utils/pricing.js';
import { formatDateOnly } from '../utils/validators.js';
import {
  validateGenerateGroceryListInput,
  validateUpdateGroceryItemInput,
} from '../utils/validators.js';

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

export const sanitizeGroceryItem = (item, pricing = null) => ({
  id: String(item._id || item.id),
  householdId: String(item.household?._id ? item.household._id : item.household),
  name: item.name,
  normalizedName: item.normalizedName,
  requiredQuantity: item.requiredQuantity,
  availableQuantity: item.availableQuantity,
  missingQuantity: item.missingQuantity,
  unit: item.unit || '',
  normalizedUnit: item.normalizedUnit || '',
  unitGroup: item.unitGroup || 'unitless',
  needsManualReview: Boolean(item.needsManualReview),
  reviewReason: item.reviewReason || '',
  sourceMealPlans: Array.isArray(item.sourceMealPlans)
    ? item.sourceMealPlans.map((src) => ({
        mealPlanId: String(src.mealPlan?._id ? src.mealPlan._id : src.mealPlan),
        recipeName: src.recipeName,
        date: src.date,
        mealType: src.mealType,
        servings: src.servings,
        quantity: src.quantity,
        unit: src.unit || '',
      }))
    : [],
  status: item.status || 'pending',
  assignedTo: sanitizeUserRef(item.assignedTo),
  ...(pricing ? { pricing } : {}),
  createdAt: item.createdAt,
  updatedAt: item.updatedAt,
});

export const buildHouseholdGroceryPayload = async (
  householdOrId,
  rawItems,
  extra = {}
) => {
  const householdId = householdOrId?._id ? householdOrId._id : householdOrId;
  const householdObj =
    householdOrId && typeof householdOrId === 'object' && householdOrId.pricingLocation !== undefined
      ? householdOrId
      : { _id: householdId };

  const [resolvedPrices, budgets] = await Promise.all([
    defaultPriceResolver.resolveHouseholdPriceEntries({
      household: householdObj,
      ingredientInputs: (rawItems || []).map((item) => ({
        name: item.name,
        normalizedName: item.normalizedName,
        unit: item.unit,
      })),
    }),
    HouseholdBudget.find({ household: householdId }).sort({ periodType: 1 }),
  ]);

  const priceMap = groupPricesByNormalizedName(resolvedPrices.entries);
  const defaultCurrency =
    budgets[0]?.currency || householdObj.pricingLocation?.currency || 'INR';
  const { pricedItems, costSummary } = calculateGroceryListCost({
    items: rawItems,
    priceMap,
    defaultCurrency,
  });

  const items = pricedItems.map(({ item, pricing }) =>
    sanitizeGroceryItem(item, pricing)
  );
  const pendingItems = items.filter((item) => item.status === 'pending');
  const purchasedItems = items.filter((item) => item.status === 'purchased');
  const budgetSummaries = budgets.map((budget) =>
    calculateBudgetSummary({ budget, costSummary })
  );

  return {
    householdId: String(householdId),
    items,
    pendingItems,
    purchasedItems,
    counts: {
      total: items.length,
      pending: pendingItems.length,
      purchased: purchasedItems.length,
      manualReview: items.filter((item) => item.needsManualReview).length,
    },
    costSummary,
    budgetSummaries,
    pricingMeta: {
      locationLabel: resolvedPrices.locationLabel,
      liveProviderConfigured: resolvedPrices.liveProviderConfigured,
      liveProviderName: resolvedPrices.liveProviderName,
    },
    ...extra,
  };
};

export const getGroceryList = async (req, res, next) => {
  try {
    const items = await GroceryItem.find({ household: req.household._id })
      .populate('assignedTo', 'name email')
      .sort({ status: 1, name: 1 });

    const payload = await buildHouseholdGroceryPayload(req.household, items);

    res.status(200).json({
      status: 'ok',
      data: payload,
    });
  } catch (error) {
    next(error);
  }
};

const shouldResetPurchasedStatus = (existing, nextUnit, nextMissingQuantity) => {
  if (existing.status !== 'purchased') {
    return false;
  }
  const prevUnitInfo = normalizeUnit(existing.unit || '');
  const nextUnitInfo = normalizeUnit(nextUnit || '');
  const previousMissingBase = (Number(existing.missingQuantity) || 0) * prevUnitInfo.toBase;
  const nextMissingBase = (Number(nextMissingQuantity) || 0) * nextUnitInfo.toBase;
  return nextMissingBase > previousMissingBase + 1e-6;
};

const runBulkUpsertWithRetry = async (operations) => {
  if (!operations.length) return;
  try {
    await GroceryItem.bulkWrite(operations, { ordered: false });
  } catch (error) {
    if (error?.code === 11000 || error?.writeErrors?.some((e) => e.code === 11000)) {
      await GroceryItem.bulkWrite(operations, { ordered: false });
      return;
    }
    throw error;
  }
};

export const cleanupDeletedMealPlansFromGroceries = async ({
  householdId = null,
  mealPlanIds = [],
}) => {
  const deletedIdSet = new Set(mealPlanIds.map((id) => String(id)));
  if (deletedIdSet.size === 0) {
    return;
  }

  const filter = { 'sourceMealPlans.mealPlan': { $in: [...deletedIdSet] } };
  if (householdId) {
    filter.household = householdId;
  }

  const affectedItems = await GroceryItem.find(filter);
  if (!affectedItems.length) {
    return;
  }

  const householdsNeedingPantry = [
    ...new Set(
      affectedItems
        .filter((item) =>
          (item.sourceMealPlans || []).some(
            (src) => !deletedIdSet.has(String(src.mealPlan?._id ? src.mealPlan._id : src.mealPlan))
          )
        )
        .map((item) => String(item.household?._id ? item.household._id : item.household))
    ),
  ];

  const pantryByHousehold = new Map();
  if (householdsNeedingPantry.length > 0) {
    const pantryDocs = await PantryItem.find({
      household: { $in: householdsNeedingPantry },
    });
    for (const doc of pantryDocs) {
      const hhId = String(doc.household?._id ? doc.household._id : doc.household);
      if (!pantryByHousehold.has(hhId)) {
        pantryByHousehold.set(hhId, []);
      }
      pantryByHousehold.get(hhId).push(doc);
    }
  }

  const bulkOps = [];
  const deleteIds = [];

  for (const item of affectedItems) {
    const hhId = String(item.household?._id ? item.household._id : item.household);
    const remainingSources = (item.sourceMealPlans || []).filter(
      (src) => !deletedIdSet.has(String(src.mealPlan?._id ? src.mealPlan._id : src.mealPlan))
    );

    if (remainingSources.length === 0) {
      if (item.status === 'pending') {
        deleteIds.push(item._id);
      } else {
        bulkOps.push({
          updateOne: {
            filter: { _id: item._id, household: item.household },
            update: {
              $set: {
                sourceMealPlans: [],
                requiredQuantity: 0,
                missingQuantity: 0,
                needsManualReview: false,
                reviewReason: '',
              },
            },
          },
        });
      }
      continue;
    }

    const pantryByName = groupPantryByName(pantryByHousehold.get(hhId) || []);
    const recomputed = computeGroceryBucketFromSources({
      name: item.name,
      normalizedName: item.normalizedName,
      unitGroup: item.unitGroup,
      sourceMealPlans: remainingSources,
      pantryByName,
    });

    if (recomputed.covered && item.status === 'pending') {
      deleteIds.push(item._id);
      continue;
    }

    bulkOps.push({
      updateOne: {
        filter: { _id: item._id, household: item.household },
        update: {
          $set: {
            requiredQuantity: recomputed.item.requiredQuantity,
            availableQuantity: recomputed.item.availableQuantity,
            missingQuantity: recomputed.item.missingQuantity,
            unit: recomputed.item.unit,
            normalizedUnit: recomputed.item.normalizedUnit,
            needsManualReview: recomputed.item.needsManualReview,
            reviewReason: recomputed.item.reviewReason,
            sourceMealPlans: remainingSources,
          },
        },
      },
    });
  }

  if (bulkOps.length > 0) {
    await GroceryItem.bulkWrite(bulkOps, { ordered: false });
  }
  if (deleteIds.length > 0) {
    await GroceryItem.deleteMany({ _id: { $in: deleteIds } });
  }
};

export const generateGroceryList = async (req, res, next) => {
  try {
    const { mealPlanIds, weekStart } = validateGenerateGroceryListInput(req.body);
    const hasMealPlanIds = mealPlanIds !== undefined;
    const hasWeekStart = Boolean(weekStart);
    const isPartialScope = hasMealPlanIds || hasWeekStart;

    let weekStartStr = '';
    let weekEndStr = '';
    const mealPlanFilter = { household: req.household._id };

    if (hasMealPlanIds) {
      if (mealPlanIds.length === 0) {
        throw new AppError('Select at least one meal plan to generate a grocery list.', 400);
      }
      mealPlanFilter._id = { $in: mealPlanIds };
    } else if (hasWeekStart) {
      const weekEnd = new Date(
        Date.UTC(
          weekStart.getUTCFullYear(),
          weekStart.getUTCMonth(),
          weekStart.getUTCDate() + 6,
          23,
          59,
          59,
          999
        )
      );
      weekStartStr = formatDateOnly(weekStart);
      weekEndStr = formatDateOnly(weekEnd);
      mealPlanFilter.date = { $gte: weekStart, $lte: weekEnd };
    }

    const [mealPlans, pantryItems, existingItems] = await Promise.all([
      MealPlan.find(mealPlanFilter).populate('recipe'),
      PantryItem.find({ household: req.household._id }),
      GroceryItem.find({ household: req.household._id }),
    ]);

    if (hasMealPlanIds && mealPlans.length !== new Set(mealPlanIds).size) {
      throw new AppError('One or more selected meal plans were not found in this household.', 404);
    }

    const pantryByName = groupPantryByName(pantryItems);
    const { missingItems, requiredBuckets, summary } = buildMissingGroceryItems({
      mealPlans,
      pantryItems,
    });

    const existingByKey = new Map();
    for (const existing of existingItems) {
      existingByKey.set(`${existing.normalizedName}__${existing.unitGroup}`, existing);
    }

    const scopedMealPlanIdSet = new Set(mealPlans.map((m) => String(m._id)));
    if (hasMealPlanIds) {
      for (const id of mealPlanIds) {
        scopedMealPlanIdSet.add(String(id));
      }
    }

    const isSourceInScope = (src) => {
      const idStr = String(src.mealPlan?._id ? src.mealPlan._id : src.mealPlan);
      if (scopedMealPlanIdSet.has(idStr)) return true;
      if (hasWeekStart && src.date >= weekStartStr && src.date <= weekEndStr) {
        return true;
      }
      return false;
    };

    const bulkOps = [];
    const stalePendingIds = [];

    if (!isPartialScope) {
      const nextKeys = new Set();

      for (const computed of missingItems) {
        const key = `${computed.normalizedName}__${computed.unitGroup}`;
        nextKeys.add(key);

        const existing = existingByKey.get(key);
        if (existing) {
          const resetToPending = shouldResetPurchasedStatus(
            existing,
            computed.unit,
            computed.missingQuantity
          );
          bulkOps.push({
            updateOne: {
              filter: { _id: existing._id, household: req.household._id },
              update: {
                $set: {
                  name: computed.name,
                  requiredQuantity: computed.requiredQuantity,
                  availableQuantity: computed.availableQuantity,
                  missingQuantity: computed.missingQuantity,
                  unit: computed.unit,
                  normalizedUnit: computed.normalizedUnit,
                  needsManualReview: computed.needsManualReview,
                  reviewReason: computed.reviewReason,
                  sourceMealPlans: computed.sourceMealPlans,
                  updatedBy: req.user._id,
                  ...(resetToPending ? { status: 'pending' } : {}),
                },
              },
            },
          });
        } else {
          bulkOps.push({
            updateOne: {
              filter: {
                household: req.household._id,
                normalizedName: computed.normalizedName,
                unitGroup: computed.unitGroup,
              },
              update: {
                $set: {
                  name: computed.name,
                  requiredQuantity: computed.requiredQuantity,
                  availableQuantity: computed.availableQuantity,
                  missingQuantity: computed.missingQuantity,
                  unit: computed.unit,
                  normalizedUnit: computed.normalizedUnit,
                  needsManualReview: computed.needsManualReview,
                  reviewReason: computed.reviewReason,
                  sourceMealPlans: computed.sourceMealPlans,
                  updatedBy: req.user._id,
                },
                $setOnInsert: {
                  household: req.household._id,
                  normalizedName: computed.normalizedName,
                  unitGroup: computed.unitGroup,
                  status: 'pending',
                  assignedTo: null,
                  createdBy: req.user._id,
                },
              },
              upsert: true,
            },
          });
        }
      }

      for (const existing of existingItems) {
        const key = `${existing.normalizedName}__${existing.unitGroup}`;
        if (existing.status === 'pending' && !nextKeys.has(key)) {
          stalePendingIds.push(existing._id);
        }
      }
    } else {
      const processedKeys = new Set();

      // 1. Reconcile existing items that overlap with the selected scope
      for (const existing of existingItems) {
        const key = `${existing.normalizedName}__${existing.unitGroup}`;
        const existingSources = existing.sourceMealPlans || [];
        const hadSourcesInScope = existingSources.some(isSourceInScope);
        const scopedBucket = requiredBuckets.get(key);

        if (!hadSourcesInScope && !scopedBucket) {
          // Completely unrelated to this partial scope -> preserve untouched!
          continue;
        }

        processedKeys.add(key);

        const preservedSources = existingSources.filter((src) => !isSourceInScope(src));
        const newScopeSources = scopedBucket ? scopedBucket.sourceMealPlans : [];
        const combinedSources = [...preservedSources, ...newScopeSources];

        if (combinedSources.length === 0) {
          if (existing.status === 'pending') {
            stalePendingIds.push(existing._id);
          }
          continue;
        }

        const merged = computeGroceryBucketFromSources({
          name: scopedBucket?.name || existing.name,
          normalizedName: existing.normalizedName,
          unitGroup: existing.unitGroup,
          sourceMealPlans: combinedSources,
          pantryByName,
        });

        if (merged.covered) {
          if (existing.status === 'pending') {
            stalePendingIds.push(existing._id);
          }
          continue;
        }

        const finalItem = merged.item;
        const resetToPending = shouldResetPurchasedStatus(
          existing,
          finalItem.unit,
          finalItem.missingQuantity
        );

        bulkOps.push({
          updateOne: {
            filter: { _id: existing._id, household: req.household._id },
            update: {
              $set: {
                name: finalItem.name,
                requiredQuantity: finalItem.requiredQuantity,
                availableQuantity: finalItem.availableQuantity,
                missingQuantity: finalItem.missingQuantity,
                unit: finalItem.unit,
                normalizedUnit: finalItem.normalizedUnit,
                needsManualReview: finalItem.needsManualReview,
                reviewReason: finalItem.reviewReason,
                sourceMealPlans: finalItem.sourceMealPlans,
                updatedBy: req.user._id,
                ...(resetToPending ? { status: 'pending' } : {}),
              },
            },
          },
        });
      }

      // 2. Upsert newly missing items from the selected scope
      for (const computed of missingItems) {
        const key = `${computed.normalizedName}__${computed.unitGroup}`;
        if (processedKeys.has(key)) continue;

        bulkOps.push({
          updateOne: {
            filter: {
              household: req.household._id,
              normalizedName: computed.normalizedName,
              unitGroup: computed.unitGroup,
            },
            update: {
              $set: {
                name: computed.name,
                requiredQuantity: computed.requiredQuantity,
                availableQuantity: computed.availableQuantity,
                missingQuantity: computed.missingQuantity,
                unit: computed.unit,
                normalizedUnit: computed.normalizedUnit,
                needsManualReview: computed.needsManualReview,
                reviewReason: computed.reviewReason,
                sourceMealPlans: computed.sourceMealPlans,
                updatedBy: req.user._id,
              },
              $setOnInsert: {
                household: req.household._id,
                normalizedName: computed.normalizedName,
                unitGroup: computed.unitGroup,
                status: 'pending',
                assignedTo: null,
                createdBy: req.user._id,
              },
            },
            upsert: true,
          },
        });
      }
    }

    await runBulkUpsertWithRetry(bulkOps);

    if (stalePendingIds.length > 0) {
      await GroceryItem.deleteMany({
        _id: { $in: stalePendingIds },
        household: req.household._id,
      });
    }

    const updatedItems = await GroceryItem.find({ household: req.household._id })
      .populate('assignedTo', 'name email')
      .sort({ status: 1, name: 1 });

    const payload = await buildHouseholdGroceryPayload(
      req.household._id,
      updatedItems,
      {
        summary: {
          ...summary,
          selectedMealPlansCount: mealPlans.length,
        },
      }
    );

    res.status(200).json({
      status: 'ok',
      data: payload,
    });
  } catch (error) {
    next(error);
  }
};

export const updateGroceryItem = async (req, res, next) => {
  try {
    const { itemId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(itemId)) {
      throw new AppError('Invalid grocery item ID.', 400);
    }

    const existing = await GroceryItem.findOne({
      _id: itemId,
      household: req.household._id,
    });
    if (!existing) {
      throw new AppError('Grocery item not found in this household.', 404);
    }

    const updates = validateUpdateGroceryItemInput(req.body);

    if (updates.assignedTo !== undefined) {
      if (updates.assignedTo === null) {
        existing.assignedTo = null;
      } else {
        const isMember = req.household.members.some((entry) => {
          const memberId = entry.user?._id ? entry.user._id : entry.user;
          return String(memberId) === String(updates.assignedTo);
        });
        if (!isMember) {
          throw new AppError('Cannot assign grocery item to a non-member of this household.', 400);
        }
        existing.assignedTo = updates.assignedTo;
      }
    }

    if (updates.status !== undefined) {
      existing.status = updates.status;
    }

    existing.updatedBy = req.user._id;
    await existing.save();

    const populated = await GroceryItem.findById(existing._id).populate(
      'assignedTo',
      'name email'
    );

    res.status(200).json({
      status: 'ok',
      data: {
        item: sanitizeGroceryItem(populated || existing),
      },
    });
  } catch (error) {
    next(error);
  }
};

export const deleteGroceryItem = async (req, res, next) => {
  try {
    const { itemId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(itemId)) {
      throw new AppError('Invalid grocery item ID.', 400);
    }

    const deleted = await GroceryItem.findOneAndDelete({
      _id: itemId,
      household: req.household._id,
    });

    if (!deleted) {
      throw new AppError('Grocery item not found in this household.', 404);
    }

    res.status(200).json({
      status: 'ok',
      message: 'Grocery item deleted successfully.',
    });
  } catch (error) {
    next(error);
  }
};

export const clearGroceryList = async (req, res, next) => {
  try {
    const filter = { household: req.household._id };
    if (typeof req.query.status === 'string' && req.query.status.trim()) {
      const status = req.query.status.trim().toLowerCase();
      if (status !== 'pending' && status !== 'purchased') {
        throw new AppError('Status filter must be "pending" or "purchased".', 400);
      }
      filter.status = status;
    }

    await GroceryItem.deleteMany(filter);

    res.status(200).json({
      status: 'ok',
      message: 'Grocery items cleared successfully.',
    });
  } catch (error) {
    next(error);
  }
};
