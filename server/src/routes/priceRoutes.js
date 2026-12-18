import { Router } from 'express';
import {
  createIngredientPrice,
  deleteIngredientPrice,
  listIngredientPrices,
  refreshHouseholdPrices,
  restoreAutomaticPrice,
  updateIngredientPrice,
} from '../controllers/priceController.js';

const router = Router({ mergeParams: true });

router.get('/', listIngredientPrices);
router.post('/', createIngredientPrice);
router.post('/refresh', refreshHouseholdPrices);
router.patch('/:priceId', updateIngredientPrice);
router.post('/:priceId/restore', restoreAutomaticPrice);
router.delete('/:priceId', deleteIngredientPrice);

export default router;
