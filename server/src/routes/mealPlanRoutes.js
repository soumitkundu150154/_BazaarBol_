import { Router } from 'express';
import {
  createMealPlan,
  deleteMealPlan,
  getWeeklyMealPlans,
  updateMealPlan,
} from '../controllers/mealPlanController.js';

const router = Router({ mergeParams: true });

router.get('/', getWeeklyMealPlans);
router.post('/', createMealPlan);
router.patch('/:mealPlanId', updateMealPlan);
router.delete('/:mealPlanId', deleteMealPlan);

export default router;
