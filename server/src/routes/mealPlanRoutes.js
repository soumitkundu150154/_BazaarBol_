import { Router } from 'express';
import {
  createMealPlan,
  deleteMealPlan,
  getWeeklyMealPlans,
  saveRecipeToHouseholdMealPlan,
  updateMealPlan,
} from '../controllers/mealPlanController.js';

const router = Router({ mergeParams: true });

router.get('/', getWeeklyMealPlans);
router.post('/', createMealPlan);
router.post('/save-recipe', saveRecipeToHouseholdMealPlan);
router.patch('/:mealPlanId', updateMealPlan);
router.delete('/:mealPlanId', deleteMealPlan);

export default router;
