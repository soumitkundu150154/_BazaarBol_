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
} = {}) => {
  const params = new URLSearchParams();
  params.set('page', String(page));
  params.set('limit', String(limit));
  if (search.trim()) params.set('search', search.trim());
  if (category.trim()) params.set('category', category.trim());
  if (cuisine.trim()) params.set('cuisine', cuisine.trim());
  if (dietaryTag.trim()) params.set('dietaryTag', dietaryTag.trim());

  const payload = await apiRequest(`/recipes?${params.toString()}`);
  return payload.data;
};

export const fetchRecipeDetails = async (recipeId, servings) => {
  const query = servings ? `?servings=${encodeURIComponent(servings)}` : '';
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
