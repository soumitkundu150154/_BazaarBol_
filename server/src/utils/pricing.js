import {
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
      },
    };
  }

  const convertedQty = convertQuantity(qty, unit || '', compatible.basisUnit);
  if (convertedQty === null || compatible.basisQuantity <= 0) {
    return {
      priceAvailable: false,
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
      updatedAt: compatible.updatedAt,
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

  return {
    currency: primaryCurrency,
    totalEstimatedCost,
    totalsByCurrency: Object.fromEntries(totalsByCurrency.entries()),
    hasMixedCurrencies: currencies.length > 1,
    pricedCount,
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
