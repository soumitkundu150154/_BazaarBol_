import { Router } from 'express';
import {
  createPantryItem,
  deletePantryItem,
  listPantryItems,
  updatePantryItem,
} from '../controllers/pantryController.js';

const router = Router({ mergeParams: true });

router.get('/', listPantryItems);
router.post('/', createPantryItem);
router.patch('/:itemId', updatePantryItem);
router.delete('/:itemId', deletePantryItem);

export default router;
