import mongoose from 'mongoose';
import Household from '../models/Household.js';
import AppError from '../utils/AppError.js';

export const requireHouseholdMember = async (req, res, next) => {
  try {
    if (!req.user?._id) {
      throw new AppError('Authentication required.', 401);
    }

    const { householdId } = req.params;
    if (!householdId || !mongoose.Types.ObjectId.isValid(householdId)) {
      throw new AppError('Invalid household ID.', 400);
    }

    const household = await Household.findById(householdId)
      .populate('members.user', 'name email')
      .populate('createdBy', 'name email');

    if (!household) {
      throw new AppError('Household not found.', 404);
    }

    const membership = household.members.find((entry) => {
      const memberId = entry.user?._id ? entry.user._id : entry.user;
      return String(memberId) === String(req.user._id);
    });

    if (!membership) {
      throw new AppError('Access denied: you are not a member of this household.', 403);
    }

    req.household = household;
    req.householdMembership = membership;
    next();
  } catch (error) {
    next(error);
  }
};
