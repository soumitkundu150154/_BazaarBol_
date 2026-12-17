import { Router } from 'express';
import { generateMealPlan } from '../controllers/aiController.js';
import { authenticate } from '../middleware/auth.js';
import { aiRateLimiter } from '../middleware/rateLimit.js';

const router = Router();

router.use(authenticate);

router.post('/generate-meal-plan', aiRateLimiter, generateMealPlan);

export default router;
