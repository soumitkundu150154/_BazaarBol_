import { Router } from 'express';
import { estimateMealPlanCost } from '../controllers/aiController.js';
import {
  applyBudgetAlternative,
  suggestBudgetAlternatives,
} from '../controllers/budgetAlternativesController.js';
import { aiRateLimiter } from '../middleware/rateLimit.js';

const router = Router({ mergeParams: true });

router.post('/estimate-plan-cost', estimateMealPlanCost);
router.post('/budget-alternatives', aiRateLimiter, suggestBudgetAlternatives);
router.post('/budget-alternatives/apply', applyBudgetAlternative);

export default router;
