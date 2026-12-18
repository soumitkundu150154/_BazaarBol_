import {
  computeQuantityInUnit,
  convertQuantity,
  normalizeIngredientName,
  normalizeUnit,
} from './ingredients.js';
import { calculateScaleFactor, roundQuantity } from './scaling.js';

export const roundCurrency = (value) => {
  const rounded = Math.round(Number(value) * 100) / 100;
  return Object.is(rounded, -0) ? 0 : rounded;
};

export const groupPricesByNormalizedName = (priceEntries = []) => {
  const priceMap = new Map();
  for (const entry of priceEntries) {
    const key = entry.normalizedName || normalizeIngredientName(entry.name);
    if (!key) continue;
    const unitInfo = normalizeUnit(entry.basisUnit || '');
    if (!priceMap.has(key)) {
      priceMap.set(key, []);
    }
    const priceType =
      entry.priceType ||
      (entry.isManualOverride === false ? 'regional_estimate' : 'manual_override');
    const isManualOverride =
      entry.isManualOverride !== undefined
        ? Boolean(entry.isManualOverride)
        : priceType === 'manual_override';

    priceMap.get(key).push({
      id: String(entry._id || entry.id),
      name: entry.name,
      normalizedName: key,
      priceAmount: Number(entry.priceAmount) || 0,
      basisQuantity: Number(entry.basisQuantity) || 1,
      basisUnit: unitInfo.canonical || entry.basisUnit || '',
      unitGroup: entry.unitGroup || unitInfo.group,
      currency: (entry.currency || 'INR').toUpperCase(),
      source: entry.source || 'user-entered',
      priceType,
      isManualOverride,
      isEstimate: Boolean(
        entry.isEstimate || priceType === 'regional_estimate'
      ),
      isStale: Boolean(entry.isStale),
      staleReason: entry.staleReason || '',
      reliability: entry.reliability || (isManualOverride ? 'high' : 'medium'),
      productName: entry.productName || '',
      retailer: entry.retailer || '',
      productUrl: entry.productUrl || '',
      locationLabel: entry.locationLabel || '',
      fetchedAt: entry.fetchedAt || null,
      expiresAt: entry.expiresAt || null,
      updatedAt: entry.updatedAt || null,
    });
  }
  return priceMap;
};

export const calculateIngredientCost = (
  { name, normalizedName, quantity, unit },
  priceMap
) => {
  const normName = normalizedName || normalizeIngredientName(name || '');
  const qty = Number(quantity) || 0;
  const unitInfo = normalizeUnit(unit || '');
  const candidates = priceMap.get(normName) || [];

  if (candidates.length === 0) {
    return {
      priceAvailable: false,
      priceStatus: 'unavailable',
      isManualOverride: false,
      isEstimate: false,
      isStale: false,
      reason: 'missing_price',
      estimatedCost: null,
      currency: null,
      priceEntry: null,
    };
  }

  const compatible = candidates.find((c) => c.unitGroup === unitInfo.group);
  if (!compatible) {
    return {
      priceAvailable: false,
      priceStatus: 'unavailable',
      isManualOverride: false,
      isEstimate: false,
      isStale: false,
      reason: 'incompatible_unit',
      estimatedCost: null,
      currency: candidates[0].currency,
      priceEntry: {
        id: candidates[0].id,
        priceAmount: candidates[0].priceAmount,
        basisQuantity: candidates[0].basisQuantity,
        basisUnit: candidates[0].basisUnit,
        currency: candidates[0].currency,
        source: candidates[0].source,
        priceType: candidates[0].priceType,
        isManualOverride: candidates[0].isManualOverride,
        isEstimate: candidates[0].isEstimate,
      },
    };
  }

  const convertedQty = convertQuantity(qty, unit || '', compatible.basisUnit);
  if (convertedQty === null || compatible.basisQuantity <= 0) {
    return {
      priceAvailable: false,
      priceStatus: 'unavailable',
      isManualOverride: false,
      isEstimate: false,
      isStale: false,
      reason: 'incompatible_unit',
      estimatedCost: null,
      currency: compatible.currency,
      priceEntry: null,
    };
  }

  const unitPricePerBasis = compatible.priceAmount / compatible.basisQuantity;
  const estimatedCost = roundCurrency(convertedQty * unitPricePerBasis);

  return {
    priceAvailable: true,
    priceStatus: compatible.priceType,
    isManualOverride: compatible.isManualOverride,
    isEstimate: compatible.isEstimate,
    isStale: compatible.isStale,
    staleReason: compatible.staleReason || '',
    reliability: compatible.reliability,
    reason: null,
    estimatedCost,
    currency: compatible.currency,
    priceEntry: {
      id: compatible.id,
      priceAmount: compatible.priceAmount,
      basisQuantity: compatible.basisQuantity,
      basisUnit: compatible.basisUnit,
      currency: compatible.currency,
      source: compatible.source,
      priceType: compatible.priceType,
      isManualOverride: compatible.isManualOverride,
      isEstimate: compatible.isEstimate,
      isStale: compatible.isStale,
      staleReason: compatible.staleReason || '',
      reliability: compatible.reliability,
      productName: compatible.productName || '',
      retailer: compatible.retailer || '',
      productUrl: compatible.productUrl || '',
      locationLabel: compatible.locationLabel || '',
      fetchedAt: compatible.fetchedAt || null,
      updatedAt: compatible.updatedAt || null,
    },
  };
};

