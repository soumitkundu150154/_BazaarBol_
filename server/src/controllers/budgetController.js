import HouseholdBudget, { BUDGET_PERIOD_TYPES } from '../models/HouseholdBudget.js';
import GroceryItem from '../models/GroceryItem.js';
import defaultPriceResolver from '../pricing/priceResolver.js';
import AppError from '../utils/AppError.js';
import {
  calculateBudgetSummary,
  calculateGroceryListCost,
  groupPricesByNormalizedName,
  roundCurrency,
} from '../utils/pricing.js';
import { validateUpsertBudgetInput } from '../utils/validators.js';

export const computeHouseholdBudgetOverview = async (householdOrId) => {
  const householdId = householdOrId?._id ? householdOrId._id : householdOrId;
  const householdObj =
    householdOrId &&
    typeof householdOrId === 'object' &&
    householdOrId.pricingLocation !== undefined
      ? householdOrId
      : { _id: householdId };

  const [budgets, groceryItems] = await Promise.all([
    HouseholdBudget.find({ household: householdId }).sort({ periodType: 1 }),
    GroceryItem.find({ household: householdId }),
  ]);

  const resolved = await defaultPriceResolver.resolveHouseholdPriceEntries({
    household: householdObj,
    ingredientInputs: groceryItems.map((g) => ({
      name: g.name,
      normalizedName: g.normalizedName,
      unit: g.unit,
    })),
  });

  const priceMap = groupPricesByNormalizedName(resolved.entries);
  const { costSummary } = calculateGroceryListCost({
    items: groceryItems,
    priceMap,
    defaultCurrency: householdObj.pricingLocation?.currency || 'INR',
  });

  const budgetSummaries = budgets.map((budget) =>
    calculateBudgetSummary({ budget, costSummary })
  );

  return {
    budgets: budgetSummaries,
    costSummary,
  };
};

export const getHouseholdBudgets = async (req, res, next) => {
  try {
    const overview = await computeHouseholdBudgetOverview(req.household);

    res.status(200).json({
      status: 'ok',
      data: {
        householdId: String(req.household._id),
        ...overview,
      },
    });
  } catch (error) {
    next(error);
  }
};

export const upsertHouseholdBudget = async (req, res, next) => {
  try {
    const { periodType, amount, currency } = validateUpsertBudgetInput(req.body);

    const budget = await HouseholdBudget.findOneAndUpdate(
      {
        household: req.household._id,
        periodType,
      },
      {
        $set: {
          amount: roundCurrency(amount),
          currency,
          updatedBy: req.user._id,
        },
        $setOnInsert: {
          household: req.household._id,
          periodType,
          createdBy: req.user._id,
        },
      },
      {
        new: true,
        upsert: true,
        runValidators: true,
      }
    );

    const overview = await computeHouseholdBudgetOverview(req.household);
    const savedSummary =
      overview.budgets.find((b) => b.periodType === periodType) ||
      calculateBudgetSummary({ budget, costSummary: overview.costSummary });

    res.status(200).json({
      status: 'ok',
      data: {
        householdId: String(req.household._id),
        budget: savedSummary,
        budgets: overview.budgets,
        costSummary: overview.costSummary,
      },
    });
  } catch (error) {
    next(error);
  }
};

export const deleteHouseholdBudget = async (req, res, next) => {
  try {
    const periodType = String(req.params.periodType || '')
      .trim()
      .toLowerCase();

    if (!BUDGET_PERIOD_TYPES.includes(periodType)) {
      throw new AppError(
        `Budget period type must be one of: ${BUDGET_PERIOD_TYPES.join(', ')}.`,
        400
      );
    }

    const deleted = await HouseholdBudget.findOneAndDelete({
      household: req.household._id,
      periodType,
    });

    if (!deleted) {
      throw new AppError(`No ${periodType} budget found for this household.`, 404);
    }

    const overview = await computeHouseholdBudgetOverview(req.household);

    res.status(200).json({
      status: 'ok',
      message: `${periodType} budget deleted successfully.`,
      data: {
        householdId: String(req.household._id),
        ...overview,
      },
    });
  } catch (error) {
    next(error);
  }
};
