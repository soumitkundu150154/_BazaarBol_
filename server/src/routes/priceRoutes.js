import { Router } from 'express';
import {
  createIngredientPrice,
  deleteIngredientPrice,
  listIngredientPrices,
  updateIngredientPrice,
} from '../controllers/priceController.js';

const router = Router({ mergeParams: true });

router.get('/', listIngredientPrices);
router.post('/', createIngredientPrice);
router.patch('/:priceId', updateIngredientPrice);
router.delete('/:priceId', deleteIngredientPrice);

export default router;
