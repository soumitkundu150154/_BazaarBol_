import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider } from './context/AuthContext';
import ProtectedRoute from './components/ProtectedRoute';
import LoginPage from './pages/LoginPage';
import RegisterPage from './pages/RegisterPage';
import HouseholdsPage from './pages/HouseholdsPage';
import HouseholdDetailsPage from './pages/HouseholdDetailsPage';
import RecipesPage from './pages/RecipesPage';
import RecipeDetailsPage from './pages/RecipeDetailsPage';
import MealPlannerPage from './pages/MealPlannerPage';
import AiMealPlannerPage from './pages/AiMealPlannerPage';
import PantryPage from './pages/PantryPage';
import GroceryListPage from './pages/GroceryListPage';
import ExpensesPage from './pages/ExpensesPage';
import CookingModePage from './pages/CookingModePage';

function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/register" element={<RegisterPage />} />

          <Route element={<ProtectedRoute />}>
            <Route path="/planner" element={<AiMealPlannerPage />} />
            <Route path="/households" element={<HouseholdsPage />} />
            <Route
              path="/households/:householdId"
              element={<HouseholdDetailsPage />}
            />
            <Route
              path="/households/:householdId/meal-plan"
              element={<MealPlannerPage />}
            />
            <Route
              path="/households/:householdId/pantry"
              element={<PantryPage />}
            />
            <Route
              path="/households/:householdId/grocery-list"
              element={<GroceryListPage />}
            />
            <Route
              path="/households/:householdId/expenses"
              element={<ExpensesPage />}
            />
            <Route
              path="/households/:householdId/cook/:sessionId"
              element={<CookingModePage />}
            />
            <Route path="/recipes" element={<RecipesPage />} />
            <Route path="/recipes/:recipeId" element={<RecipeDetailsPage />} />
          </Route>

          <Route path="*" element={<Navigate to="/planner" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}

export default App;
