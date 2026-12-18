import { Router } from 'express';
import {
  createHousehold,
  getHouseholdDetails,
  getHouseholdMembers,
  joinHousehold,
  listMyHouseholds,
  updateHouseholdLocation,
} from '../controllers/householdController.js';
import { authenticate } from '../middleware/auth.js';
import { requireHouseholdMember } from '../middleware/householdAuth.js';
import mealPlanRoutes from './mealPlanRoutes.js';
import pantryRoutes from './pantryRoutes.js';
import groceryRoutes from './groceryRoutes.js';
import priceRoutes from './priceRoutes.js';
import budgetRoutes from './budgetRoutes.js';
import householdAiRoutes from './householdAiRoutes.js';
import expenseRoutes from './expenseRoutes.js';
import settlementRoutes from './settlementRoutes.js';
import balanceRoutes from './balanceRoutes.js';
import cookingRoutes from './cookingRoutes.js';

const router = Router();

router.use(authenticate);

router.get('/', listMyHouseholds);
router.post('/', createHousehold);
router.post('/join', joinHousehold);
router.get('/:householdId', requireHouseholdMember, getHouseholdDetails);
router.patch('/:householdId/location', requireHouseholdMember, updateHouseholdLocation);
router.get('/:householdId/members', requireHouseholdMember, getHouseholdMembers);
router.use('/:householdId/meal-plans', requireHouseholdMember, mealPlanRoutes);
router.use('/:householdId/pantry', requireHouseholdMember, pantryRoutes);
router.use('/:householdId/grocery-list', requireHouseholdMember, groceryRoutes);
router.use('/:householdId/prices', requireHouseholdMember, priceRoutes);
router.use('/:householdId/budgets', requireHouseholdMember, budgetRoutes);
router.use('/:householdId/ai', requireHouseholdMember, householdAiRoutes);
router.use('/:householdId/expenses', requireHouseholdMember, expenseRoutes);
router.use('/:householdId/settlements', requireHouseholdMember, settlementRoutes);
router.use('/:householdId/balances', requireHouseholdMember, balanceRoutes);
router.use('/:householdId/cooking-sessions', requireHouseholdMember, cookingRoutes);

export default router;
