import mongoose from 'mongoose';

export const RECIPE_CATEGORIES = [
  'breakfast',
  'lunch',
  'dinner',
  'snacks',
  'dessert',
  'beverage',
  'other',
];

const ingredientSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, 'Ingredient name is required'],
      trim: true,
      maxlength: [100, 'Ingredient name must be at most 100 characters'],
    },
    quantity: {
      type: Number,
      required: [true, 'Ingredient quantity is required'],
      min: [0, 'Ingredient quantity must be non-negative'],
    },
    unit: {
      type: String,
      trim: true,
      maxlength: [40, 'Ingredient unit must be at most 40 characters'],
      default: '',
    },
  },
  { _id: false }
);

const recipeSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, 'Recipe name is required'],
      trim: true,
      minlength: [2, 'Recipe name must be at least 2 characters'],
      maxlength: [120, 'Recipe name must be at most 120 characters'],
    },
    description: {
      type: String,
      trim: true,
      maxlength: [1000, 'Description must be at most 1000 characters'],
      default: '',
    },
    category: {
      type: String,
      required: [true, 'Category is required'],
      lowercase: true,
      trim: true,
      enum: {
        values: RECIPE_CATEGORIES,
        message: `Category must be one of: ${RECIPE_CATEGORIES.join(', ')}`,
      },
    },
    cuisine: {
      type: String,
      trim: true,
      maxlength: [60, 'Cuisine must be at most 60 characters'],
      default: 'General',
    },
    ingredients: {
      type: [ingredientSchema],
      validate: {
        validator: (items) => Array.isArray(items) && items.length > 0,
        message: 'At least one ingredient is required',
      },
    },
    instructions: {
      type: [String],
      validate: {
        validator: (steps) =>
          Array.isArray(steps) &&
          steps.length > 0 &&
          steps.every((step) => typeof step === 'string' && step.trim().length > 0),
        message: 'At least one instruction step is required',
      },
    },
    preparationTime: {
      type: Number,
      required: [true, 'Preparation time is required'],
      min: [0, 'Preparation time cannot be negative'],
      max: [1440, 'Preparation time cannot exceed 1440 minutes'],
    },
    cookingTime: {
      type: Number,
      required: [true, 'Cooking time is required'],
      min: [0, 'Cooking time cannot be negative'],
      max: [1440, 'Cooking time cannot exceed 1440 minutes'],
    },
    servings: {
      type: Number,
      required: [true, 'Servings is required'],
      min: [1, 'Servings must be at least 1'],
      max: [100, 'Servings cannot exceed 100'],
    },
    dietaryTags: {
      type: [String],
      default: [],
    },
    image: {
      type: String,
      trim: true,
      maxlength: [500, 'Image URL must be at most 500 characters'],
      default: '',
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

recipeSchema.index({ name: 1, category: 1, cuisine: 1 });
recipeSchema.index({ dietaryTags: 1 });

const Recipe = mongoose.model('Recipe', recipeSchema);

export default Recipe;
