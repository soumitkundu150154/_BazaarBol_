import { Router } from 'express';
import {
  createHousehold,
  getHouseholdDetails,
  getHouseholdMembers,
  joinHousehold,
  listMyHouseholds,
} from '../controllers/householdController.js';
import { authenticate } from '../middleware/auth.js';
import { requireHouseholdMember } from '../middleware/householdAuth.js';
import mealPlanRoutes from './mealPlanRoutes.js';
import pantryRoutes from './pantryRoutes.js';
import groceryRoutes from './groceryRoutes.js';

const router = Router();

router.use(authenticate);

router.get('/', listMyHouseholds);
router.post('/', createHousehold);
router.post('/join', joinHousehold);
router.get('/:householdId', requireHouseholdMember, getHouseholdDetails);
router.get('/:householdId/members', requireHouseholdMember, getHouseholdMembers);
router.use('/:householdId/meal-plans', requireHouseholdMember, mealPlanRoutes);
router.use('/:householdId/pantry', requireHouseholdMember, pantryRoutes);
router.use('/:householdId/grocery-list', requireHouseholdMember, groceryRoutes);

export default router;
