import { Router } from 'express';
import {
  clearGroceryList,
  deleteGroceryItem,
  generateGroceryList,
  getGroceryList,
  updateGroceryItem,
} from '../controllers/groceryController.js';

const router = Router({ mergeParams: true });

router.get('/', getGroceryList);
router.post('/generate', generateGroceryList);
router.patch('/:itemId', updateGroceryItem);
router.delete('/:itemId', deleteGroceryItem);
router.delete('/', clearGroceryList);

export default router;
