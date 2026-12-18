import mongoose from 'mongoose';
import { normalizeIngredientName, normalizeUnit } from '../utils/ingredients.js';

export const SUPPORTED_CURRENCIES = ['INR', 'USD', 'EUR', 'GBP', 'BDT'];
export const PRICE_TYPES = [
  'manual_override',
  'live_market',
  'regional_estimate',
  'fallback_estimate',
];
export const PRICE_RELIABILITIES = ['high', 'medium', 'low'];

const previousAutomaticSnapshotSchema = new mongoose.Schema(
  {
    priceAmount: Number,
    basisQuantity: Number,
    basisUnit: String,
    normalizedUnit: String,
    unitGroup: String,
    currency: String,
    source: String,
    priceType: String,
    reliability: String,
    productName: String,
    retailer: String,
    productUrl: String,
    locationKey: String,
    fetchedAt: Date,
    expiresAt: Date,
  },
  { _id: false }
);

const ingredientPriceSchema = new mongoose.Schema(
  {
    household: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Household',
      required: [true, 'Household is required'],
      index: true,
    },
    name: {
      type: String,
      required: [true, 'Ingredient name is required'],
      trim: true,
      minlength: [1, 'Ingredient name is required'],
      maxlength: [100, 'Ingredient name must be at most 100 characters'],
    },
    normalizedName: {
      type: String,
      required: true,
      lowercase: true,
      trim: true,
      index: true,
    },
    priceAmount: {
      type: Number,
      required: [true, 'Price amount is required'],
      min: [0, 'Price amount cannot be negative'],
      max: [10000000, 'Price amount is too large'],
    },
    basisQuantity: {
      type: Number,
      required: [true, 'Price basis quantity is required'],
      min: [0.001, 'Price basis quantity must be greater than zero'],
      max: [100000, 'Price basis quantity is too large'],
    },
    basisUnit: {
      type: String,
      trim: true,
      maxlength: [40, 'Basis unit must be at most 40 characters'],
      default: '',
    },
    normalizedUnit: {
      type: String,
      trim: true,
      lowercase: true,
      default: '',
    },
    unitGroup: {
      type: String,
      trim: true,
      default: 'unitless',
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
    source: {
      type: String,
      trim: true,
      maxlength: [100, 'Price source must be at most 100 characters'],
      default: 'user-entered',
    },
    priceType: {
      type: String,
      lowercase: true,
      trim: true,
      enum: {
        values: PRICE_TYPES,
        message: `Price type must be one of: ${PRICE_TYPES.join(', ')}`,
      },
      default: 'manual_override',
    },
    isManualOverride: {
      type: Boolean,
      default: true,
    },
    reliability: {
      type: String,
      lowercase: true,
      trim: true,
      enum: {
        values: PRICE_RELIABILITIES,
        message: `Reliability must be one of: ${PRICE_RELIABILITIES.join(', ')}`,
      },
      default: 'high',
    },
    productName: {
      type: String,
      trim: true,
      maxlength: [200, 'Product name must be at most 200 characters'],
      default: '',
    },
    retailer: {
      type: String,
      trim: true,
      maxlength: [100, 'Retailer must be at most 100 characters'],
      default: '',
    },
    productUrl: {
      type: String,
      trim: true,
      maxlength: [500, 'Product URL must be at most 500 characters'],
      default: '',
    },
    locationKey: {
      type: String,
      trim: true,
      lowercase: true,
      maxlength: [200, 'Location key must be at most 200 characters'],
      default: '',
    },
    fetchedAt: {
      type: Date,
      default: null,
    },
    expiresAt: {
      type: Date,
      default: null,
    },
    lastAutomaticPrice: {
      type: previousAutomaticSnapshotSchema,
      default: null,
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

ingredientPriceSchema.index(
  { household: 1, normalizedName: 1, unitGroup: 1 },
  { unique: true }
);

ingredientPriceSchema.pre('validate', function normalizePriceFields() {
  if (this.name) {
    this.normalizedName = normalizeIngredientName(this.name);
  }
  const unitInfo = normalizeUnit(this.basisUnit || '');
  this.normalizedUnit = unitInfo.canonical;
  this.unitGroup = unitInfo.group;
  if (this.currency) {
    this.currency = this.currency.trim().toUpperCase();
  }
});

const IngredientPrice = mongoose.model('IngredientPrice', ingredientPriceSchema);

export default IngredientPrice;
