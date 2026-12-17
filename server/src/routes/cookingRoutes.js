import { Router } from 'express';
import {
  getCookingSessionById,
  listCookingSessions,
  startCookingSession,
  updateCookingSession,
} from '../controllers/cookingController.js';

const router = Router({ mergeParams: true });

router.get('/', listCookingSessions);
router.post('/', startCookingSession);
router.get('/:sessionId', getCookingSessionById);
router.patch('/:sessionId', updateCookingSession);

export default router;