export const calculateRecipeCost = ({
  ingredients = [],
  baseServings = 1,
  targetServings = baseServings,
  priceMap = new Map(),
  defaultCurrency = 'INR',
}) => {
  const factor = calculateScaleFactor(baseServings, targetServings);
  const items = [];
  const missingPriceIngredients = [];
  const totalsByCurrency = new Map();
  let pricedCount = 0;

  for (const ing of ingredients) {
    const scaledQty = roundQuantity((Number(ing.quantity) || 0) * factor);
    const pricing = calculateIngredientCost(
      {
        name: ing.name,
        quantity: scaledQty,
        unit: ing.unit || '',
      },
      priceMap
    );

    if (pricing.priceAvailable) {
      pricedCount += 1;
      const cur = pricing.currency || defaultCurrency;
      totalsByCurrency.set(cur, roundCurrency((totalsByCurrency.get(cur) || 0) + pricing.estimatedCost));
    } else {
      missingPriceIngredients.push({
        name: ing.name,
        quantity: scaledQty,
        unit: ing.unit || '',
        reason: pricing.reason,
      });
    }

    items.push({
      name: ing.name,
      quantity: scaledQty,
      unit: ing.unit || '',
      ...pricing,
    });
  }

  const currencies = [...totalsByCurrency.keys()];
  const primaryCurrency = currencies[0] || defaultCurrency;
  const totalEstimatedCost = roundCurrency(totalsByCurrency.get(primaryCurrency) || 0);
  const safeTargetServings = Math.max(1, Number(targetServings) || 1);
  const costPerServing = roundCurrency(totalEstimatedCost / safeTargetServings);

  const overrideCount = items.filter(
    (item) => item.priceAvailable && item.priceStatus === 'manual_override'
  ).length;
  const liveCount = items.filter(
    (item) => item.priceAvailable && item.priceStatus === 'live_market'
  ).length;
  const estimateCount = items.filter(
    (item) => item.priceAvailable && item.priceStatus === 'regional_estimate'
  ).length;

  return {
    currency: primaryCurrency,
    totalEstimatedCost,
    costPerServing,
    servings: safeTargetServings,
    totalsByCurrency: Object.fromEntries(totalsByCurrency.entries()),
    hasMixedCurrencies: currencies.length > 1,
    pricedCount,
    overrideCount,
    liveCount,
    estimateCount,
    totalIngredientsCount: ingredients.length,
    missingPriceCount: missingPriceIngredients.length,
    missingPriceIngredients,
    isComplete: missingPriceIngredients.length === 0,
    items,
  };
};

