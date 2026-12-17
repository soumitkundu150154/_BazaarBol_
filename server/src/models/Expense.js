import mongoose from 'mongoose';
import { SUPPORTED_CURRENCIES } from './IngredientPrice.js';

export const SPLIT_METHODS = ['equal', 'custom'];

const expenseSplitSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'Split participant is required'],
    },
    shareAmount: {
      type: Number,
      required: [true, 'Share amount is required'],
      min: [0, 'Share amount cannot be negative'],
      max: [100000000, 'Share amount is too large'],
    },
  },
  { _id: false }
);

const expenseSchema = new mongoose.Schema(
  {
    household: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Household',
      required: [true, 'Household is required'],
      index: true,
    },
    description: {
      type: String,
      required: [true, 'Expense description is required'],
      trim: true,
      minlength: [1, 'Expense description is required'],
      maxlength: [200, 'Expense description must be at most 200 characters'],
    },
    totalAmount: {
      type: Number,
      required: [true, 'Total amount is required'],
      min: [0.01, 'Total amount must be greater than zero'],
      max: [100000000, 'Total amount is too large'],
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
    paidBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'Payer is required'],
    },
    expenseDate: {
      type: Date,
      required: [true, 'Expense date is required'],
      default: Date.now,
    },
    linkedGroceryItems: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'GroceryItem',
      },
    ],
    splitMethod: {
      type: String,
      required: [true, 'Split method is required'],
      lowercase: true,
      trim: true,
      enum: {
        values: SPLIT_METHODS,
        message: `Split method must be one of: ${SPLIT_METHODS.join(', ')}`,
      },
      default: 'equal',
    },
    splits: {
      type: [expenseSplitSchema],
      validate: {
        validator: (value) => Array.isArray(value) && value.length > 0,
        message: 'At least one participant share is required',
      },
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

expenseSchema.index({ household: 1, expenseDate: -1, createdAt: -1 });
expenseSchema.index({ household: 1, paidBy: 1 });
expenseSchema.index({ household: 1, 'splits.user': 1 });

const Expense = mongoose.model('Expense', expenseSchema);

export default Expense;
