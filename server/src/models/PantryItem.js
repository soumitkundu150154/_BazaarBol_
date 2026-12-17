import mongoose from 'mongoose';
import {
  normalizeIngredientName,
  normalizeUnit,
  PANTRY_CATEGORIES,
} from '../utils/ingredients.js';

const pantryItemSchema = new mongoose.Schema(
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
    quantity: {
      type: Number,
      required: [true, 'Quantity is required'],
      min: [0, 'Quantity cannot be negative'],
      max: [1000000, 'Quantity is too large'],
    },
    unit: {
      type: String,
      trim: true,
      maxlength: [40, 'Unit must be at most 40 characters'],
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
    category: {
      type: String,
      lowercase: true,
      trim: true,
      enum: {
        values: PANTRY_CATEGORIES,
        message: `Category must be one of: ${PANTRY_CATEGORIES.join(', ')}`,
      },
      default: 'other',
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

pantryItemSchema.index({ household: 1, normalizedName: 1, unitGroup: 1 }, { unique: true });

pantryItemSchema.pre('validate', function normalizePantryFields() {
  if (this.name) {
    this.normalizedName = normalizeIngredientName(this.name);
  }
  const unitInfo = normalizeUnit(this.unit || '');
  this.normalizedUnit = unitInfo.canonical;
  this.unitGroup = unitInfo.group;
});

const PantryItem = mongoose.model('PantryItem', pantryItemSchema);

export default PantryItem;
