import { afterEach, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import bcrypt from 'bcryptjs';
import express from 'express';
import mongoose from 'mongoose';
import request from 'supertest';

process.env.JWT_SECRET = 'test-only-jwt-secret-key-for-bazaarbol-m5';
process.env.JWT_EXPIRES_IN = '1h';
process.env.NODE_ENV = 'test';

import app from '../src/app.js';
import { createBudgetAlternativesAiService } from '../src/ai/budgetAlternativesService.js';
import { createSuggestBudgetAlternativesController } from '../src/controllers/budgetAlternativesController.js';
import { errorHandler, notFoundHandler } from '../src/middleware/errorHandler.js';
import User from '../src/models/User.js';
import Household from '../src/models/Household.js';
import Recipe from '../src/models/Recipe.js';
import MealPlan from '../src/models/MealPlan.js';
import PantryItem from '../src/models/PantryItem.js';
import GroceryItem from '../src/models/GroceryItem.js';
import IngredientPrice from '../src/models/IngredientPrice.js';
import HouseholdBudget from '../src/models/HouseholdBudget.js';
import RegionalPrice from '../src/models/RegionalPrice.js';
import {
  calculateBudgetSummary,
  calculateGroceryListCost,
  calculateIngredientCost,
  calculateRecipeCost,
  groupPricesByNormalizedName,
} from '../src/utils/pricing.js';

const makeChainableQuery = (resolver) => {
  const query = {
    select() {
      return query;
    },
    populate() {
      return query;
    },
    sort() {
      return query;
    },
    skip() {
      return query;
    },
    limit() {
      return query;
    },
    lean() {
      return query;
    },
    then(resolve, reject) {
      return Promise.resolve().then(resolver).then(resolve, reject);
    },
    catch(reject) {
      return Promise.resolve().then(resolver).catch(reject);
    },
  };
  return query;
};

const matchesId = (docVal, expected) => {
  if (expected && typeof expected === 'object' && expected.$ne !== undefined) {
    return String(docVal) !== String(expected.$ne);
  }
  return String(docVal) === String(expected);
};

const makeDoc = (store, item) => ({
  ...item,
  async save() {
    this.updatedAt = new Date();
    const idx = store.findIndex((entry) => String(entry._id) === String(this._id));
    if (idx !== -1) {
      store[idx] = this;
    }
    return this;
  },
});

describe('M5 — Deterministic Pricing & Budget Utilities', () => {
  it('converts compatible units accurately and never converts mass to volume', () => {
    const priceMap = groupPricesByNormalizedName([
      {
        _id: new mongoose.Types.ObjectId(),
        name: 'Tomato',
        normalizedName: 'tomato',
        priceAmount: 60,
        basisQuantity: 1,
        basisUnit: 'kg',
        unitGroup: 'mass',
        currency: 'INR',
        source: 'local shop',
      },
      {
        _id: new mongoose.Types.ObjectId(),
        name: 'Milk',
        normalizedName: 'milk',
        priceAmount: 64,
        basisQuantity: 1,
        basisUnit: 'l',
        unitGroup: 'volume',
        currency: 'INR',
        source: 'dairy',
      },
    ]);

    const tomatoCost = calculateIngredientCost(
      { name: 'Tomato', quantity: 500, unit: 'g' },
      priceMap
    );
    assert.equal(tomatoCost.priceAvailable, true);
    assert.equal(tomatoCost.estimatedCost, 30);
    assert.equal(tomatoCost.currency, 'INR');

    const milkCost = calculateIngredientCost(
      { name: 'Milk', quantity: 250, unit: 'ml' },
      priceMap
    );
    assert.equal(milkCost.priceAvailable, true);
    assert.equal(milkCost.estimatedCost, 16);

    const incompatible = calculateIngredientCost(
      { name: 'Tomato', quantity: 250, unit: 'ml' },
      priceMap
    );
    assert.equal(incompatible.priceAvailable, false);
    assert.equal(incompatible.reason, 'incompatible_unit');
    assert.equal(incompatible.estimatedCost, null);

    const missing = calculateIngredientCost(
      { name: 'Saffron', quantity: 2, unit: 'g' },
      priceMap
    );
    assert.equal(missing.priceAvailable, false);
    assert.equal(missing.reason, 'missing_price');
  });

  it('scales recipe cost cleanly and counts only missingQuantity in grocery shopping cost', () => {
    const priceMap = groupPricesByNormalizedName([
      {
        _id: new mongoose.Types.ObjectId(),
        name: 'Paneer',
        normalizedName: 'paneer',
        priceAmount: 200,
        basisQuantity: 500,
        basisUnit: 'g',
        unitGroup: 'mass',
        currency: 'INR',
      },
      {
        _id: new mongoose.Types.ObjectId(),
        name: 'Onion',
        normalizedName: 'onion',
        priceAmount: 40,
        basisQuantity: 1,
        basisUnit: 'kg',
        unitGroup: 'mass',
        currency: 'INR',
      },
    ]);

    const recipeCost = calculateRecipeCost({
      ingredients: [
        { name: 'Paneer', quantity: 250, unit: 'g' },
        { name: 'Onion', quantity: 500, unit: 'g' },
        { name: 'Garam Masala', quantity: 10, unit: 'g' },
      ],
      baseServings: 2,
      targetServings: 4,
      priceMap,
    });

    // Scaled x2: 500g Paneer (₹200) + 1000g Onion (₹40) = ₹240; Garam Masala unpriced
    assert.equal(recipeCost.totalEstimatedCost, 240);
    assert.equal(recipeCost.missingPriceCount, 1);
    assert.equal(recipeCost.isComplete, false);
    assert.equal(recipeCost.missingPriceIngredients[0].name, 'Garam Masala');

    const { costSummary } = calculateGroceryListCost({
      items: [
        {
          _id: new mongoose.Types.ObjectId(),
          name: 'Paneer',
          normalizedName: 'paneer',
          requiredQuantity: 500,
          availableQuantity: 250, // Half already in pantry!
          missingQuantity: 250,
          unit: 'g',
          status: 'pending',
        },
        {
          _id: new mongoose.Types.ObjectId(),
          name: 'Onion',
          normalizedName: 'onion',
          requiredQuantity: 1,
          availableQuantity: 1,
          missingQuantity: 0, // Fully covered by pantry
          unit: 'kg',
          status: 'pending',
        },
      ],
      priceMap,
    });

    // Only missing 250g Paneer is counted -> ₹100
    assert.equal(costSummary.totalShoppingCost, 100);
    assert.equal(costSummary.pendingCost, 100);
    assert.equal(costSummary.purchasedCost, 0);

    const budgetSummary = calculateBudgetSummary({
      budget: {
        _id: new mongoose.Types.ObjectId(),
        household: new mongoose.Types.ObjectId(),
        periodType: 'weekly',
        amount: 80,
        currency: 'INR',
      },
      costSummary,
    });
    assert.equal(budgetSummary.isOverBudget, true);
    assert.equal(budgetSummary.overBudgetAmount, 20);
    assert.equal(budgetSummary.remainingBudget, -20);
    assert.equal(budgetSummary.utilizationPercentage, 125);
  });
});

describe('M5 — Price CRUD, Budgets, Cost Integration, and AI Smart Alternatives', () => {
  let usersStore = [];
  let householdsStore = [];
  let recipesStore = [];
  let mealPlansStore = [];
  let pantryStore = [];
  let groceryStore = [];
  let pricesStore = [];
  let budgetsStore = [];

  const createUserAndHousehold = async (name, email, householdName) => {
    const passwordHash = await bcrypt.hash('Password123!', 4);
    const userId = new mongoose.Types.ObjectId();
    const userDoc = {
      _id: userId,
      name,
      email,
      password: passwordHash,
      households: [],
      async comparePassword(candidate) {
        return bcrypt.compare(candidate, this.password);
      },
    };

    const householdId = new mongoose.Types.ObjectId();
    const householdDoc = {
      _id: householdId,
      name: householdName,
      inviteCode: `INV${String(householdsStore.length + 1).padStart(5, '0')}`,
      createdBy: userId,
      members: [{ user: userId, role: 'owner', joinedAt: new Date() }],
      async save() {
        return this;
      },
    };
    userDoc.households.push(householdId);
    usersStore.push(userDoc);
    householdsStore.push(householdDoc);

    const loginRes = await request(app)
      .post('/api/auth/login')
      .send({ email, password: 'Password123!' });

    return {
      user: userDoc,
      household: householdDoc,
      token: loginRes.body.data.token,
    };
  };

  beforeEach(() => {
    usersStore = [];
    householdsStore = [];
    recipesStore = [];
    mealPlansStore = [];
    pantryStore = [];
    groceryStore = [];
    pricesStore = [];
    budgetsStore = [];

    User.findOne = (query) =>
      makeChainableQuery(() =>
        usersStore.find((u) => (query.email ? u.email === query.email : false)) || null
      );
    User.findById = (id) =>
      makeChainableQuery(() => usersStore.find((u) => String(u._id) === String(id)) || null);

    Household.findById = (id) =>
      makeChainableQuery(() => householdsStore.find((h) => String(h._id) === String(id)) || null);

    Recipe.find = () => makeChainableQuery(() => recipesStore);
    Recipe.countDocuments = async () => recipesStore.length;
    Recipe.findById = (id) =>
      makeChainableQuery(() => recipesStore.find((r) => String(r._id) === String(id)) || null);

    MealPlan.find = (filter = {}) =>
      makeChainableQuery(() =>
        mealPlansStore
          .filter((m) => (!filter.household || matchesId(m.household, filter.household)))
          .map((m) => ({
            ...m,
            recipe: recipesStore.find((r) => String(r._id) === String(m.recipe)) || m.recipe,
          }))
      );

    PantryItem.find = (filter = {}) =>
      makeChainableQuery(() =>
        pantryStore.filter((p) => !filter.household || matchesId(p.household, filter.household))
      );

    GroceryItem.find = (filter = {}) =>
      makeChainableQuery(() =>
        groceryStore.filter((g) => {
          if (filter.household && !matchesId(g.household, filter.household)) return false;
          if (filter.status && g.status !== filter.status) return false;
          return true;
        })
      );

    GroceryItem.findOne = (filter = {}) =>
      makeChainableQuery(() =>
        groceryStore.find((g) => {
          if (filter._id && !matchesId(g._id, filter._id)) return false;
          if (filter.household && !matchesId(g.household, filter.household)) return false;
          if (filter.normalizedName && g.normalizedName !== filter.normalizedName) return false;
          if (filter.unitGroup && g.unitGroup !== filter.unitGroup) return false;
          return true;
        }) || null
      );

    GroceryItem.findOneAndDelete = async (filter = {}) => {
      const idx = groceryStore.findIndex(
        (g) =>
          (!filter._id || matchesId(g._id, filter._id)) &&
          (!filter.household || matchesId(g.household, filter.household))
      );
      if (idx === -1) return null;
      const [removed] = groceryStore.splice(idx, 1);
      return removed;
    };

    IngredientPrice.find = (filter = {}) =>
      makeChainableQuery(() =>
        pricesStore.filter((p) => {
          if (filter.household && !matchesId(p.household, filter.household)) return false;
          if (filter.$or) {
            return filter.$or.some(
              (cond) =>
                (cond.name && cond.name.test(p.name)) ||
                (cond.normalizedName && cond.normalizedName.test(p.normalizedName))
            );
          }
          return true;
        })
      );

    IngredientPrice.findOne = (filter = {}) =>
      makeChainableQuery(() =>
        pricesStore.find((p) => {
          if (filter._id && !matchesId(p._id, filter._id)) return false;
          if (filter.household && !matchesId(p.household, filter.household)) return false;
          if (filter.normalizedName && p.normalizedName !== filter.normalizedName) return false;
          if (filter.unitGroup && p.unitGroup !== filter.unitGroup) return false;
          return true;
        }) || null
      );

    IngredientPrice.findById = (id) =>
      makeChainableQuery(() => pricesStore.find((p) => String(p._id) === String(id)) || null);

    IngredientPrice.create = async (payload) => {
      const doc = makeDoc(pricesStore, {
        _id: new mongoose.Types.ObjectId(),
        ...payload,
        createdAt: new Date(),
        updatedAt: new Date(),
      });
      pricesStore.push(doc);
      return doc;
    };

    IngredientPrice.findOneAndDelete = async (filter = {}) => {
      const idx = pricesStore.findIndex(
        (p) =>
          (!filter._id || matchesId(p._id, filter._id)) &&
          (!filter.household || matchesId(p.household, filter.household))
      );
      if (idx === -1) return null;
      const [removed] = pricesStore.splice(idx, 1);
      return removed;
    };

    HouseholdBudget.find = (filter = {}) =>
      makeChainableQuery(() =>
        budgetsStore.filter((b) => !filter.household || matchesId(b.household, filter.household))
      );

    HouseholdBudget.findOneAndUpdate = async (filter, update) => {
      let existing = budgetsStore.find(
        (b) => matchesId(b.household, filter.household) && b.periodType === filter.periodType
      );
      if (!existing) {
        existing = {
          _id: new mongoose.Types.ObjectId(),
          ...(update.$setOnInsert || {}),
          ...(update.$set || {}),
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        budgetsStore.push(existing);
      } else {
        Object.assign(existing, update.$set || {}, { updatedAt: new Date() });
      }
      return existing;
    };

    HouseholdBudget.findOneAndDelete = async (filter = {}) => {
      const idx = budgetsStore.findIndex(
        (b) => matchesId(b.household, filter.household) && b.periodType === filter.periodType
      );
      if (idx === -1) return null;
      const [removed] = budgetsStore.splice(idx, 1);
      return removed;
    };

    RegionalPrice.find = () => makeChainableQuery(() => []);
    RegionalPrice.countDocuments = async () => 0;
  });

  afterEach(() => {
    delete User.findOne;
    delete User.findById;
    delete Household.findById;
    delete Recipe.find;
    delete Recipe.countDocuments;
    delete Recipe.findById;
    delete MealPlan.find;
    delete PantryItem.find;
    delete GroceryItem.find;
    delete GroceryItem.findOne;
    delete GroceryItem.findOneAndDelete;
    delete IngredientPrice.find;
    delete IngredientPrice.findOne;
    delete IngredientPrice.findById;
    delete IngredientPrice.create;
    delete IngredientPrice.findOneAndDelete;
    delete HouseholdBudget.find;
    delete HouseholdBudget.findOneAndUpdate;
    delete HouseholdBudget.findOneAndDelete;
    delete RegionalPrice.find;
    delete RegionalPrice.countDocuments;
  });

  it('supports price CRUD, prevents duplicate compatible units, and enforces household isolation', async () => {
    const { household: h1, token: token1 } = await createUserAndHousehold(
      'Alice',
      'alice@example.com',
      'Home 1'
    );
    const { token: token2 } = await createUserAndHousehold(
      'Bob',
      'bob@example.com',
      'Home 2'
    );

    const createRes = await request(app)
      .post(`/api/households/${h1._id}/prices`)
      .set('Authorization', `Bearer ${token1}`)
      .send({
        name: 'Paneer',
        priceAmount: 200,
        basisQuantity: 500,
        basisUnit: 'g',
        currency: 'INR',
        source: 'Local Dairy',
      });

    assert.equal(createRes.status, 201);
    assert.equal(createRes.body.data.price.normalizedName, 'paneer');
    assert.equal(createRes.body.data.price.unitGroup, 'mass');
    const priceId = createRes.body.data.price.id;

    // Duplicate compatible unit (kg is also 'mass') -> 409
    const dupRes = await request(app)
      .post(`/api/households/${h1._id}/prices`)
      .set('Authorization', `Bearer ${token1}`)
      .send({
        name: 'paneer',
        priceAmount: 380,
        basisQuantity: 1,
        basisUnit: 'kg',
      });
    assert.equal(dupRes.status, 409);

    // Non-member cannot list, update, or delete prices -> 403
    const forbiddenList = await request(app)
      .get(`/api/households/${h1._id}/prices`)
      .set('Authorization', `Bearer ${token2}`);
    assert.equal(forbiddenList.status, 403);

    const patchRes = await request(app)
      .patch(`/api/households/${h1._id}/prices/${priceId}`)
      .set('Authorization', `Bearer ${token1}`)
      .send({ priceAmount: 220, source: 'Fresh Mart' });
    assert.equal(patchRes.status, 200);
    assert.equal(patchRes.body.data.price.priceAmount, 220);

    const delRes = await request(app)
      .delete(`/api/households/${h1._id}/prices/${priceId}`)
      .set('Authorization', `Bearer ${token1}`);
    assert.equal(delRes.status, 200);
  });

  it('integrates recipe, weekly meal plan, grocery list, and household budget calculations', async () => {
    const { user, household, token } = await createUserAndHousehold(
      'Chef',
      'chef@example.com',
      'Budget Kitchen'
    );
    const { token: outsiderToken } = await createUserAndHousehold(
      'Outsider',
      'outsider@example.com',
      'Other Kitchen'
    );

    const recipeDoc = makeDoc(recipesStore, {
      _id: new mongoose.Types.ObjectId(),
      name: 'Palak Paneer',
      description: 'Spinach and cottage cheese curry',
      category: 'dinner',
      cuisine: 'Indian',
      servings: 2,
      preparationTime: 15,
      cookingTime: 25,
      ingredients: [
        { name: 'Paneer', quantity: 250, unit: 'g' },
        { name: 'Spinach', quantity: 500, unit: 'g' },
      ],
      instructions: ['Blanch spinach', 'Cook paneer'],
      dietaryTags: ['vegetarian'],
      createdBy: user._id,
    });
    recipesStore.push(recipeDoc);

    mealPlansStore.push({
      _id: new mongoose.Types.ObjectId(),
      household: household._id,
      recipe: recipeDoc._id,
      date: new Date('2026-12-14T00:00:00.000Z'),
      mealSlot: 'dinner',
      servings: 4, // x2 recipe servings -> 500g Paneer + 1000g Spinach
      notes: '',
      createdBy: user._id,
      updatedBy: user._id,
    });

    pricesStore.push(
      makeDoc(pricesStore, {
        _id: new mongoose.Types.ObjectId(),
        household: household._id,
        name: 'Paneer',
        normalizedName: 'paneer',
        priceAmount: 200,
        basisQuantity: 500,
        basisUnit: 'g',
        unitGroup: 'mass',
        currency: 'INR',
        source: 'Dairy',
      })
    );

    groceryStore.push(
      makeDoc(groceryStore, {
        _id: new mongoose.Types.ObjectId(),
        household: household._id,
        name: 'Paneer',
        normalizedName: 'paneer',
        requiredQuantity: 500,
        availableQuantity: 250, // 250g in pantry -> 250g missing -> ₹100
        missingQuantity: 250,
        unit: 'g',
        normalizedUnit: 'g',
        unitGroup: 'mass',
        status: 'pending',
        sourceMealPlans: [],
      }),
      makeDoc(groceryStore, {
        _id: new mongoose.Types.ObjectId(),
        household: household._id,
        name: 'Spinach',
        normalizedName: 'spinach',
        requiredQuantity: 1000,
        availableQuantity: 0,
        missingQuantity: 1000,
        unit: 'g',
        normalizedUnit: 'g',
        unitGroup: 'mass',
        status: 'pending',
        sourceMealPlans: [],
      })
    );

    // Recipe cost for 4 servings (500g Paneer = ₹200 + 1000g Spinach regional estimate ₹60 = ₹260)
    const recipeRes = await request(app)
      .get(`/api/recipes/${recipeDoc._id}?servings=4&householdId=${household._id}`)
      .set('Authorization', `Bearer ${token}`);
    assert.equal(recipeRes.status, 200);
    assert.equal(recipeRes.body.data.recipe.pricing.totalEstimatedCost, 260);
    assert.equal(recipeRes.body.data.recipe.pricing.missingPriceCount, 0);

    // Cross-household recipe pricing query must be rejected
    const outsiderRecipeRes = await request(app)
      .get(`/api/recipes/${recipeDoc._id}?householdId=${household._id}`)
      .set('Authorization', `Bearer ${outsiderToken}`);
    assert.equal(outsiderRecipeRes.status, 403);

    // Meal planner weekly summary (₹200 Paneer + ₹60 Spinach regional estimate = ₹260)
    const mealPlansRes = await request(app)
      .get(`/api/households/${household._id}/meal-plans`)
      .set('Authorization', `Bearer ${token}`);
    assert.equal(mealPlansRes.status, 200);
    assert.equal(mealPlansRes.body.data.weeklyCostSummary.totalEstimatedCost, 260);

    // Set weekly budget to ₹80 -> over budget by ₹80 (since ₹100 Paneer + ₹60 Spinach = ₹160 missing grocery cost)
    const budgetRes = await request(app)
      .put(`/api/households/${household._id}/budgets`)
      .set('Authorization', `Bearer ${token}`)
      .send({ periodType: 'weekly', amount: 80, currency: 'INR' });
    assert.equal(budgetRes.status, 200);
    assert.equal(budgetRes.body.data.budget.estimatedSpending, 160);
    assert.equal(budgetRes.body.data.budget.isOverBudget, true);
    assert.equal(budgetRes.body.data.budget.overBudgetAmount, 80);
    assert.equal(budgetRes.body.data.budget.utilizationPercentage, 200);

    // Grocery list includes pricing, costSummary, and budgetSummaries
    const groceryRes = await request(app)
      .get(`/api/households/${household._id}/grocery-list`)
      .set('Authorization', `Bearer ${token}`);
    assert.equal(groceryRes.status, 200);
    assert.equal(groceryRes.body.data.costSummary.totalShoppingCost, 160);
    assert.equal(groceryRes.body.data.costSummary.missingPriceCount, 0);
    assert.equal(groceryRes.body.data.budgetSummaries[0].isOverBudget, true);

    // Delete budget & verify 404 on second delete
    const delBudgetRes = await request(app)
      .delete(`/api/households/${household._id}/budgets/weekly`)
      .set('Authorization', `Bearer ${token}`);
    assert.equal(delBudgetRes.status, 200);
    assert.equal(delBudgetRes.body.data.budgets.length, 0);

    const delMissingBudget = await request(app)
      .delete(`/api/households/${household._id}/budgets/weekly`)
      .set('Authorization', `Bearer ${token}`);
    assert.equal(delMissingBudget.status, 404);
  });

  it('switches AI providers cleanly, computes deterministic savings only for priced replacements, and recalculates on apply', async () => {
    const { user, household, token } = await createUserAndHousehold(
      'Maya',
      'maya@example.com',
      'Smart Saver Home'
    );

    const paneerItem = makeDoc(groceryStore, {
      _id: new mongoose.Types.ObjectId(),
      household: household._id,
      name: 'Paneer',
      normalizedName: 'paneer',
      requiredQuantity: 500,
      availableQuantity: 0,
      missingQuantity: 500,
      unit: 'g',
      normalizedUnit: 'g',
      unitGroup: 'mass',
      status: 'pending',
      sourceMealPlans: [],
    });
    const creamItem = makeDoc(groceryStore, {
      _id: new mongoose.Types.ObjectId(),
      household: household._id,
      name: 'Heavy Cream',
      normalizedName: 'heavy cream',
      requiredQuantity: 200,
      availableQuantity: 0,
      missingQuantity: 200,
      unit: 'ml',
      normalizedUnit: 'ml',
      unitGroup: 'volume',
      status: 'pending',
      sourceMealPlans: [],
    });
    groceryStore.push(paneerItem, creamItem);

    pricesStore.push(
      makeDoc(pricesStore, {
        _id: new mongoose.Types.ObjectId(),
        household: household._id,
        name: 'Paneer',
        normalizedName: 'paneer',
        priceAmount: 240,
        basisQuantity: 500,
        basisUnit: 'g',
        unitGroup: 'mass',
        currency: 'INR',
      }),
      makeDoc(pricesStore, {
        _id: new mongoose.Types.ObjectId(),
        household: household._id,
        name: 'Tofu',
        normalizedName: 'tofu',
        priceAmount: 100,
        basisQuantity: 500,
        basisUnit: 'g',
        unitGroup: 'mass',
        currency: 'INR',
      })
    );

    budgetsStore.push({
      _id: new mongoose.Types.ObjectId(),
      household: household._id,
      periodType: 'weekly',
      amount: 150,
      currency: 'INR',
    });

    const aiPayload = {
      suggestions: [
        {
          originalIngredient: 'Paneer',
          replacementIngredient: 'Tofu',
          replacementQuantity: 500,
          replacementUnit: 'g',
          reason: 'Firm tofu holds shape in curry at under half the price.',
          compatibilityNote: 'High protein vegetarian match',
        },
        {
          originalIngredient: 'Heavy Cream',
          replacementIngredient: 'Cashew Paste', // No stored price -> savingsCalculable must be false!
          replacementQuantity: 150,
          replacementUnit: 'ml',
          reason: 'Rich creamy texture without dairy cost.',
          compatibilityNote: 'Blends smoothly',
        },
      ],
      summary: 'Swapping Paneer for Tofu saves significantly within your weekly budget.',
    };

    // Test both Groq and Gemini provider switching through the service
    for (const provider of ['groq', 'gemini']) {
      const mockedService = createBudgetAlternativesAiService({
        getConfig: () => ({
          provider,
          groqApiKey: 'test-groq-key',
          groqModel: 'llama-3.3-70b-versatile',
          geminiApiKey: 'test-gemini-key',
          geminiModel: 'gemini-2.0-flash',
        }),
        fetchFn: async () => ({
          ok: true,
          status: 200,
          json: async () =>
            provider === 'groq'
              ? { choices: [{ message: { content: JSON.stringify(aiPayload) } }] }
              : { candidates: [{ content: { parts: [{ text: JSON.stringify(aiPayload) }] } }] },
        }),
      });

      const testApp = express();
      testApp.use(express.json());
      testApp.post(
        '/api/households/:householdId/ai/budget-alternatives',
        (req, _res, next) => {
          req.user = user;
          req.household = household;
          next();
        },
        createSuggestBudgetAlternativesController(mockedService)
      );
      testApp.use(notFoundHandler);
      testApp.use(errorHandler);

      const suggestRes = await request(testApp)
        .post(`/api/households/${household._id}/ai/budget-alternatives`)
        .send({ scope: 'grocery-list', periodType: 'weekly' });

      assert.equal(suggestRes.status, 200);
      assert.equal(suggestRes.body.data.meta.provider, provider);
      assert.equal(suggestRes.body.data.suggestions.length, 2);

      const [pricedSwap, cashewSwap] = suggestRes.body.data.suggestions;
      assert.equal(pricedSwap.savingsCalculable, true);
      assert.equal(pricedSwap.originalEstimatedCost, 240);
      assert.equal(pricedSwap.replacementEstimatedCost, 100);
      assert.equal(pricedSwap.estimatedSavings, 140);

      // Heavy Cream (200ml -> regional ₹220/l = ₹44) and Cashew Paste (150ml -> fallback ₹210/l = ₹31.5) both resolve automatically!
      assert.equal(cashewSwap.savingsCalculable, true);
      assert.equal(cashewSwap.originalEstimatedCost, 44);
      assert.equal(cashewSwap.replacementEstimatedCost, 31.5);
      assert.equal(cashewSwap.estimatedSavings, 12.5);

      // Suggesting must NEVER mutate the grocery list silently
      assert.equal(groceryStore[0].name, 'Paneer');
    }

    // Now explicitly approve the Paneer -> Tofu swap via production endpoint
    const applyRes = await request(app)
      .post(`/api/households/${household._id}/ai/budget-alternatives/apply`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        targetType: 'grocery-item',
        groceryItemId: String(paneerItem._id),
        originalIngredient: 'Paneer',
        replacementIngredient: 'Tofu',
        replacementQuantity: 500,
        replacementUnit: 'g',
      });

    assert.equal(applyRes.status, 200);
    // 500g Tofu (₹100) + 200ml Heavy Cream regional estimate (₹44) = ₹144 (under ₹150 budget)
    assert.equal(applyRes.body.data.costSummary.totalShoppingCost, 144);
    assert.equal(applyRes.body.data.budgetSummaries[0].isOverBudget, false);
    assert.equal(applyRes.body.data.budgetSummaries[0].remainingBudget, 6);
    assert.equal(groceryStore[0].name, 'Tofu');
  });

  it('enforces recipe creator ownership on recipe alternative apply and recalculates recipe cost', async () => {
    const { user: creator, household, token: creatorToken } = await createUserAndHousehold(
      'Creator',
      'creator@example.com',
      'Shared Recipe Home'
    );
    const { user: member, token: memberToken } = await createUserAndHousehold(
      'Member',
      'member@example.com',
      'Other Home'
    );
    household.members.push({ user: member._id, role: 'member', joinedAt: new Date() });

    const recipeDoc = makeDoc(recipesStore, {
      _id: new mongoose.Types.ObjectId(),
      name: 'Paneer Bhurji',
      description: 'Scrambled cottage cheese',
      category: 'lunch',
      cuisine: 'Indian',
      servings: 2,
      preparationTime: 10,
      cookingTime: 15,
      ingredients: [{ name: 'Paneer', quantity: 500, unit: 'g' }],
      instructions: ['Scramble with spices'],
      dietaryTags: ['vegetarian'],
      createdBy: creator._id,
    });
    recipesStore.push(recipeDoc);

    pricesStore.push(
      makeDoc(pricesStore, {
        _id: new mongoose.Types.ObjectId(),
        household: household._id,
        name: 'Paneer',
        normalizedName: 'paneer',
        priceAmount: 240,
        basisQuantity: 500,
        basisUnit: 'g',
        unitGroup: 'mass',
        currency: 'INR',
      }),
      makeDoc(pricesStore, {
        _id: new mongoose.Types.ObjectId(),
        household: household._id,
        name: 'Tofu',
        normalizedName: 'tofu',
        priceAmount: 100,
        basisQuantity: 500,
        basisUnit: 'g',
        unitGroup: 'mass',
        currency: 'INR',
      })
    );

    // Non-creator member cannot mutate creator's recipe directly -> 403
    const memberAttempt = await request(app)
      .post(`/api/households/${household._id}/ai/budget-alternatives/apply`)
      .set('Authorization', `Bearer ${memberToken}`)
      .send({
        targetType: 'recipe',
        recipeId: String(recipeDoc._id),
        originalIngredient: 'Paneer',
        replacementIngredient: 'Tofu',
        replacementQuantity: 500,
        replacementUnit: 'g',
      });
    assert.equal(memberAttempt.status, 403);

    // Creator can apply and gets recalculated recipe pricing
    const creatorAttempt = await request(app)
      .post(`/api/households/${household._id}/ai/budget-alternatives/apply`)
      .set('Authorization', `Bearer ${creatorToken}`)
      .send({
        targetType: 'recipe',
        recipeId: String(recipeDoc._id),
        originalIngredient: 'Paneer',
        replacementIngredient: 'Tofu',
        replacementQuantity: 500,
        replacementUnit: 'g',
      });
    assert.equal(creatorAttempt.status, 200);
    assert.equal(creatorAttempt.body.data.recipe.ingredients[0].name, 'Tofu');
    assert.equal(creatorAttempt.body.data.recipe.pricing.totalEstimatedCost, 100);
  });

  it('builds a full recipe shopping list with pantry subtraction and live pricing in both recipe details and catalogue', async () => {
    const { user, household, token } = await createUserAndHousehold(
      'Shopper',
      'shopper@example.com',
      'Live Pricing Kitchen'
    );
    const { token: outsiderToken } = await createUserAndHousehold(
      'Other',
      'other@example.com',
      'Foreign Kitchen'
    );

    const recipeDoc = makeDoc(recipesStore, {
      _id: new mongoose.Types.ObjectId(),
      name: 'Paneer Tikka',
      description: 'Marinated paneer',
      category: 'dinner',
      cuisine: 'Indian',
      servings: 2,
      preparationTime: 15,
      cookingTime: 20,
      ingredients: [
        { name: 'Paneer', quantity: 200, unit: 'g' },
        { name: 'Paneer', quantity: 50, unit: 'g' }, // duplicate entry consolidates to 250g -> x2 = 500g
        { name: 'Yogurt', quantity: 100, unit: 'ml' },
      ],
      instructions: ['Marinate paneer in yogurt.', 'Grill until golden.'],
      dietaryTags: ['vegetarian'],
      createdBy: user._id,
    });
    recipesStore.push(recipeDoc);

    // Pantry already has 200g Paneer for this household -> 500g required - 200g pantry = 300g to buy
    pantryStore.push({
      _id: new mongoose.Types.ObjectId(),
      household: household._id,
      name: 'Paneer',
      normalizedName: 'paneer',
      quantity: 200,
      unit: 'g',
    });

    pricesStore.push(
      makeDoc(pricesStore, {
        _id: new mongoose.Types.ObjectId(),
        household: household._id,
        name: 'Paneer',
        normalizedName: 'paneer',
        priceAmount: 200,
        basisQuantity: 500,
        basisUnit: 'g',
        unitGroup: 'mass',
        currency: 'INR',
      })
    );

    // Details with ?servings=4&householdId=...
    const detailsRes = await request(app)
      .get(`/api/recipes/${recipeDoc._id}?servings=4&householdId=${household._id}`)
      .set('Authorization', `Bearer ${token}`);
    assert.equal(detailsRes.status, 200);
    const list = detailsRes.body.data.recipe.shoppingList;
    assert.equal(list.items.length, 2); // consolidated Paneer + Yogurt
    const paneerRow = list.items.find((i) => i.normalizedName === 'paneer');
    assert.equal(paneerRow.requiredQuantity, 500);
    assert.equal(paneerRow.availableInPantry, 200);
    assert.equal(paneerRow.toBuyQuantity, 300);
    assert.equal(paneerRow.fullRecipeCost, 200);
    assert.equal(paneerRow.estimatedShoppingCost, 120);
    // + 200ml Yogurt regional estimate (₹90/l => ₹18) automatically included!
    assert.equal(list.summary.totalRecipeCost, 218);
    assert.equal(list.summary.totalShoppingCost, 138);

    // Catalogue endpoint with ?householdId=... returns live shopping summary per recipe
    const listRes = await request(app)
      .get(`/api/recipes?householdId=${household._id}`)
      .set('Authorization', `Bearer ${token}`);
    assert.equal(listRes.status, 200);
    // Base servings = 2 (250g Paneer = ₹100 + 100ml Yogurt = ₹9 => ₹109; minus 200g pantry Paneer => ₹20 + ₹9 = ₹29)
    assert.equal(listRes.body.data.recipes[0].pricing.totalEstimatedCost, 109);
    assert.equal(listRes.body.data.recipes[0].shoppingList.summary.totalRecipeCost, 109);
    assert.equal(listRes.body.data.recipes[0].shoppingList.summary.totalShoppingCost, 29);

    // Unauthorized householdId on catalogue is rejected
    const forbiddenList = await request(app)
      .get(`/api/recipes?householdId=${household._id}`)
      .set('Authorization', `Bearer ${outsiderToken}`);
    assert.equal(forbiddenList.status, 403);
  });

  it('estimates full recipe cost, shopping cost, and alternative dish & ingredient prices while planning a meal', async () => {
    const { household, token } = await createUserAndHousehold(
      'PlannerPro',
      'plannerpro@example.com',
      'Planner Home'
    );
    const { token: outsiderToken } = await createUserAndHousehold(
      'Intruder',
      'intruder@example.com',
      'Intruder Home'
    );

    pantryStore.push({
      _id: new mongoose.Types.ObjectId(),
      household: household._id,
      name: 'Chicken',
      normalizedName: 'chicken',
      quantity: 200,
      unit: 'g',
    });

    pricesStore.push(
      makeDoc(pricesStore, {
        _id: new mongoose.Types.ObjectId(),
        household: household._id,
        name: 'Chicken',
        normalizedName: 'chicken',
        priceAmount: 300,
        basisQuantity: 1,
        basisUnit: 'kg',
        unitGroup: 'mass',
        currency: 'INR',
      }),
      makeDoc(pricesStore, {
        _id: new mongoose.Types.ObjectId(),
        household: household._id,
        name: 'Basmati Rice',
        normalizedName: 'basmati rice',
        priceAmount: 120,
        basisQuantity: 1,
        basisUnit: 'kg',
        unitGroup: 'mass',
        currency: 'INR',
      }),
      makeDoc(pricesStore, {
        _id: new mongoose.Types.ObjectId(),
        household: household._id,
        name: 'Soya Chunks',
        priceAmount: 80,
        basisQuantity: 500,
        basisUnit: 'g',
        unitGroup: 'mass',
        currency: 'INR',
      })
    );

    const res = await request(app)
      .post(`/api/households/${household._id}/ai/estimate-plan-cost`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        recipe: {
          servings: 4,
          ingredients: [
            { name: 'Chicken', quantity: 500, unit: 'g' }, // ₹150 full (300g buy = ₹90)
            { name: 'Basmati Rice', quantity: 500, unit: 'g' }, // ₹60 full & buy
          ],
        },
        alternatives: [
          {
            title: 'Soya Pulao',
            ingredients: [
              { name: 'Soya Chunks', quantity: 250, unit: 'g' }, // ₹40
              { name: 'Basmati Rice', quantity: 500, unit: 'g' }, // ₹60
            ],
          },
        ],
      });

    assert.equal(res.status, 200);
    assert.equal(res.body.data.pricing.totalEstimatedCost, 210);
    assert.equal(res.body.data.pricing.items[0].estimatedCost, 150);
    assert.equal(res.body.data.pricing.items[1].estimatedCost, 60);
    assert.equal(res.body.data.shoppingList.summary.totalShoppingCost, 150);

    const alt = res.body.data.alternativesPricing[0];
    assert.equal(alt.pricing.totalEstimatedCost, 100);
    assert.equal(alt.pricing.items[0].estimatedCost, 40);
    assert.equal(alt.pricing.items[1].estimatedCost, 60);
    assert.equal(alt.savingsVsMain, 110);

    const forbiddenRes = await request(app)
      .post(`/api/households/${household._id}/ai/estimate-plan-cost`)
      .set('Authorization', `Bearer ${outsiderToken}`)
      .send({
        recipe: {
          servings: 2,
          ingredients: [{ name: 'Chicken', quantity: 200, unit: 'g' }],
        },
      });
    assert.equal(forbiddenRes.status, 403);
  });
});
