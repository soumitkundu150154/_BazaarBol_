import mongoose from 'mongoose';
import { normalizeIngredientName, normalizeUnit } from '../utils/ingredients.js';
import { PRICE_RELIABILITIES, SUPPORTED_CURRENCIES } from './IngredientPrice.js';

const regionalPriceSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
      maxlength: 100,
    },
    normalizedName: {
      type: String,
      required: true,
      lowercase: true,
      trim: true,
      index: true,
    },
    category: {
      type: String,
      trim: true,
      default: 'general',
    },
    priceAmount: {
      type: Number,
      required: true,
      min: 0,
    },
    basisQuantity: {
      type: Number,
      required: true,
      min: 0.001,
    },
    basisUnit: {
      type: String,
      trim: true,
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
      enum: SUPPORTED_CURRENCIES,
      default: 'INR',
    },
    country: {
      type: String,
      trim: true,
      default: 'India',
    },
    state: {
      type: String,
      trim: true,
      default: '',
    },
    city: {
      type: String,
      trim: true,
      default: 'All-India',
    },
    dataSource: {
      type: String,
      trim: true,
      required: true,
    },
    confidence: {
      type: String,
      lowercase: true,
      trim: true,
      enum: PRICE_RELIABILITIES,
      default: 'medium',
    },
    isEstimate: {
      type: Boolean,
      default: true,
    },
    lastUpdated: {
      type: Date,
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

regionalPriceSchema.index(
  { normalizedName: 1, unitGroup: 1, country: 1, state: 1, city: 1 },
  { unique: true }
);

regionalPriceSchema.pre('validate', function normalizeRegionalFields() {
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

const RegionalPrice = mongoose.model('RegionalPrice', regionalPriceSchema);

export default RegionalPrice;
