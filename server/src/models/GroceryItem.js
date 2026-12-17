import mongoose from 'mongoose';
import { normalizeIngredientName, normalizeUnit } from '../utils/ingredients.js';

export const GROCERY_STATUSES = ['pending', 'purchased'];

const sourceMealPlanSchema = new mongoose.Schema(
  {
    mealPlan: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'MealPlan',
      required: true,
    },
    recipeName: {
      type: String,
      required: true,
      trim: true,
    },
    date: {
      type: String,
      required: true,
      trim: true,
    },
    mealType: {
      type: String,
      required: true,
      trim: true,
    },
    servings: {
      type: Number,
      required: true,
      min: 1,
    },
    quantity: {
      type: Number,
      required: true,
      min: 0,
    },
    unit: {
      type: String,
      trim: true,
      default: '',
    },
  },
  { _id: false }
);

const groceryItemSchema = new mongoose.Schema(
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
      maxlength: [100, 'Ingredient name must be at most 100 characters'],
    },
    normalizedName: {
      type: String,
      required: true,
      lowercase: true,
      trim: true,
      index: true,
    },
    requiredQuantity: {
      type: Number,
      required: true,
      min: [0, 'Required quantity cannot be negative'],
    },
    availableQuantity: {
      type: Number,
      required: true,
      min: [0, 'Available quantity cannot be negative'],
      default: 0,
    },
    missingQuantity: {
      type: Number,
      required: true,
      min: [0, 'Missing quantity cannot be negative'],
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
    needsManualReview: {
      type: Boolean,
      default: false,
    },
    reviewReason: {
      type: String,
      trim: true,
      maxlength: [300, 'Review reason must be at most 300 characters'],
      default: '',
    },
    sourceMealPlans: {
      type: [sourceMealPlanSchema],
      default: [],
    },
    status: {
      type: String,
      lowercase: true,
      trim: true,
      enum: {
        values: GROCERY_STATUSES,
        message: `Status must be one of: ${GROCERY_STATUSES.join(', ')}`,
      },
      default: 'pending',
    },
    assignedTo: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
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

groceryItemSchema.index({ household: 1, normalizedName: 1, unitGroup: 1 }, { unique: true });
groceryItemSchema.index({ household: 1, status: 1 });

groceryItemSchema.pre('validate', function normalizeGroceryFields() {
  if (this.name) {
    this.normalizedName = normalizeIngredientName(this.name);
  }
  const unitInfo = normalizeUnit(this.unit || '');
  this.normalizedUnit = unitInfo.canonical;
  this.unitGroup = unitInfo.group;
});

const GroceryItem = mongoose.model('GroceryItem', groceryItemSchema);

export default GroceryItem;
