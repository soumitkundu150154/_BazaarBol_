import mongoose from 'mongoose';

export const MEAL_TYPES = ['breakfast', 'lunch', 'dinner', 'snacks'];

const mealPlanSchema = new mongoose.Schema(
  {
    household: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Household',
      required: [true, 'Household is required'],
      index: true,
    },
    recipe: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Recipe',
      required: [true, 'Recipe is required'],
    },
    date: {
      type: Date,
      required: [true, 'Meal date is required'],
    },
    mealType: {
      type: String,
      required: [true, 'Meal type is required'],
      lowercase: true,
      trim: true,
      enum: {
        values: MEAL_TYPES,
        message: `Meal type must be one of: ${MEAL_TYPES.join(', ')}`,
      },
    },
    servings: {
      type: Number,
      required: [true, 'Servings is required'],
      min: [1, 'Servings must be at least 1'],
      max: [100, 'Servings cannot exceed 100'],
    },
    notes: {
      type: String,
      trim: true,
      maxlength: [300, 'Notes must be at most 300 characters'],
      default: '',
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

mealPlanSchema.index({ household: 1, date: 1, mealType: 1 });

const MealPlan = mongoose.model('MealPlan', mealPlanSchema);

export default MealPlan;
