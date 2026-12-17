import { Router } from 'express';
import {
  createRecipe,
  deleteRecipe,
  getRecipeById,
  listRecipes,
  updateRecipe,
} from '../controllers/recipeController.js';
import { authenticate } from '../middleware/auth.js';

const router = Router();

router.use(authenticate);

router.get('/', listRecipes);
router.post('/', createRecipe);
router.get('/:recipeId', getRecipeById);
router.patch('/:recipeId', updateRecipe);
router.put('/:recipeId', updateRecipe);
router.delete('/:recipeId', deleteRecipe);

export default router;
