const API_BASE_URL =
  import.meta.env.VITE_API_BASE_URL || 'http://localhost:5000/api';

const TOKEN_STORAGE_KEY = 'bazaarbol_token';

export const getStoredToken = () => {
  try {
    return localStorage.getItem(TOKEN_STORAGE_KEY) || '';
  } catch {
    return '';
  }
};

export const setStoredToken = (token) => {
  try {
    if (token) {
      localStorage.setItem(TOKEN_STORAGE_KEY, token);
    } else {
      localStorage.removeItem(TOKEN_STORAGE_KEY);
    }
  } catch {
    // Ignore storage access errors in restricted environments.
  }
};

const apiRequest = async (path, { method = 'GET', body, token } = {}) => {
  const authToken = token ?? getStoredToken();
  const headers = {};

  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (authToken) {
    headers.Authorization = `Bearer ${authToken}`;
  }

  const response = await fetch(`${API_BASE_URL}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

  const payload = await response.json().catch(() => null);

  if (!response.ok) {
    const error = new Error(
      payload?.message || `Request failed with status ${response.status}`
    );
    error.status = response.status;
    throw error;
  }

  return payload;
};

export const fetchHealthStatus = async () => {
  return apiRequest('/health');
};

export const registerUser = async ({ name, email, password }) => {
  const payload = await apiRequest('/auth/register', {
    method: 'POST',
    body: { name, email, password },
  });
  return payload.data;
};

export const loginUser = async ({ email, password }) => {
  const payload = await apiRequest('/auth/login', {
    method: 'POST',
    body: { email, password },
  });
  return payload.data;
};

export const fetchCurrentUser = async (token) => {
  const payload = await apiRequest('/auth/me', { token });
  return payload.data.user;
};

export const fetchMyHouseholds = async () => {
  const payload = await apiRequest('/households');
  return payload.data.households;
};

export const createHousehold = async ({ name, description }) => {
  const payload = await apiRequest('/households', {
    method: 'POST',
    body: { name, description },
  });
  return payload.data.household;
};

export const joinHousehold = async ({ inviteCode }) => {
  const payload = await apiRequest('/households/join', {
    method: 'POST',
    body: { inviteCode },
  });
  return payload.data.household;
};

export const fetchHouseholdDetails = async (householdId) => {
  const payload = await apiRequest(`/households/${householdId}`);
  return payload.data.household;
};

export const fetchHouseholdMembers = async (householdId) => {
  const payload = await apiRequest(`/households/${householdId}/members`);
  return payload.data;
};

export const fetchRecipes = async ({
  page = 1,
  limit = 12,
  search = '',
  category = '',
  cuisine = '',
  dietaryTag = '',
  householdId = '',
} = {}) => {
  const params = new URLSearchParams();
  params.set('page', String(page));
  params.set('limit', String(limit));
  if (search.trim()) params.set('search', search.trim());
  if (category.trim()) params.set('category', category.trim());
  if (cuisine.trim()) params.set('cuisine', cuisine.trim());
  if (dietaryTag.trim()) params.set('dietaryTag', dietaryTag.trim());
  if (householdId) params.set('householdId', String(householdId));

  const payload = await apiRequest(`/recipes?${params.toString()}`);
  return payload.data;
};

export const fetchRecipeDetails = async (
  recipeId,
  servings,
  householdId = ''
) => {
  const params = new URLSearchParams();
  if (servings) params.set('servings', String(servings));
  if (householdId) params.set('householdId', String(householdId));
  const query = params.toString() ? `?${params.toString()}` : '';
  const payload = await apiRequest(`/recipes/${recipeId}${query}`);
  return payload.data.recipe;
};

export const createRecipe = async (recipeData) => {
  const payload = await apiRequest('/recipes', {
    method: 'POST',
    body: recipeData,
  });
  return payload.data.recipe;
};

export const updateRecipe = async (recipeId, updates) => {
  const payload = await apiRequest(`/recipes/${recipeId}`, {
    method: 'PATCH',
    body: updates,
  });
  return payload.data.recipe;
};

export const deleteRecipe = async (recipeId) => {
  return apiRequest(`/recipes/${recipeId}`, {
    method: 'DELETE',
  });
};

export const fetchWeeklyMealPlans = async (householdId, weekStart) => {
  const query = weekStart ? `?weekStart=${encodeURIComponent(weekStart)}` : '';
  const payload = await apiRequest(`/households/${householdId}/meal-plans${query}`);
  return payload.data;
};

export const createMealPlan = async (householdId, mealData) => {
  const payload = await apiRequest(`/households/${householdId}/meal-plans`, {
    method: 'POST',
    body: mealData,
  });
  return payload.data.mealPlan;
};

export const updateMealPlan = async (householdId, mealPlanId, updates) => {
  const payload = await apiRequest(
    `/households/${householdId}/meal-plans/${mealPlanId}`,
    {
      method: 'PATCH',
      body: updates,
    }
  );
  return payload.data.mealPlan;
};

export const deleteMealPlan = async (householdId, mealPlanId) => {
  return apiRequest(`/households/${householdId}/meal-plans/${mealPlanId}`, {
    method: 'DELETE',
  });
};

export const generateAiMealPlan = async (input) => {
  const payload = await apiRequest('/ai/generate-meal-plan', {
    method: 'POST',
    body: input,
  });
  return payload.data;
};

export const saveGeneratedMealToHousehold = async (
  householdId,
  { recipe, date, mealType, servings, notes }
) => {
  const payload = await apiRequest(
    `/households/${householdId}/meal-plans/save-recipe`,
    {
      method: 'POST',
      body: { recipe, date, mealType, servings, notes },
    }
  );
  return payload.data;
};

export const fetchPantryItems = async (
  householdId,
  { search = '', category = '' } = {}
) => {
  const params = new URLSearchParams();
  if (search.trim()) params.set('search', search.trim());
  if (category.trim()) params.set('category', category.trim());
  const query = params.toString() ? `?${params.toString()}` : '';
  const payload = await apiRequest(`/households/${householdId}/pantry${query}`);
  return payload.data.items;
};

export const createPantryItem = async (householdId, itemData) => {
  const payload = await apiRequest(`/households/${householdId}/pantry`, {
    method: 'POST',
    body: itemData,
  });
  return payload.data;
};

export const updatePantryItem = async (householdId, itemId, updates) => {
  const payload = await apiRequest(`/households/${householdId}/pantry/${itemId}`, {
    method: 'PATCH',
    body: updates,
  });
  return payload.data.item;
};

export const deletePantryItem = async (householdId, itemId) => {
  return apiRequest(`/households/${householdId}/pantry/${itemId}`, {
    method: 'DELETE',
  });
};

export const fetchGroceryList = async (householdId) => {
  const payload = await apiRequest(`/households/${householdId}/grocery-list`);
  return payload.data;
};

export const generateGroceryList = async (
  householdId,
  { mealPlanIds, weekStart } = {}
) => {
  const body = {};
  if (Array.isArray(mealPlanIds)) body.mealPlanIds = mealPlanIds;
  if (weekStart) body.weekStart = weekStart;
  const payload = await apiRequest(
    `/households/${householdId}/grocery-list/generate`,
    {
      method: 'POST',
      body,
    }
  );
  return payload.data;
};

export const updateGroceryItem = async (householdId, itemId, updates) => {
  const payload = await apiRequest(
    `/households/${householdId}/grocery-list/${itemId}`,
    {
      method: 'PATCH',
      body: updates,
    }
  );
  return payload.data.item;
};

export const deleteGroceryItem = async (householdId, itemId) => {
  return apiRequest(`/households/${householdId}/grocery-list/${itemId}`, {
    method: 'DELETE',
  });
};

export const clearGroceryList = async (householdId, status = '') => {
  const query = status ? `?status=${encodeURIComponent(status)}` : '';
  return apiRequest(`/households/${householdId}/grocery-list${query}`, {
    method: 'DELETE',
  });
};

export const fetchIngredientPrices = async (householdId, { search = '' } = {}) => {
  const query = search.trim()
    ? `?search=${encodeURIComponent(search.trim())}`
    : '';
  const payload = await apiRequest(`/households/${householdId}/prices${query}`);
  return payload.data.prices;
};

export const fetchHouseholdPriceCatalog = async (
  householdId,
  { search = '' } = {}
) => {
  const query = search.trim()
    ? `?search=${encodeURIComponent(search.trim())}`
    : '';
  const payload = await apiRequest(`/households/${householdId}/prices${query}`);
  return payload.data;
};

export const refreshHouseholdPrices = async (householdId) => {
  const payload = await apiRequest(`/households/${householdId}/prices/refresh`, {
    method: 'POST',
  });
  return payload.data;
};

export const restoreAutomaticPrice = async (householdId, priceId) => {
  const payload = await apiRequest(
    `/households/${householdId}/prices/${priceId}/restore`,
    {
      method: 'POST',
    }
  );
  return payload.data;
};

export const updateHouseholdLocation = async (householdId, locationData) => {
  const payload = await apiRequest(`/households/${householdId}/location`, {
    method: 'PATCH',
    body: locationData,
  });
  return payload.data;
};

export const createIngredientPrice = async (householdId, priceData) => {
  const payload = await apiRequest(`/households/${householdId}/prices`, {
    method: 'POST',
    body: priceData,
  });
  return payload.data.price;
};

export const updateIngredientPrice = async (householdId, priceId, updates) => {
  const payload = await apiRequest(`/households/${householdId}/prices/${priceId}`, {
    method: 'PATCH',
    body: updates,
  });
  return payload.data.price;
};

export const deleteIngredientPrice = async (householdId, priceId) => {
  return apiRequest(`/households/${householdId}/prices/${priceId}`, {
    method: 'DELETE',
  });
};

export const fetchHouseholdBudgets = async (householdId) => {
  const payload = await apiRequest(`/households/${householdId}/budgets`);
  return payload.data;
};

export const upsertHouseholdBudget = async (householdId, budgetData) => {
  const payload = await apiRequest(`/households/${householdId}/budgets`, {
    method: 'PUT',
    body: budgetData,
  });
  return payload.data;
};

export const deleteHouseholdBudget = async (householdId, periodType) => {
  const payload = await apiRequest(
    `/households/${householdId}/budgets/${encodeURIComponent(periodType)}`,
    {
      method: 'DELETE',
    }
  );
  return payload.data;
};

export const suggestBudgetAlternatives = async (householdId, body) => {
  const payload = await apiRequest(
    `/households/${householdId}/ai/budget-alternatives`,
    {
      method: 'POST',
      body,
    }
  );
  return payload.data;
};

export const applyBudgetAlternative = async (householdId, body) => {
  const payload = await apiRequest(
    `/households/${householdId}/ai/budget-alternatives/apply`,
    {
      method: 'POST',
      body,
    }
  );
  return payload.data;
};

export const estimatePlanCost = async (householdId, { recipe, alternatives = [] }) => {
  const payload = await apiRequest(
    `/households/${householdId}/ai/estimate-plan-cost`,
    {
      method: 'POST',
      body: { recipe, alternatives },
    }
  );
  return payload.data;
};

export const fetchHouseholdExpenses = async (
  householdId,
  { currency = '', paidBy = '' } = {}
) => {
  const params = new URLSearchParams();
  if (currency) params.set('currency', currency);
  if (paidBy) params.set('paidBy', paidBy);
  const qs = params.toString() ? `?${params.toString()}` : '';
  const payload = await apiRequest(`/households/${householdId}/expenses${qs}`);
  return payload.data;
};

export const createHouseholdExpense = async (householdId, expenseData) => {
  const payload = await apiRequest(`/households/${householdId}/expenses`, {
    method: 'POST',
    body: expenseData,
  });
  return payload.data;
};

export const updateHouseholdExpense = async (
  householdId,
  expenseId,
  updates
) => {
  const payload = await apiRequest(
    `/households/${householdId}/expenses/${expenseId}`,
    {
      method: 'PATCH',
      body: updates,
    }
  );
  return payload.data;
};

export const deleteHouseholdExpense = async (householdId, expenseId) => {
  const payload = await apiRequest(
    `/households/${householdId}/expenses/${expenseId}`,
    {
      method: 'DELETE',
    }
  );
  return payload.data;
};

export const fetchHouseholdSettlements = async (householdId) => {
  const payload = await apiRequest(`/households/${householdId}/settlements`);
  return payload.data;
};

export const createHouseholdSettlement = async (
  householdId,
  settlementData
) => {
  const payload = await apiRequest(`/households/${householdId}/settlements`, {
    method: 'POST',
    body: settlementData,
  });
  return payload.data;
};

export const reverseHouseholdSettlement = async (
  householdId,
  settlementId,
  reason = ''
) => {
  const payload = await apiRequest(
    `/households/${householdId}/settlements/${settlementId}/reverse`,
    {
      method: 'POST',
      body: { reason },
    }
  );
  return payload.data;
};

export const fetchHouseholdBalances = async (householdId) => {
  const payload = await apiRequest(`/households/${householdId}/balances`);
  return payload.data;
};

export const fetchCookingSessions = async (
  householdId,
  { status = '', recipeId = '' } = {}
) => {
  const params = new URLSearchParams();
  if (status) params.set('status', status);
  if (recipeId) params.set('recipeId', recipeId);
  const qs = params.toString() ? `?${params.toString()}` : '';
  const payload = await apiRequest(
    `/households/${householdId}/cooking-sessions${qs}`
  );
  return payload.data.sessions;
};

export const startCookingSession = async (
  householdId,
  { recipeId, mealPlanId = null, servings, restart = false }
) => {
  const payload = await apiRequest(
    `/households/${householdId}/cooking-sessions`,
    {
      method: 'POST',
      body: {
        recipeId,
        ...(mealPlanId ? { mealPlanId } : {}),
        ...(servings !== undefined ? { servings } : {}),
        restart,
      },
    }
  );
  return payload.data;
};

export const fetchCookingSessionById = async (householdId, sessionId) => {
  const payload = await apiRequest(
    `/households/${householdId}/cooking-sessions/${sessionId}`
  );
  return payload.data.session;
};

export const updateCookingSession = async (
  householdId,
  sessionId,
  updates
) => {
  const payload = await apiRequest(
    `/households/${householdId}/cooking-sessions/${sessionId}`,
    {
      method: 'PATCH',
      body: updates,
    }
  );
  return payload.data.session;
};
