import Household from '../models/Household.js';
import AppError from '../utils/AppError.js';
import { generateInviteCode } from '../utils/inviteCode.js';
import {
  validateCreateHouseholdInput,
  validateJoinHouseholdInput,
} from '../utils/validators.js';

const MAX_INVITE_CODE_ATTEMPTS = 5;

const sanitizePersonRef = (person) => {
  if (!person) {
    return null;
  }
  if (typeof person === 'object' && person._id) {
    return {
      id: String(person._id),
      name: person.name,
      email: person.email,
    };
  }
  return { id: String(person) };
};

export const sanitizeMembers = (members = []) =>
  members.map((entry) => {
    const userInfo = sanitizePersonRef(entry.user);
    return {
      id: userInfo?.id,
      name: userInfo?.name,
      email: userInfo?.email,
      role: entry.role,
      joinedAt: entry.joinedAt,
    };
  });

export const sanitizeHousehold = (household) => ({
  id: String(household._id || household.id),
  name: household.name,
  description: household.description || '',
  inviteCode: household.inviteCode,
  createdBy: sanitizePersonRef(household.createdBy),
  members: sanitizeMembers(household.members),
  memberCount: Array.isArray(household.members) ? household.members.length : 0,
  createdAt: household.createdAt,
  updatedAt: household.updatedAt,
});

const generateUniqueInviteCode = async () => {
  for (let attempt = 0; attempt < MAX_INVITE_CODE_ATTEMPTS; attempt += 1) {
    const candidate = generateInviteCode();
    const existing = await Household.findOne({ inviteCode: candidate }).select('_id');
    if (!existing) {
      return candidate;
    }
  }
  throw new AppError('Unable to generate a unique invite code. Please try again.', 500);
};

export const createHousehold = async (req, res, next) => {
  try {
    const { name, description } = validateCreateHouseholdInput(req.body);
    const inviteCode = await generateUniqueInviteCode();

    const created = await Household.create({
      name,
      description,
      inviteCode,
      createdBy: req.user._id,
      members: [
        {
          user: req.user._id,
          role: 'owner',
        },
      ],
    });

    const household = await Household.findById(created._id)
      .populate('members.user', 'name email')
      .populate('createdBy', 'name email');

    res.status(201).json({
      status: 'ok',
      data: {
        household: sanitizeHousehold(household || created),
      },
    });
  } catch (error) {
    next(error);
  }
};

export const joinHousehold = async (req, res, next) => {
  try {
    const { inviteCode } = validateJoinHouseholdInput(req.body);

    const existing = await Household.findOne({ inviteCode });
    if (!existing) {
      throw new AppError('No household found for the provided invite code.', 404);
    }

    const alreadyMember = existing.members.some((entry) => {
      const memberId = entry.user?._id ? entry.user._id : entry.user;
      return String(memberId) === String(req.user._id);
    });

    if (alreadyMember) {
      throw new AppError('You are already a member of this household.', 409);
    }

    const updated = await Household.findOneAndUpdate(
      {
        _id: existing._id,
        'members.user': { $ne: req.user._id },
      },
      {
        $push: {
          members: {
            user: req.user._id,
            role: 'member',
            joinedAt: new Date(),
          },
        },
      },
      { new: true }
    )
      .populate('members.user', 'name email')
      .populate('createdBy', 'name email');

    if (!updated) {
      throw new AppError('You are already a member of this household.', 409);
    }

    res.status(200).json({
      status: 'ok',
      data: {
        household: sanitizeHousehold(updated),
      },
    });
  } catch (error) {
    next(error);
  }
};

export const listMyHouseholds = async (req, res, next) => {
  try {
    const households = await Household.find({ 'members.user': req.user._id })
      .populate('members.user', 'name email')
      .populate('createdBy', 'name email')
      .sort({ createdAt: -1 });

    res.status(200).json({
      status: 'ok',
      data: {
        households: households.map(sanitizeHousehold),
      },
    });
  } catch (error) {
    next(error);
  }
};

export const getHouseholdDetails = async (req, res, next) => {
  try {
    res.status(200).json({
      status: 'ok',
      data: {
        household: sanitizeHousehold(req.household),
      },
    });
  } catch (error) {
    next(error);
  }
};

export const getHouseholdMembers = async (req, res, next) => {
  try {
    res.status(200).json({
      status: 'ok',
      data: {
        householdId: String(req.household._id),
        householdName: req.household.name,
        members: sanitizeMembers(req.household.members),
      },
    });
  } catch (error) {
    next(error);
  }
};
