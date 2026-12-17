import { Router } from 'express';
import {
  createSettlement,
  listSettlements,
  reverseSettlement,
} from '../controllers/settlementController.js';

const router = Router({ mergeParams: true });

router.get('/', listSettlements);
router.post('/', createSettlement);
router.post('/:settlementId/reverse', reverseSettlement);

export default router;
