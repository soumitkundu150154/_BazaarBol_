import { Router } from 'express';
import { generateMealPlan } from '../controllers/aiController.js';
import { authenticate } from '../middleware/auth.js';

const router = Router();

router.use(authenticate);

router.post('/generate-meal-plan', generateMealPlan);

export default router;
