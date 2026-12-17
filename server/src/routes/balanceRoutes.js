import { Router } from 'express';
import { getHouseholdBalances } from '../controllers/expenseController.js';

const router = Router({ mergeParams: true });

router.get('/', getHouseholdBalances);

export default router;
