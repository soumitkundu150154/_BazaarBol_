import { Router } from 'express';
import healthRoutes from './healthRoutes.js';
import authRoutes from './authRoutes.js';
import householdRoutes from './householdRoutes.js';
import recipeRoutes from './recipeRoutes.js';
import aiRoutes from './aiRoutes.js';

const router = Router();

router.use('/health', healthRoutes);
router.use('/auth', authRoutes);
router.use('/households', householdRoutes);
router.use('/recipes', recipeRoutes);
router.use('/ai', aiRoutes);

export default router;
