import { Router } from 'express';
import {
  deleteHouseholdBudget,
  getHouseholdBudgets,
  upsertHouseholdBudget,
} from '../controllers/budgetController.js';

const router = Router({ mergeParams: true });

router.get('/', getHouseholdBudgets);
router.put('/', upsertHouseholdBudget);
router.post('/', upsertHouseholdBudget);
router.delete('/:periodType', deleteHouseholdBudget);

export default router;