export const calculateGroceryListCost = ({
  items = [],
  priceMap = new Map(),
  defaultCurrency = 'INR',
}) => {
  let pendingCost = 0;
  let purchasedCost = 0;
  let manualOverrideCost = 0;
  let automaticEstimatedCost = 0;
  let pricedItemsCount = 0;
  const missingPriceItems = [];
  const currenciesObserved = new Set();

  const pricedItems = items.map((item) => {
    // Only missingQuantity counts toward shopping cost (never pantry-covered quantities).
    const shoppingQty = Math.max(0, Number(item.missingQuantity) || 0);
    const pricing = calculateIngredientCost(
      {
        name: item.name,
        normalizedName: item.normalizedName,
        quantity: shoppingQty,
        unit: item.unit || '',
      },
      priceMap
    );

    if (pricing.priceAvailable) {
      pricedItemsCount += 1;
      currenciesObserved.add(pricing.currency);
      if (pricing.isManualOverride) {
        manualOverrideCost = roundCurrency(manualOverrideCost + pricing.estimatedCost);
      } else {
        automaticEstimatedCost = roundCurrency(
          automaticEstimatedCost + pricing.estimatedCost
        );
      }
      if (item.status === 'purchased') {
        purchasedCost = roundCurrency(purchasedCost + pricing.estimatedCost);
      } else {
        pendingCost = roundCurrency(pendingCost + pricing.estimatedCost);
      }
    } else {
      missingPriceItems.push({
        id: String(item._id || item.id),
        name: item.name,
        missingQuantity: shoppingQty,
        unit: item.unit || '',
        reason: pricing.reason,
      });
    }

    return {
      item,
      pricing,
    };
  });

  const primaryCurrency = [...currenciesObserved][0] || defaultCurrency;
  const totalShoppingCost = roundCurrency(pendingCost + purchasedCost);

  return {
    pricedItems,
    costSummary: {
      currency: primaryCurrency,
      hasMixedCurrencies: currenciesObserved.size > 1,
      pendingCost,
      purchasedCost,
      totalShoppingCost,
      manualOverrideCost,
      automaticEstimatedCost,
      pricedItemsCount,
      totalItemsCount: items.length,
      missingPriceCount: missingPriceItems.length,
      missingPriceItems,
      isComplete: missingPriceItems.length === 0,
    },
  };
};

export const calculateBudgetSummary = ({ budget, costSummary }) => {
  if (!budget) return null;

  const estimatedSpending = roundCurrency(costSummary?.totalShoppingCost || 0);
  const actualOverrideSpending = roundCurrency(costSummary?.manualOverrideCost || 0);
  const automaticEstimatedSpending = roundCurrency(
    costSummary?.automaticEstimatedCost || 0
  );
  const pendingSpending = roundCurrency(costSummary?.pendingCost || 0);
  const purchasedSpending = roundCurrency(costSummary?.purchasedCost || 0);
  const amount = roundCurrency(budget.amount || 0);
  const remainingBudget = roundCurrency(amount - estimatedSpending);
  const overBudgetAmount = Math.max(0, roundCurrency(estimatedSpending - amount));
  const isOverBudget = estimatedSpending > amount;
  const utilizationPercentage =
    amount > 0
      ? roundCurrency((estimatedSpending / amount) * 100)
      : estimatedSpending > 0
        ? 100
        : 0;

  return {
    id: String(budget._id || budget.id),
    householdId: String(budget.household?._id ? budget.household._id : budget.household),
    periodType: budget.periodType,
    amount,
    currency: budget.currency || 'INR',
    estimatedSpending,
    actualOverrideSpending,
    automaticEstimatedSpending,
    pendingSpending,
    purchasedSpending,
    remainingBudget,
    overBudgetAmount,
    utilizationPercentage,
    isOverBudget,
    hasMissingPrices: Boolean(costSummary?.missingPriceCount > 0),
    missingPriceCount: costSummary?.missingPriceCount || 0,
    updatedAt: budget.updatedAt || null,
  };
};

