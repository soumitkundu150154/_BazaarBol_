import mongoose from 'mongoose';
import { SUPPORTED_CURRENCIES } from './IngredientPrice.js';

export const BUDGET_PERIOD_TYPES = ['weekly', 'monthly'];

const householdBudgetSchema = new mongoose.Schema(
  {
    household: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Household',
      required: [true, 'Household is required'],
      index: true,
    },
    periodType: {
      type: String,
      required: [true, 'Budget period type is required'],
      lowercase: true,
      trim: true,
      enum: {
        values: BUDGET_PERIOD_TYPES,
        message: `Budget period type must be one of: ${BUDGET_PERIOD_TYPES.join(', ')}`,
      },
    },
    amount: {
      type: Number,
      required: [true, 'Budget amount is required'],
      min: [0, 'Budget amount cannot be negative'],
      max: [100000000, 'Budget amount is too large'],
    },
    currency: {
      type: String,
      uppercase: true,
      trim: true,
      enum: {
        values: SUPPORTED_CURRENCIES,
        message: `Currency must be one of: ${SUPPORTED_CURRENCIES.join(', ')}`,
      },
      default: 'INR',
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    updatedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
    },
  },
  {
    timestamps: true,
    toJSON: {
      transform(_doc, ret) {
        delete ret.__v;
        return ret;
      },
    },
  }
);

householdBudgetSchema.index(
  { household: 1, periodType: 1 },
  { unique: true }
);

const HouseholdBudget = mongoose.model('HouseholdBudget', householdBudgetSchema);

export default HouseholdBudget;
