import mongoose from 'mongoose';
import { SUPPORTED_CURRENCIES } from './IngredientPrice.js';

export const SETTLEMENT_STATUSES = ['completed', 'reversed'];

const settlementSchema = new mongoose.Schema(
  {
    household: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Household',
      required: [true, 'Household is required'],
      index: true,
    },
    payer: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'Settlement payer is required'],
    },
    receiver: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'Settlement receiver is required'],
    },
    amount: {
      type: Number,
      required: [true, 'Settlement amount is required'],
      min: [0.01, 'Settlement amount must be greater than zero'],
      max: [100000000, 'Settlement amount is too large'],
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
    settlementDate: {
      type: Date,
      required: [true, 'Settlement date is required'],
      default: Date.now,
    },
    note: {
      type: String,
      trim: true,
      maxlength: [300, 'Settlement note must be at most 300 characters'],
      default: '',
    },
    status: {
      type: String,
      lowercase: true,
      trim: true,
      enum: {
        values: SETTLEMENT_STATUSES,
        message: `Settlement status must be one of: ${SETTLEMENT_STATUSES.join(', ')}`,
      },
      default: 'completed',
    },
    reversedAt: {
      type: Date,
      default: null,
    },
    reversedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    reversalReason: {
      type: String,
      trim: true,
      maxlength: [300, 'Reversal reason must be at most 300 characters'],
      default: '',
    },
    idempotencyKey: {
      type: String,
      trim: true,
      maxlength: [120, 'Idempotency key must be at most 120 characters'],
      default: null,
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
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

settlementSchema.index({ household: 1, settlementDate: -1, createdAt: -1 });
settlementSchema.index({ household: 1, status: 1 });
settlementSchema.index({ household: 1, payer: 1, receiver: 1, status: 1 });
settlementSchema.index(
  { household: 1, idempotencyKey: 1 },
  {
    unique: true,
    partialFilterExpression: { idempotencyKey: { $type: 'string' } },
  }
);

const Settlement = mongoose.model('Settlement', settlementSchema);

export default Settlement;