export const calculateRecipeShoppingList = ({
  ingredients = [],
  baseServings = 1,
  targetServings = baseServings,
  priceMap = new Map(),
  pantryByName = new Map(),
  defaultCurrency = 'INR',
}) => {
  const factor = calculateScaleFactor(baseServings, targetServings);
  const buckets = new Map();

  for (const ing of ingredients) {
    const rawName = String(ing.name || '').trim();
    const normName = normalizeIngredientName(rawName);
    const unitInfo = normalizeUnit(ing.unit || '');
    const scaledQty = roundQuantity((Number(ing.quantity) || 0) * factor);
    const key = `${normName}__${unitInfo.group}`;

    if (!buckets.has(key)) {
      buckets.set(key, {
        name: rawName,
        normalizedName: normName,
        unitInfo,
        displayUnit: unitInfo.canonical || ing.unit || '',
        baseTotal: scaledQty * unitInfo.toBase,
      });
    } else {
      const existing = buckets.get(key);
      existing.baseTotal += scaledQty * unitInfo.toBase;
    }
  }

  const items = [];
  const missingPriceIngredients = [];
  const fullTotalsByCurrency = new Map();
  const shoppingTotalsByCurrency = new Map();
  let pricedCount = 0;
  let coveredByPantryCount = 0;
  let toBuyItemsCount = 0;

  for (const bucket of buckets.values()) {
    const displayUnitInfo = bucket.unitInfo;
    const requiredQuantity = computeQuantityInUnit(bucket.baseTotal, displayUnitInfo);
    const displayUnit = bucket.displayUnit;

    const pantryCandidates = pantryByName.get(bucket.normalizedName) || [];
    const compatiblePantry = pantryCandidates.filter(
      (p) => p.unitInfo.group === displayUnitInfo.group
    );
    const incompatiblePantry = pantryCandidates.filter(
      (p) => p.unitInfo.group !== displayUnitInfo.group
    );

    let pantryBase = 0;
    for (const p of compatiblePantry) {
      pantryBase += (Number(p.quantity) || 0) * p.unitInfo.toBase;
    }

    const availableInPantry = computeQuantityInUnit(pantryBase, displayUnitInfo);
    const missingBase = Math.max(0, bucket.baseTotal - pantryBase);
    const toBuyQuantity = computeQuantityInUnit(missingBase, displayUnitInfo);
    const coveredByPantry = missingBase <= 0 && pantryBase > 0;

    if (coveredByPantry) {
      coveredByPantryCount += 1;
    }
    if (toBuyQuantity > 0) {
      toBuyItemsCount += 1;
    }

    const fullPricing = calculateIngredientCost(
      {
        name: bucket.name,
        normalizedName: bucket.normalizedName,
        quantity: requiredQuantity,
        unit: displayUnit,
      },
      priceMap
    );

    const buyPricing = calculateIngredientCost(
      {
        name: bucket.name,
        normalizedName: bucket.normalizedName,
        quantity: toBuyQuantity,
        unit: displayUnit,
      },
      priceMap
    );

    if (fullPricing.priceAvailable) {
      pricedCount += 1;
      const cur = fullPricing.currency || defaultCurrency;
      fullTotalsByCurrency.set(
        cur,
        roundCurrency((fullTotalsByCurrency.get(cur) || 0) + fullPricing.estimatedCost)
      );
      shoppingTotalsByCurrency.set(
        cur,
        roundCurrency(
          (shoppingTotalsByCurrency.get(cur) || 0) + (buyPricing.estimatedCost || 0)
        )
      );
    } else {
      missingPriceIngredients.push({
        name: bucket.name,
        quantity: requiredQuantity,
        toBuyQuantity,
        unit: displayUnit,
        reason: fullPricing.reason,
      });
    }

    items.push({
      name: bucket.name,
      normalizedName: bucket.normalizedName,
      requiredQuantity,
      availableInPantry,
      toBuyQuantity,
      unit: displayUnit,
      unitGroup: displayUnitInfo.group,
      coveredByPantry,
      pantryUnitMismatch:
        compatiblePantry.length === 0 && incompatiblePantry.length > 0,
      pantryMismatchNote:
        compatiblePantry.length === 0 && incompatiblePantry.length > 0
          ? `Pantry tracks this in ${incompatiblePantry.map((p) => p.unit || 'units').join(', ')}`
          : '',
      priceAvailable: fullPricing.priceAvailable,
      priceStatus: fullPricing.priceStatus,
      isManualOverride: fullPricing.isManualOverride,
      isEstimate: fullPricing.isEstimate,
      isStale: fullPricing.isStale,
      staleReason: fullPricing.staleReason || '',
      reliability: fullPricing.reliability || null,
      priceReason: fullPricing.reason,
      currency: fullPricing.currency,
      fullRecipeCost: fullPricing.priceAvailable ? fullPricing.estimatedCost : null,
      estimatedShoppingCost: buyPricing.priceAvailable
        ? buyPricing.estimatedCost
        : null,
      priceEntry: fullPricing.priceEntry,
    });
  }

  const currencies = [...fullTotalsByCurrency.keys()];
  const primaryCurrency = currencies[0] || defaultCurrency;
  const totalRecipeCost = roundCurrency(fullTotalsByCurrency.get(primaryCurrency) || 0);
  const totalShoppingCost = roundCurrency(
    shoppingTotalsByCurrency.get(primaryCurrency) || 0
  );
  const safeServings = Math.max(1, Number(targetServings) || 1);

  return {
    items,
    summary: {
      currency: primaryCurrency,
      totalRecipeCost,
      totalShoppingCost,
      costPerServing: roundCurrency(totalRecipeCost / safeServings),
      shoppingCostPerServing: roundCurrency(totalShoppingCost / safeServings),
      totalsByCurrency: Object.fromEntries(fullTotalsByCurrency.entries()),
      shoppingTotalsByCurrency: Object.fromEntries(shoppingTotalsByCurrency.entries()),
      hasMixedCurrencies: currencies.length > 1,
      totalItemsCount: items.length,
      toBuyItemsCount,
      coveredByPantryCount,
      pricedCount,
      missingPriceCount: missingPriceIngredients.length,
      missingPriceIngredients,
      fetchedAt: new Date().toISOString(),
    },
  };
};
