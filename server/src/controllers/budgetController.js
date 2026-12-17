import HouseholdBudget, { BUDGET_PERIOD_TYPES } from '../models/HouseholdBudget.js';
import GroceryItem from '../models/GroceryItem.js';
import IngredientPrice from '../models/IngredientPrice.js';
import AppError from '../utils/AppError.js';
import {
  calculateBudgetSummary,
  calculateGroceryListCost,
  groupPricesByNormalizedName,
  roundCurrency,
} from '../utils/pricing.js';
import { validateUpsertBudgetInput } from '../utils/validators.js';

export const computeHouseholdBudgetOverview = async (householdId) => {
  const [budgets, groceryItems, priceEntries] = await Promise.all([
    HouseholdBudget.find({ household: householdId }).sort({ periodType: 1 }),
    GroceryItem.find({ household: householdId }),
    IngredientPrice.find({ household: householdId }),
  ]);

  const priceMap = groupPricesByNormalizedName(priceEntries);
  const { costSummary } = calculateGroceryListCost({
    items: groceryItems,
    priceMap,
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
    const overview = await computeHouseholdBudgetOverview(req.household._id);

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

    const overview = await computeHouseholdBudgetOverview(req.household._id);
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

    const overview = await computeHouseholdBudgetOverview(req.household._id);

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
