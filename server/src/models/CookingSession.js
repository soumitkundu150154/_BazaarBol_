import mongoose from 'mongoose';

export const COOKING_SESSION_STATUSES = ['active', 'completed', 'abandoned'];

const cookingSessionSchema = new mongoose.Schema(
  {
    household: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Household',
      required: [true, 'Household is required'],
      index: true,
    },
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'User is required'],
      index: true,
    },
    recipe: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Recipe',
      required: [true, 'Recipe is required'],
      index: true,
    },
    mealPlan: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'MealPlan',
      default: null,
    },
    servings: {
      type: Number,
      required: [true, 'Servings is required'],
      min: [1, 'Servings must be at least 1'],
      max: [100, 'Servings must be at most 100'],
    },
    totalSteps: {
      type: Number,
      required: [true, 'Total steps count is required'],
      min: [1, 'Recipe must have at least 1 instruction step'],
    },
    currentStepIndex: {
      type: Number,
      required: true,
      min: [0, 'Current step index cannot be negative'],
      default: 0,
    },
    completedSteps: {
      type: [Number],
      default: [],
    },
    status: {
      type: String,
      lowercase: true,
      trim: true,
      enum: {
        values: COOKING_SESSION_STATUSES,
        message: `Cooking session status must be one of: ${COOKING_SESSION_STATUSES.join(', ')}`,
      },
      default: 'active',
    },
    startedAt: {
      type: Date,
      default: Date.now,
    },
    completedAt: {
      type: Date,
      default: null,
    },
    abandonedAt: {
      type: Date,
      default: null,
    },
    lastActivityAt: {
      type: Date,
      default: Date.now,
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

cookingSessionSchema.index({ household: 1, user: 1, status: 1, updatedAt: -1 });
cookingSessionSchema.index({ household: 1, user: 1, recipe: 1, status: 1 });

const CookingSession = mongoose.model('CookingSession', cookingSessionSchema);

export default CookingSession;
