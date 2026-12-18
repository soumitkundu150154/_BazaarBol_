import { afterEach, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import request from 'supertest';

process.env.JWT_SECRET = 'test-only-jwt-secret-key-for-bazaarbol-milestone-2';
process.env.JWT_EXPIRES_IN = '1h';
process.env.NODE_ENV = 'test';

import app from '../src/app.js';
import User from '../src/models/User.js';
import Household from '../src/models/Household.js';
import Recipe from '../src/models/Recipe.js';
import MealPlan from '../src/models/MealPlan.js';
import GroceryItem from '../src/models/GroceryItem.js';
import IngredientPrice from '../src/models/IngredientPrice.js';
import RegionalPrice from '../src/models/RegionalPrice.js';
import { scaleIngredients } from '../src/utils/scaling.js';

const makeChainableQuery = (resolver) => {
  const state = {
    selectExpr: '',
    populates: [],
    sortSpec: null,
    skipCount: 0,
    limitCount: null,
  };

  const query = {
    select(expr) {
      state.selectExpr = expr;
      return query;
    },
    populate(path, select) {
      state.populates.push({ path, select });
      return query;
    },
    sort(spec) {
      state.sortSpec = spec;
      return query;
    },
    skip(n) {
      state.skipCount = n;
      return query;
    },
    limit(n) {
      state.limitCount = n;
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

describe('Milestone 2: Meal Planning and Recipe Management', () => {
  let usersStore;
  let householdsStore;
  let recipesStore;
  let mealPlansStore;

  const findUserRaw = (id) =>
    usersStore.find((u) => String(u._id) === String(id)) || null;

  const formatUser = (rawUser, selectExpr = '') => {
    if (!rawUser) return null;
    const includePassword = selectExpr.includes('+password');
    return {
      _id: rawUser._id,
      name: rawUser.name,
      email: rawUser.email,
      createdAt: rawUser.createdAt,
      updatedAt: rawUser.updatedAt,
      ...(includePassword ? { password: rawUser.password } : {}),
      async comparePassword(candidate) {
        return bcrypt.compare(candidate, rawUser.password);
      },
    };
  };

  const hydrateHousehold = (rawHousehold, populates = []) => {
    if (!rawHousehold) return null;
    const popCreated = populates.some((p) => p.path === 'createdBy');
    const popMembers = populates.some((p) => p.path === 'members.user');
    const createdUser = findUserRaw(rawHousehold.createdBy);

    return {
      ...rawHousehold,
      createdBy:
        popCreated && createdUser
          ? { _id: createdUser._id, name: createdUser.name, email: createdUser.email }
          : rawHousehold.createdBy,
      members: rawHousehold.members.map((m) => {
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
  };

  const matchesRecipeFilter = (recipe, filter = {}) => {
    if (filter.category && recipe.category !== filter.category) return false;
    if (filter.cuisine instanceof RegExp && !filter.cuisine.test(recipe.cuisine)) {
      return false;
    }
    if (filter.dietaryTags && !recipe.dietaryTags.includes(filter.dietaryTags)) {
      return false;
    }
    if (Array.isArray(filter.$or)) {
      const matched = filter.$or.some((cond) => {
        if (cond.name instanceof RegExp) return cond.name.test(recipe.name);
        if (cond.description instanceof RegExp) return cond.description.test(recipe.description);
        if (cond.cuisine instanceof RegExp) return cond.cuisine.test(recipe.cuisine);
        if (cond['ingredients.name'] instanceof RegExp) {
          return recipe.ingredients.some((i) => cond['ingredients.name'].test(i.name));
        }
        return false;
      });
      if (!matched) return false;
    }
    return true;
  };

  const attachRecipeSave = (raw) => ({
    ...raw,
    async save() {
      const idx = recipesStore.findIndex((r) => String(r._id) === String(raw._id));
      if (idx !== -1) {
        const nextDoc = {
          ...recipesStore[idx],
          ...this,
          updatedAt: new Date(),
        };
        const model = new Recipe(nextDoc);
        const err = model.validateSync();
        if (err) throw err;
        recipesStore[idx] = nextDoc;
      }
      return this;
    },
  });

  const hydrateRecipe = (raw, populates = []) => {
    if (!raw) return null;
    const popCreated = populates.some((p) => p.path === 'createdBy');
    const creator = findUserRaw(raw.createdBy);
    return attachRecipeSave({
      ...raw,
      createdBy:
        popCreated && creator
          ? { _id: creator._id, name: creator.name, email: creator.email }
          : raw.createdBy,
    });
  };

  const hydrateMealPlan = (raw, populates = []) => {
    if (!raw) return null;
    const popRecipe = populates.some((p) => p.path === 'recipe');
    const popCreated = populates.some((p) => p.path === 'createdBy');
    const recipe = recipesStore.find((r) => String(r._id) === String(raw.recipe)) || null;
    const creator = findUserRaw(raw.createdBy);

    return {
      ...raw,
      recipe: popRecipe && recipe ? { ...recipe } : raw.recipe,
      createdBy:
        popCreated && creator
          ? { _id: creator._id, name: creator.name, email: creator.email }
          : raw.createdBy,
      async save() {
        const idx = mealPlansStore.findIndex((m) => String(m._id) === String(raw._id));
        if (idx !== -1) {
          mealPlansStore[idx] = {
            ...mealPlansStore[idx],
            recipe: this.recipe,
            date: this.date,
            mealType: this.mealType,
            servings: this.servings,
            notes: this.notes,
            updatedBy: this.updatedBy,
            updatedAt: new Date(),
          };
        }
        return this;
      },
    };
  };

  beforeEach((t) => {
    usersStore = [];
    householdsStore = [];
    recipesStore = [];
    mealPlansStore = [];

    t.mock.method(User, 'findOne', (query = {}) =>
      makeChainableQuery(({ selectExpr }) => {
        const found = usersStore.find((u) => u.email === String(query.email).toLowerCase());
        return formatUser(found, selectExpr);
      })
    );
    t.mock.method(User, 'findById', (id) =>
      makeChainableQuery(({ selectExpr }) => formatUser(findUserRaw(id), selectExpr))
    );
    t.mock.method(User, 'create', async (doc) => {
      const model = new User(doc);
      const err = model.validateSync();
      if (err) throw err;
      const stored = {
        _id: new mongoose.Types.ObjectId(),
        name: model.name,
        email: model.email,
        password: await bcrypt.hash(doc.password, 10),
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      usersStore.push(stored);
      return formatUser(stored);
    });

    t.mock.method(Household, 'findOne', (query = {}) =>
      makeChainableQuery(({ populates }) => {
        const found = householdsStore.find(
          (h) => h.inviteCode === String(query.inviteCode).toUpperCase()
        );
        return hydrateHousehold(found, populates);
      })
    );
    t.mock.method(Household, 'findById', (id) =>
      makeChainableQuery(({ populates }) => {
        const found = householdsStore.find((h) => String(h._id) === String(id));
        return hydrateHousehold(found, populates);
      })
    );
    t.mock.method(Household, 'create', async (doc) => {
      const model = new Household(doc);
      const err = model.validateSync();
      if (err) throw err;
      const stored = {
        _id: new mongoose.Types.ObjectId(),
        name: model.name,
        description: model.description || '',
        inviteCode: model.inviteCode,
        createdBy: model.createdBy,
        members: model.members.map((m) => ({
          user: m.user,
          role: m.role,
          joinedAt: m.joinedAt || new Date(),
        })),
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      householdsStore.push(stored);
      return hydrateHousehold(stored);
    });
    t.mock.method(Household, 'findOneAndUpdate', (filter, update) =>
      makeChainableQuery(({ populates }) => {
        const notMemberId = filter['members.user']?.$ne;
        const found = householdsStore.find(
          (h) =>
            String(h._id) === String(filter._id) &&
            (!notMemberId || !h.members.some((m) => String(m.user) === String(notMemberId)))
        );
        if (!found) return null;
        if (update.$push?.members) {
          found.members.push({
            user: update.$push.members.user,
            role: update.$push.members.role || 'member',
            joinedAt: new Date(),
          });
        }
        return hydrateHousehold(found, populates);
      })
    );

    t.mock.method(Recipe, 'create', async (doc) => {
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
      recipesStore.push(stored);
      return hydrateRecipe(stored);
    });
    t.mock.method(Recipe, 'findById', (id) =>
      makeChainableQuery(({ populates }) => {
        const found = recipesStore.find((r) => String(r._id) === String(id));
        return hydrateRecipe(found, populates);
      })
    );
    t.mock.method(Recipe, 'find', (filter = {}) =>
      makeChainableQuery(({ populates, sortSpec, skipCount, limitCount }) => {
        let items = recipesStore.filter((r) => matchesRecipeFilter(r, filter));
        if (sortSpec?.createdAt === -1) {
          items = [...items].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
        }
        if (skipCount) items = items.slice(skipCount);
        if (limitCount !== null) items = items.slice(0, limitCount);
        return items.map((r) => hydrateRecipe(r, populates));
      })
    );
    t.mock.method(Recipe, 'countDocuments', async (filter = {}) => {
      return recipesStore.filter((r) => matchesRecipeFilter(r, filter)).length;
    });
    t.mock.method(Recipe, 'findByIdAndDelete', async (id) => {
      const idx = recipesStore.findIndex((r) => String(r._id) === String(id));
      if (idx === -1) return null;
      const [removed] = recipesStore.splice(idx, 1);
      return removed;
    });

    t.mock.method(MealPlan, 'create', async (doc) => {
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
      mealPlansStore.push(stored);
      return hydrateMealPlan(stored);
    });
    t.mock.method(MealPlan, 'findById', (id) =>
      makeChainableQuery(({ populates }) => {
        const found = mealPlansStore.find((m) => String(m._id) === String(id));
        return hydrateMealPlan(found, populates);
      })
    );
    t.mock.method(MealPlan, 'findOne', (filter = {}) =>
      makeChainableQuery(({ populates }) => {
        const found = mealPlansStore.find(
          (m) =>
            String(m._id) === String(filter._id) &&
            String(m.household) === String(filter.household)
        );
        return hydrateMealPlan(found, populates);
      })
    );
    t.mock.method(MealPlan, 'find', (filter = {}) =>
      makeChainableQuery(({ populates }) => {
        const items = mealPlansStore.filter((m) => {
          if (filter.household && String(m.household) !== String(filter.household)) {
            return false;
          }
          if (filter.date?.$gte && m.date < filter.date.$gte) return false;
          if (filter.date?.$lte && m.date > filter.date.$lte) return false;
          return true;
        });
        items.sort((a, b) => a.date.getTime() - b.date.getTime());
        return items.map((m) => hydrateMealPlan(m, populates));
      })
    );
    t.mock.method(MealPlan, 'findOneAndDelete', async (filter = {}) => {
      const idx = mealPlansStore.findIndex(
        (m) =>
          String(m._id) === String(filter._id) &&
          String(m.household) === String(filter.household)
      );
      if (idx === -1) return null;
      const [removed] = mealPlansStore.splice(idx, 1);
      return removed;
    });
    t.mock.method(MealPlan, 'deleteMany', async (filter = {}) => {
      const before = mealPlansStore.length;
      mealPlansStore = mealPlansStore.filter(
        (m) => !(filter.recipe && String(m.recipe) === String(filter.recipe))
      );
      return { deletedCount: before - mealPlansStore.length };
    });
    t.mock.method(GroceryItem, 'find', () => makeChainableQuery(() => []));
    t.mock.method(IngredientPrice, 'find', () => makeChainableQuery(() => []));
    t.mock.method(RegionalPrice, 'find', () => makeChainableQuery(() => []));
    t.mock.method(RegionalPrice, 'countDocuments', async () => 0);
  });

  afterEach((t) => {
    t.mock.restoreAll();
  });

  const registerUser = async (name, email) => {
    const res = await request(app).post('/api/auth/register').send({
      name,
      email,
      password: 'Password123!',
    });
    assert.equal(res.status, 201);
    return res.body.data;
  };

  it('scales ingredient quantities accurately for adjustable servings', () => {
    const scaled = scaleIngredients(
      [
        { name: 'Rice', quantity: 2, unit: 'cups' },
        { name: 'Salt', quantity: 0.5, unit: 'tsp' },
      ],
      4,
      6
    );
    assert.deepEqual(scaled, [
      { name: 'Rice', unit: 'cups', baseQuantity: 2, quantity: 3 },
      { name: 'Salt', unit: 'tsp', baseQuantity: 0.5, quantity: 0.75 },
    ]);
  });

  it('supports recipe CRUD, pagination, search, category/tag filtering, serving scaling, and creator authorization', async () => {
    const alice = await registerUser('Alice', 'alice@example.com');
    const bob = await registerUser('Bob', 'bob@example.com');

    // Unauthenticated recipe request is blocked
    const unauthRes = await request(app).get('/api/recipes');
    assert.equal(unauthRes.status, 401);

    // Validation rejects unsafe image URL or missing ingredients
    const badRecipeRes = await request(app)
      .post('/api/recipes')
      .set('Authorization', `Bearer ${alice.token}`)
      .send({
        name: 'Bad Recipe',
        category: 'dinner',
        preparationTime: 10,
        cookingTime: 15,
        servings: 2,
        image: 'javascript:alert(1)',
        ingredients: [],
        instructions: ['Step 1'],
      });
    assert.equal(badRecipeRes.status, 400);

    // Create two recipes
    const r1Res = await request(app)
      .post('/api/recipes')
      .set('Authorization', `Bearer ${alice.token}`)
      .send({
        name: 'Masala Oats',
        description: 'Quick savory breakfast oats',
        category: 'breakfast',
        cuisine: 'Indian',
        preparationTime: 5,
        cookingTime: 10,
        servings: 2,
        dietaryTags: ['vegetarian', 'high-fiber'],
        ingredients: [
          { name: 'Rolled oats', quantity: 1, unit: 'cup' },
          { name: 'Water', quantity: 2, unit: 'cups' },
        ],
        instructions: ['Roast oats.', 'Simmer with water and spices.'],
        createdBy: bob.user.id,
      });
    assert.equal(r1Res.status, 201);
    assert.equal(r1Res.body.data.recipe.createdBy.id, alice.user.id);

    const r2Res = await request(app)
      .post('/api/recipes')
      .set('Authorization', `Bearer ${bob.token}`)
      .send({
        name: 'Chickpea Salad',
        description: 'Crisp protein-rich lunch bowl',
        category: 'lunch',
        cuisine: 'Mediterranean',
        preparationTime: 10,
        cookingTime: 0,
        servings: 4,
        dietaryTags: ['vegan'],
        ingredients: [{ name: 'Chickpeas', quantity: 400, unit: 'g' }],
        instructions: ['Toss ingredients together.'],
      });
    assert.equal(r2Res.status, 201);

    // List with pagination
    const page1 = await request(app)
      .get('/api/recipes?page=1&limit=1')
      .set('Authorization', `Bearer ${alice.token}`);
    assert.equal(page1.status, 200);
    assert.equal(page1.body.data.recipes.length, 1);
    assert.equal(page1.body.data.pagination.total, 2);
    assert.equal(page1.body.data.pagination.totalPages, 2);
    assert.equal(page1.body.data.pagination.hasNextPage, true);

    // Filter by category and search
    const filtered = await request(app)
      .get('/api/recipes?category=breakfast&search=oats')
      .set('Authorization', `Bearer ${bob.token}`);
    assert.equal(filtered.status, 200);
    assert.equal(filtered.body.data.recipes.length, 1);
    assert.equal(filtered.body.data.recipes[0].name, 'Masala Oats');

    // Get recipe details with adjustable servings scaling
    const recipeId = r1Res.body.data.recipe.id;
    const scaledDetails = await request(app)
      .get(`/api/recipes/${recipeId}?servings=5`)
      .set('Authorization', `Bearer ${bob.token}`);
    assert.equal(scaledDetails.status, 200);
    assert.equal(scaledDetails.body.data.recipe.requestedServings, 5);
    assert.equal(scaledDetails.body.data.recipe.scaledIngredients[0].quantity, 2.5);
    assert.equal(scaledDetails.body.data.recipe.scaledIngredients[1].quantity, 5);

    // Non-creator cannot update or delete recipe (403)
    const bobUpdateRes = await request(app)
      .patch(`/api/recipes/${recipeId}`)
      .set('Authorization', `Bearer ${bob.token}`)
      .send({ name: 'Hijacked' });
    assert.equal(bobUpdateRes.status, 403);

    const bobDeleteRes = await request(app)
      .delete(`/api/recipes/${recipeId}`)
      .set('Authorization', `Bearer ${bob.token}`);
    assert.equal(bobDeleteRes.status, 403);

    // Creator can update and delete
    const aliceUpdateRes = await request(app)
      .patch(`/api/recipes/${recipeId}`)
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ servings: 4 });
    assert.equal(aliceUpdateRes.status, 200);
    assert.equal(aliceUpdateRes.body.data.recipe.servings, 4);

    const aliceDeleteRes = await request(app)
      .delete(`/api/recipes/${recipeId}`)
      .set('Authorization', `Bearer ${alice.token}`);
    assert.equal(aliceDeleteRes.status, 200);
  });

  it('manages weekly household meal plans with all 4 slots, ingredient scaling, and strict membership authorization', async () => {
    const owner = await registerUser('Owner', 'owner@example.com');
    const member = await registerUser('Member', 'member@example.com');
    const outsider = await registerUser('Outsider', 'outsider@example.com');

    const hhARes = await request(app)
      .post('/api/households')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ name: 'Household A' });
    const hhA = hhARes.body.data.household;

    await request(app)
      .post('/api/households/join')
      .set('Authorization', `Bearer ${member.token}`)
      .send({ inviteCode: hhA.inviteCode });

    const hhBRes = await request(app)
      .post('/api/households')
      .set('Authorization', `Bearer ${outsider.token}`)
      .send({ name: 'Household B' });
    const hhB = hhBRes.body.data.household;

    const recipeRes = await request(app)
      .post('/api/recipes')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({
        name: 'Khichuri',
        category: 'dinner',
        cuisine: 'Bengali',
        preparationTime: 10,
        cookingTime: 25,
        servings: 4,
        ingredients: [
          { name: 'Rice', quantity: 2, unit: 'cups' },
          { name: 'Moong dal', quantity: 1, unit: 'cup' },
        ],
        instructions: ['Cook rice and lentils together.'],
      });
    const recipe = recipeRes.body.data.recipe;

    // Create meal plan entry (ignoring spoofed household in body)
    const createMealRes = await request(app)
      .post(`/api/households/${hhA.id}/meal-plans`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({
        household: hhB.id,
        recipeId: recipe.id,
        date: '2026-12-16',
        mealType: 'snacks',
        servings: 6,
        notes: 'Evening tiffin',
      });
    assert.equal(createMealRes.status, 201);
    const mealPlan = createMealRes.body.data.mealPlan;
    assert.equal(mealPlan.householdId, hhA.id);
    assert.equal(mealPlan.mealType, 'snacks');
    assert.equal(mealPlan.servings, 6);
    assert.equal(mealPlan.scaledIngredients[0].quantity, 3);
    assert.equal(mealPlan.scaledIngredients[1].quantity, 1.5);

    // Shared household member can view weekly meal plan
    const weeklyRes = await request(app)
      .get(`/api/households/${hhA.id}/meal-plans?weekStart=2026-12-14`)
      .set('Authorization', `Bearer ${member.token}`);
    assert.equal(weeklyRes.status, 200);
    assert.equal(weeklyRes.body.data.weekStart, '2026-12-14');
    assert.equal(weeklyRes.body.data.weekEnd, '2026-12-20');
    assert.equal(weeklyRes.body.data.mealPlans.length, 1);

    // Outsider receives 403 on all household meal plan endpoints
    const outsiderGet = await request(app)
      .get(`/api/households/${hhA.id}/meal-plans?weekStart=2026-12-14`)
      .set('Authorization', `Bearer ${outsider.token}`);
    assert.equal(outsiderGet.status, 403);

    const outsiderPost = await request(app)
      .post(`/api/households/${hhA.id}/meal-plans`)
      .set('Authorization', `Bearer ${outsider.token}`)
      .send({
        recipeId: recipe.id,
        date: '2026-12-16',
        mealType: 'breakfast',
      });
    assert.equal(outsiderPost.status, 403);

    const outsiderPatch = await request(app)
      .patch(`/api/households/${hhA.id}/meal-plans/${mealPlan.id}`)
      .set('Authorization', `Bearer ${outsider.token}`)
      .send({ servings: 8 });
    assert.equal(outsiderPatch.status, 403);

    const outsiderDelete = await request(app)
      .delete(`/api/households/${hhA.id}/meal-plans/${mealPlan.id}`)
      .set('Authorization', `Bearer ${outsider.token}`);
    assert.equal(outsiderDelete.status, 403);

    // Cross-household isolation: outsider cannot mutate hhA's mealPlanId via hhB's URL
    const crossHouseholdPatch = await request(app)
      .patch(`/api/households/${hhB.id}/meal-plans/${mealPlan.id}`)
      .set('Authorization', `Bearer ${outsider.token}`)
      .send({ servings: 2 });
    assert.equal(crossHouseholdPatch.status, 404);

    // Household member can update servings & meal slot (breakfast/lunch/dinner/snacks)
    const memberUpdateRes = await request(app)
      .patch(`/api/households/${hhA.id}/meal-plans/${mealPlan.id}`)
      .set('Authorization', `Bearer ${member.token}`)
      .send({ mealType: 'dinner', servings: 2 });
    assert.equal(memberUpdateRes.status, 200);
    assert.equal(memberUpdateRes.body.data.mealPlan.mealType, 'dinner');
    assert.equal(memberUpdateRes.body.data.mealPlan.servings, 2);
    assert.equal(memberUpdateRes.body.data.mealPlan.scaledIngredients[0].quantity, 1);

    // Household member can delete planned meal
    const memberDeleteRes = await request(app)
      .delete(`/api/households/${hhA.id}/meal-plans/${mealPlan.id}`)
      .set('Authorization', `Bearer ${member.token}`);
    assert.equal(memberDeleteRes.status, 200);
  });
});
