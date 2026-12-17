import { Router } from 'express';
import {
  applyBudgetAlternative,
  suggestBudgetAlternatives,
} from '../controllers/budgetAlternativesController.js';
import { aiRateLimiter } from '../middleware/rateLimit.js';

const router = Router({ mergeParams: true });

router.post('/budget-alternatives', aiRateLimiter, suggestBudgetAlternatives);
router.post('/budget-alternatives/apply', applyBudgetAlternative);

export default router;
