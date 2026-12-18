import mongoose from 'mongoose';
import { SUPPORTED_CURRENCIES } from './IngredientPrice.js';

const householdMemberSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    role: {
      type: String,
      enum: ['owner', 'member'],
      default: 'member',
    },
    joinedAt: {
      type: Date,
      default: Date.now,
    },
  },
  { _id: false }
);

const householdSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, 'Household name is required'],
      trim: true,
      minlength: [2, 'Household name must be at least 2 characters'],
      maxlength: [100, 'Household name must be at most 100 characters'],
    },
    description: {
      type: String,
      trim: true,
      maxlength: [300, 'Description must be at most 300 characters'],
      default: '',
    },
    inviteCode: {
      type: String,
      required: true,
      unique: true,
      uppercase: true,
      trim: true,
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    members: {
      type: [householdMemberSchema],
      default: [],
    },
    pricingLocation: {
      country: {
        type: String,
        trim: true,
        maxlength: [80, 'Country must be at most 80 characters'],
        default: 'India',
      },
      state: {
        type: String,
        trim: true,
        maxlength: [80, 'State must be at most 80 characters'],
        default: '',
      },
      city: {
        type: String,
        trim: true,
        maxlength: [80, 'City must be at most 80 characters'],
        default: '',
      },
      pincode: {
        type: String,
        trim: true,
        maxlength: [20, 'PIN code must be at most 20 characters'],
        default: '',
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

householdSchema.index({ 'members.user': 1 });

householdSchema.methods.hasMember = function hasMember(userId) {
  const targetId = String(userId);
  return this.members.some((entry) => {
    const memberId = entry.user?._id ? entry.user._id : entry.user;
    return String(memberId) === targetId;
  });
};

const Household = mongoose.model('Household', householdSchema);

export default Household;
