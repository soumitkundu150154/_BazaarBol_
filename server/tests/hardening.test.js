import { afterEach, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import request from 'supertest';

process.env.JWT_SECRET = 'test-only-jwt-secret-key-for-bazaarbol-hardening';
process.env.JWT_EXPIRES_IN = '1h';
process.env.NODE_ENV = 'test';

import app from '../src/app.js';
import User from '../src/models/User.js';
import Household from '../src/models/Household.js';
import Recipe from '../src/models/Recipe.js';
import MealPlan from '../src/models/MealPlan.js';
import RegionalPrice from '../src/models/RegionalPrice.js';
import { aiRateLimiter } from '../src/middleware/rateLimit.js';
import { redactSensitiveText } from '../src/utils/sanitizeError.js';

const makeChainableQuery = (resolver) => {
  const state = { populates: [] };
  const query = {
    select() {
      return query;
    },
    populate(path, select) {
      state.populates.push({ path, select });
      return query;
    },
    then(onFulfilled, onRejected) {
      return Promise.resolve()
        .then(() => resolver(state))
        .then(onFulfilled, onRejected);
    },
  };
  return query;
};

const validRecipePayload = {
  name: 'Vegetable Pulao',
  description: 'Fragrant spiced rice with mixed vegetables.',
  category: 'dinner',
  cuisine: 'South Asian',
  preparationTime: 15,
  cookingTime: 25,
  servings: 4,
  dietaryTags: ['vegetarian'],
  ingredients: [
    { name: 'Basmati rice', quantity: 2, unit: 'cups' },
    { name: 'Mixed vegetables', quantity: 250, unit: 'g' },
  ],
  instructions: ['Rinse rice.', 'Cook with vegetables and whole spices.'],
};

const validAiPayload = {
  recipe: validRecipePayload,
  alternatives: [
    {
      title: 'Peas Pulao',
      reason: 'Uses fewer ingredients.',
      substitutionSummary: 'Use green peas only.',
    },
  ],
  notes: 'Serve with raita.',
};

describe('Milestone 3 Hardening: Atomic Save, Rate Limiting, and Sanitized Errors', () => {
  const originalEnv = { ...process.env };
  let usersStore;
  let householdsStore;
  let recipesStore;
  let mealPlansStore;
  let txStats;

  const findUserRaw = (id) =>
    usersStore.find((u) => String(u._id) === String(id)) || null;

  beforeEach((t) => {
    usersStore = [];
    householdsStore = [];
    recipesStore = [];
    mealPlansStore = [];
    txStats = { started: 0, committed: 0, aborted: 0, ended: 0 };
    aiRateLimiter.reset();

    t.mock.method(mongoose, 'startSession', async () => {
      let stagedRecipes = null;
      let stagedMealPlans = null;
      let active = false;

      return {
        startTransaction() {
          txStats.started += 1;
          active = true;
          stagedRecipes = [];
          stagedMealPlans = [];
        },
        async commitTransaction() {
          txStats.committed += 1;
          if (stagedRecipes) recipesStore.push(...stagedRecipes);
          if (stagedMealPlans) mealPlansStore.push(...stagedMealPlans);
          active = false;
        },
        async abortTransaction() {
          if (active) {
            txStats.aborted += 1;
          }
          stagedRecipes = null;
          stagedMealPlans = null;
          active = false;
        },
        async endSession() {
          txStats.ended += 1;
        },
        _stageRecipe(doc) {
          stagedRecipes.push(doc);
        },
        _stageMealPlan(doc) {
          stagedMealPlans.push(doc);
        },
        _isActive() {
          return active;
        },
      };
    });

    t.mock.method(User, 'findOne', (query = {}) =>
      makeChainableQuery(() =>
        usersStore.find((u) => u.email === String(query.email).toLowerCase()) || null
      )
    );
    t.mock.method(RegionalPrice, 'find', async () => []);
    t.mock.method(RegionalPrice, 'countDocuments', async () => 0);
    t.mock.method(User, 'findById', (id) =>
      makeChainableQuery(() => findUserRaw(id))
    );
    t.mock.method(User, 'create', async (doc) => {
      const stored = {
        _id: new mongoose.Types.ObjectId(),
        name: doc.name,
        email: String(doc.email).toLowerCase(),
        password: await bcrypt.hash(doc.password, 10),
        createdAt: new Date(),
      };
      usersStore.push(stored);
      return stored;
    });

    t.mock.method(Household, 'findOne', (query = {}) =>
      makeChainableQuery(() =>
        householdsStore.find(
          (h) => h.inviteCode === String(query.inviteCode).toUpperCase()
        ) || null
      )
    );
    t.mock.method(Household, 'findById', (id) =>
      makeChainableQuery(({ populates }) => {
        const found = householdsStore.find((h) => String(h._id) === String(id));
        if (!found) return null;
        const popMembers = populates.some((p) => p.path === 'members.user');
        const popCreated = populates.some((p) => p.path === 'createdBy');
        const creator = findUserRaw(found.createdBy);
        return {
          ...found,
          createdBy:
            popCreated && creator
              ? { _id: creator._id, name: creator.name, email: creator.email }
              : found.createdBy,
          members: found.members.map((m) => {
            const u = findUserRaw(m.user);
            return {
              ...m,
              user:
                popMembers && u
                  ? { _id: u._id, name: u.name, email: u.email }
                  : m.user,
            };
          }),
        };
      })
    );
    t.mock.method(Household, 'create', async (doc) => {
      const stored = {
        _id: new mongoose.Types.ObjectId(),
        name: doc.name,
        description: doc.description || '',
        inviteCode: doc.inviteCode,
        createdBy: doc.createdBy,
        members: doc.members,
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      householdsStore.push(stored);
      return stored;
    });

    t.mock.method(Recipe, 'create', async (input, options = {}) => {
      const docs = Array.isArray(input) ? input : [input];
      const createdDocs = docs.map((doc) => {
        const model = new Recipe(doc);
        const err = model.validateSync();
        if (err) throw err;
        const now = new Date();
        const stored = {
          _id: new mongoose.Types.ObjectId(),
          name: model.name,
          description: model.description,
          category: model.category,
          cuisine: model.cuisine,
          ingredients: model.ingredients.map((i) => ({
            name: i.name,
            quantity: i.quantity,
            unit: i.unit,
          })),
          instructions: [...model.instructions],
          preparationTime: model.preparationTime,
          cookingTime: model.cookingTime,
          servings: model.servings,
          dietaryTags: [...model.dietaryTags],
          image: model.image,
          createdBy: model.createdBy,
          createdAt: now,
          updatedAt: now,
        };
        if (options.session?._isActive?.()) {
          options.session._stageRecipe(stored);
        } else {
          recipesStore.push(stored);
        }
        return stored;
      });
      return Array.isArray(input) ? createdDocs : createdDocs[0];
    });

    t.mock.method(Recipe, 'findById', (id) =>
      makeChainableQuery(({ populates }) => {
        const found = recipesStore.find((r) => String(r._id) === String(id));
        if (!found) return null;
        const popCreated = populates.some((p) => p.path === 'createdBy');
        const creator = findUserRaw(found.createdBy);
        return {
          ...found,
          createdBy:
            popCreated && creator
              ? { _id: creator._id, name: creator.name, email: creator.email }
              : found.createdBy,
        };
      })
    );

    t.mock.method(Recipe, 'findByIdAndDelete', async (id) => {
      const idx = recipesStore.findIndex((r) => String(r._id) === String(id));
      if (idx === -1) return null;
      const [removed] = recipesStore.splice(idx, 1);
      return removed;
    });

    t.mock.method(MealPlan, 'create', async (input, options = {}) => {
      const docs = Array.isArray(input) ? input : [input];
      const createdDocs = docs.map((doc) => {
        const model = new MealPlan(doc);
        const err = model.validateSync();
        if (err) throw err;
        const now = new Date();
        const stored = {
          _id: new mongoose.Types.ObjectId(),
          household: model.household,
          recipe: model.recipe,
          date: model.date,
          mealType: model.mealType,
          servings: model.servings,
          notes: model.notes || '',
          createdBy: model.createdBy,
          updatedBy: model.updatedBy,
          createdAt: now,
          updatedAt: now,
        };
        if (options.session?._isActive?.()) {
          options.session._stageMealPlan(stored);
        } else {
          mealPlansStore.push(stored);
        }
        return stored;
      });
      return Array.isArray(input) ? createdDocs : createdDocs[0];
    });

    t.mock.method(MealPlan, 'findById', (id) =>
      makeChainableQuery(({ populates }) => {
        const found = mealPlansStore.find((m) => String(m._id) === String(id));
        if (!found) return null;
        const popRecipe = populates.some((p) => p.path === 'recipe');
        const popCreated = populates.some((p) => p.path === 'createdBy');
        const recipe = recipesStore.find((r) => String(r._id) === String(found.recipe));
        const creator = findUserRaw(found.createdBy);
        return {
          ...found,
          recipe: popRecipe && recipe ? { ...recipe } : found.recipe,
          createdBy:
            popCreated && creator
              ? { _id: creator._id, name: creator.name, email: creator.email }
              : found.createdBy,
        };
      })
    );
  });

  afterEach((t) => {
    t.mock.restoreAll();
    aiRateLimiter.reset();
    process.env = { ...originalEnv };
  });

  const registerAndCreateHousehold = async (name, email, hhName) => {
    const reg = await request(app).post('/api/auth/register').send({
      name,
      email,
      password: 'Password123!',
    });
    assert.equal(reg.status, 201);

    const hh = await request(app)
      .post('/api/households')
      .set('Authorization', `Bearer ${reg.body.data.token}`)
      .send({ name: hhName });
    assert.equal(hh.status, 201);

    return {
      token: reg.body.data.token,
      user: reg.body.data.user,
      household: hh.body.data.household,
    };
  };

  it('atomically saves recipe and meal plan in a MongoDB transaction', async () => {
    const { token, user, household } = await registerAndCreateHousehold(
      'Amina',
      'amina@example.com',
      'Amina Home'
    );

    const res = await request(app)
      .post(`/api/households/${household.id}/meal-plans/save-recipe`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        recipe: validRecipePayload,
        date: '2026-12-17',
        mealType: 'dinner',
        servings: 6,
        notes: 'Family dinner',
      });

    assert.equal(res.status, 201);
    assert.equal(res.body.status, 'ok');
    assert.equal(res.body.data.recipe.name, 'Vegetable Pulao');
    assert.equal(res.body.data.recipe.createdBy.id, user.id);
    assert.equal(res.body.data.mealPlan.householdId, household.id);
    assert.equal(res.body.data.mealPlan.servings, 6);
    assert.equal(res.body.data.mealPlan.scaledIngredients[0].quantity, 3);

    assert.equal(recipesStore.length, 1);
    assert.equal(mealPlansStore.length, 1);
    assert.equal(txStats.started, 1);
    assert.equal(txStats.committed, 1);
    assert.equal(txStats.aborted, 0);
    assert.equal(txStats.ended, 1);
  });

  it('rejects unauthorized household access to atomic save-recipe without creating records', async () => {
    const owner = await registerAndCreateHousehold(
      'Owner',
      'owner@example.com',
      'Owner Home'
    );
    const outsider = await registerAndCreateHousehold(
      'Outsider',
      'outsider@example.com',
      'Outsider Home'
    );

    const unauthRes = await request(app)
      .post(`/api/households/${owner.household.id}/meal-plans/save-recipe`)
      .send({
        recipe: validRecipePayload,
        date: '2026-12-17',
        mealType: 'dinner',
      });
    assert.equal(unauthRes.status, 401);

    const forbiddenRes = await request(app)
      .post(`/api/households/${owner.household.id}/meal-plans/save-recipe`)
      .set('Authorization', `Bearer ${outsider.token}`)
      .send({
        recipe: validRecipePayload,
        date: '2026-12-17',
        mealType: 'dinner',
      });
    assert.equal(forbiddenRes.status, 403);
    assert.equal(recipesStore.length, 0);
    assert.equal(mealPlansStore.length, 0);
  });

  it('rolls back transaction on meal-plan failure leaving zero orphaned recipes', async (t) => {
    const { token, household } = await registerAndCreateHousehold(
      'Amina',
      'amina-rollback@example.com',
      'Rollback Home'
    );

    t.mock.method(MealPlan, 'create', async () => {
      throw new Error('Simulated MealPlan persistence failure');
    });

    const res = await request(app)
      .post(`/api/households/${household.id}/meal-plans/save-recipe`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        recipe: validRecipePayload,
        date: '2026-12-17',
        mealType: 'lunch',
        servings: 4,
      });

    assert.equal(res.status, 500);
    assert.equal(txStats.started, 1);
    assert.equal(txStats.committed, 0);
    assert.equal(txStats.aborted, 1);
    assert.equal(txStats.ended, 1);
    assert.equal(recipesStore.length, 0);
    assert.equal(mealPlansStore.length, 0);
  });

  it('cleans up recipe via compensating delete if standalone MongoDB does not support transactions', async (t) => {
    const { token, household } = await registerAndCreateHousehold(
      'Amina',
      'amina-standalone@example.com',
      'Standalone Home'
    );

    t.mock.method(mongoose, 'startSession', async () => ({
      startTransaction() {
        const err = new Error(
          'Transaction numbers are only allowed on a replica set member or mongos'
        );
        err.code = 20;
        throw err;
      },
      async abortTransaction() {},
      async endSession() {
        txStats.ended += 1;
      },
    }));

    t.mock.method(MealPlan, 'create', async () => {
      throw new Error('Simulated standalone meal plan error');
    });

    const res = await request(app)
      .post(`/api/households/${household.id}/meal-plans/save-recipe`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        recipe: validRecipePayload,
        date: '2026-12-17',
        mealType: 'breakfast',
      });

    assert.equal(res.status, 500);
    assert.equal(txStats.ended, 1);
    assert.equal(recipesStore.length, 0);
    assert.equal(mealPlansStore.length, 0);
  });

  it('enforces per-user rate limiting on POST /api/ai/generate-meal-plan', async (t) => {
    process.env.AI_PROVIDER = 'groq';
    process.env.GROQ_API_KEY = 'gsk_super_secret_test_key_123456';
    process.env.AI_RATE_LIMIT_WINDOW_MS = '60000';
    process.env.AI_RATE_LIMIT_MAX_REQUESTS = '2';

    t.mock.method(globalThis, 'fetch', async () => ({
      ok: true,
      status: 200,
      async json() {
        return {
          choices: [{ message: { content: JSON.stringify(validAiPayload) } }],
        };
      },
    }));

    const userA = await registerAndCreateHousehold('User A', 'usera@example.com', 'Home A');
    const userB = await registerAndCreateHousehold('User B', 'userb@example.com', 'Home B');

    const req1 = await request(app)
      .post('/api/ai/generate-meal-plan')
      .set('Authorization', `Bearer ${userA.token}`)
      .send({ prompt: 'Quick dinner for 2' });
    assert.equal(req1.status, 200);
    assert.equal(req1.headers['x-ratelimit-limit'], '2');
    assert.equal(req1.headers['x-ratelimit-remaining'], '1');

    const req2 = await request(app)
      .post('/api/ai/generate-meal-plan')
      .set('Authorization', `Bearer ${userA.token}`)
      .send({ prompt: 'Quick lunch for 2' });
    assert.equal(req2.status, 200);
    assert.equal(req2.headers['x-ratelimit-remaining'], '0');

    const req3Blocked = await request(app)
      .post('/api/ai/generate-meal-plan')
      .set('Authorization', `Bearer ${userA.token}`)
      .send({ prompt: 'Another dinner' });
    assert.equal(req3Blocked.status, 429);
    assert.ok(req3Blocked.headers['retry-after']);
    assert.match(req3Blocked.body.message, /too many ai meal plan requests/i);

    // Different user has an independent quota
    const userBReq = await request(app)
      .post('/api/ai/generate-meal-plan')
      .set('Authorization', `Bearer ${userB.token}`)
      .send({ prompt: 'Dinner for 3' });
    assert.equal(userBReq.status, 200);
  });

  it('returns sanitized validation errors and never exposes secrets or raw sensitive provider payloads', async (t) => {
    const groqSecret = 'gsk_super_secret_leaked_key_99999';
    const geminiSecret = 'AIzaSyTestSecretKeyValue999999';
    process.env.GROQ_API_KEY = groqSecret;
    process.env.GEMINI_API_KEY = geminiSecret;

    const { token } = await registerAndCreateHousehold(
      'Sanitize User',
      'sanitize@example.com',
      'Sanitize Home'
    );

    // 1. Input validation error returns sanitized details array
    const invalidInputRes = await request(app)
      .post('/api/ai/generate-meal-plan')
      .set('Authorization', `Bearer ${token}`)
      .send({ peopleCount: 0 });
    assert.equal(invalidInputRes.status, 400);
    assert.equal(invalidInputRes.body.status, 'error');
    assert.ok(Array.isArray(invalidInputRes.body.details));

    // 2. Provider auth failure never exposes raw upstream message or secret
    process.env.AI_PROVIDER = 'groq';
    t.mock.method(globalThis, 'fetch', async () => ({
      ok: false,
      status: 401,
      async json() {
        return {
          error: {
            message: `Invalid API key ${groqSecret} with Bearer ${groqSecret}`,
          },
        };
      },
    }));

    const providerFailRes = await request(app)
      .post('/api/ai/generate-meal-plan')
      .set('Authorization', `Bearer ${token}`)
      .send({ prompt: 'Dinner for 2' });
    assert.equal(providerFailRes.status, 502);
    assert.equal(JSON.stringify(providerFailRes.body).includes(groqSecret), false);
    assert.equal(JSON.stringify(providerFailRes.body).includes('Invalid API key'), false);

    // 3. Direct redaction helper scrubs secrets, bearer tokens, and Mongo URIs
    const redacted = redactSensitiveText(
      `Failed with ${groqSecret}, ${geminiSecret}, Bearer abc.def.ghi, mongodb+srv://user:pass@cluster.mongodb.net/db`
    );
    assert.equal(redacted.includes(groqSecret), false);
    assert.equal(redacted.includes(geminiSecret), false);
    assert.equal(redacted.includes('abc.def.ghi'), false);
    assert.equal(redacted.includes('user:pass'), false);
  });
});
