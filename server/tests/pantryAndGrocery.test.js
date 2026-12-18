import { afterEach, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import request from 'supertest';

process.env.JWT_SECRET = 'test-only-jwt-secret-key-for-bazaarbol-m4';
process.env.JWT_EXPIRES_IN = '1h';
process.env.NODE_ENV = 'test';

import app from '../src/app.js';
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
  areUnitsCompatible,
  buildMissingGroceryItems,
  convertQuantity,
  normalizeIngredientName,
  normalizeUnit,
} from '../src/utils/ingredients.js';

const makeChainableQuery = (resolver) => {
  const state = { populates: [], sortSpec: null };
  const query = {
    select() {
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
    then(onFulfilled, onRejected) {
      return Promise.resolve()
        .then(() => resolver(state))
        .then(onFulfilled, onRejected);
    },
  };
  return query;
};

describe('Milestone 4: Pantry & Grocery Management', () => {
  let usersStore;
  let householdsStore;
  let recipesStore;
  let mealPlansStore;
  let pantryStore;
  let groceryStore;

  const findUserRaw = (id) =>
    usersStore.find((u) => String(u._id) === String(id)) || null;

  const hydratePantry = (raw, populates = []) => {
    if (!raw) return null;
    const popCreated = populates.some((p) => p.path === 'createdBy');
    const popUpdated = populates.some((p) => p.path === 'updatedBy');
    const creator = findUserRaw(raw.createdBy);
    const updater = findUserRaw(raw.updatedBy);
    return {
      ...raw,
      createdBy:
        popCreated && creator
          ? { _id: creator._id, name: creator.name, email: creator.email }
          : raw.createdBy,
      updatedBy:
        popUpdated && updater
          ? { _id: updater._id, name: updater.name, email: updater.email }
          : raw.updatedBy,
      async save() {
        const model = new PantryItem(this);
        const err = model.validateSync();
        if (err) throw err;
        const idx = pantryStore.findIndex((p) => String(p._id) === String(raw._id));
        if (idx !== -1) {
          pantryStore[idx] = {
            ...pantryStore[idx],
            name: model.name,
            normalizedName: model.normalizedName,
            quantity: model.quantity,
            unit: model.unit,
            normalizedUnit: model.normalizedUnit,
            unitGroup: model.unitGroup,
            category: model.category,
            updatedBy: this.updatedBy,
            updatedAt: new Date(),
          };
        }
        return this;
      },
    };
  };

  const hydrateGrocery = (raw, populates = []) => {
    if (!raw) return null;
    const popAssigned = populates.some((p) => p.path === 'assignedTo');
    const assignee = raw.assignedTo ? findUserRaw(raw.assignedTo) : null;
    return {
      ...raw,
      assignedTo:
        popAssigned && assignee
          ? { _id: assignee._id, name: assignee.name, email: assignee.email }
          : raw.assignedTo,
      async save() {
        const model = new GroceryItem(this);
        const err = model.validateSync();
        if (err) throw err;
        const idx = groceryStore.findIndex((g) => String(g._id) === String(raw._id));
        if (idx !== -1) {
          groceryStore[idx] = {
            ...groceryStore[idx],
            name: model.name,
            normalizedName: model.normalizedName,
            requiredQuantity: model.requiredQuantity,
            availableQuantity: model.availableQuantity,
            missingQuantity: model.missingQuantity,
            unit: model.unit,
            normalizedUnit: model.normalizedUnit,
            unitGroup: model.unitGroup,
            needsManualReview: model.needsManualReview,
            reviewReason: model.reviewReason,
            sourceMealPlans: model.sourceMealPlans,
            status: model.status,
            assignedTo: this.assignedTo,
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
    pantryStore = [];
    groceryStore = [];

    t.mock.method(User, 'findOne', (query = {}) =>
      makeChainableQuery(() =>
        usersStore.find((u) => u.email === String(query.email).toLowerCase()) || null
      )
    );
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
        return found;
      })
    );

    t.mock.method(Recipe, 'create', async (doc) => {
      const model = new Recipe(doc);
      const err = model.validateSync();
      if (err) throw err;
      const stored = {
        _id: new mongoose.Types.ObjectId(),
        ...model.toObject(),
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      recipesStore.push(stored);
      return stored;
    });
    t.mock.method(Recipe, 'findById', (id) =>
      makeChainableQuery(({ populates } = {}) => {
        const found = recipesStore.find((r) => String(r._id) === String(id));
        if (!found) return null;
        return { ...found };
      })
    );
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
      const stored = {
        _id: new mongoose.Types.ObjectId(),
        ...model.toObject(),
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      mealPlansStore.push(stored);
      return stored;
    });
    t.mock.method(MealPlan, 'findById', (id) =>
      makeChainableQuery(({ populates }) => {
        const found = mealPlansStore.find((m) => String(m._id) === String(id));
        if (!found) return null;
        const popRecipe = populates.some((p) => p.path === 'recipe');
        const recipe = recipesStore.find((r) => String(r._id) === String(found.recipe));
        return {
          ...found,
          recipe: popRecipe && recipe ? { ...recipe } : found.recipe,
        };
      })
    );
    t.mock.method(MealPlan, 'find', (filter = {}) =>
      makeChainableQuery(({ populates }) => {
        const items = mealPlansStore.filter((m) => {
          if (filter.household && String(m.household) !== String(filter.household)) return false;
          if (filter.recipe && String(m.recipe) !== String(filter.recipe)) return false;
          if (filter._id?.$in && !filter._id.$in.some((id) => String(id) === String(m._id))) {
            return false;
          }
          if (filter.date?.$gte && m.date < filter.date.$gte) return false;
          if (filter.date?.$lte && m.date > filter.date.$lte) return false;
          return true;
        });
        const popRecipe = populates.some((p) => p.path === 'recipe');
        return items.map((m) => {
          const recipe = recipesStore.find((r) => String(r._id) === String(m.recipe));
          return {
            ...m,
            recipe: popRecipe && recipe ? { ...recipe } : m.recipe,
          };
        });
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

    t.mock.method(PantryItem, 'find', (filter = {}) =>
      makeChainableQuery(({ populates, sortSpec }) => {
        let items = pantryStore.filter((p) => {
          if (filter.household?.$in) {
            if (!filter.household.$in.some((id) => String(id) === String(p.household))) {
              return false;
            }
          } else if (filter.household && String(p.household) !== String(filter.household)) {
            return false;
          }
          if (filter.category && p.category !== filter.category) return false;
          if (Array.isArray(filter.$or)) {
            const matched = filter.$or.some((cond) => {
              if (cond.name instanceof RegExp) return cond.name.test(p.name);
              if (cond.normalizedName instanceof RegExp) {
                return cond.normalizedName.test(p.normalizedName);
              }
              return false;
            });
            if (!matched) return false;
          }
          return true;
        });
        if (sortSpec?.name === 1) {
          items = [...items].sort((a, b) => a.name.localeCompare(b.name));
        }
        return items.map((p) => hydratePantry(p, populates));
      })
    );
    t.mock.method(PantryItem, 'findOne', (filter = {}) =>
      makeChainableQuery(({ populates }) => {
        const found = pantryStore.find((p) => {
          if (filter._id?.$ne && String(p._id) === String(filter._id.$ne)) return false;
          if (filter._id && !filter._id.$ne && String(p._id) !== String(filter._id)) return false;
          if (filter.household && String(p.household) !== String(filter.household)) return false;
          if (filter.normalizedName && p.normalizedName !== filter.normalizedName) return false;
          if (filter.unitGroup && p.unitGroup !== filter.unitGroup) return false;
          return true;
        });
        return hydratePantry(found, populates);
      })
    );
    t.mock.method(PantryItem, 'findById', (id) =>
      makeChainableQuery(({ populates }) => {
        const found = pantryStore.find((p) => String(p._id) === String(id));
        return hydratePantry(found, populates);
      })
    );
    t.mock.method(PantryItem, 'create', async (doc) => {
      const model = new PantryItem(doc);
      const err = model.validateSync();
      if (err) throw err;
      const stored = {
        _id: new mongoose.Types.ObjectId(),
        ...model.toObject(),
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      pantryStore.push(stored);
      return hydratePantry(stored);
    });
    t.mock.method(PantryItem, 'findOneAndDelete', async (filter = {}) => {
      const idx = pantryStore.findIndex(
        (p) =>
          String(p._id) === String(filter._id) &&
          String(p.household) === String(filter.household)
      );
      if (idx === -1) return null;
      const [removed] = pantryStore.splice(idx, 1);
      return removed;
    });

    t.mock.method(GroceryItem, 'find', (filter = {}) =>
      makeChainableQuery(({ populates, sortSpec }) => {
        let items = groceryStore.filter((g) => {
          if (filter.household && String(g.household) !== String(filter.household)) return false;
          if (filter['sourceMealPlans.mealPlan']?.$in) {
            const targetIds = filter['sourceMealPlans.mealPlan'].$in.map(String);
            const hasRef = (g.sourceMealPlans || []).some((src) =>
              targetIds.includes(String(src.mealPlan?._id ? src.mealPlan._id : src.mealPlan))
            );
            if (!hasRef) return false;
          }
          return true;
        });
        if (sortSpec?.name === 1) {
          items = [...items].sort((a, b) => a.name.localeCompare(b.name));
        }
        return items.map((g) => hydrateGrocery(g, populates));
      })
    );
    t.mock.method(GroceryItem, 'bulkWrite', async (operations = []) => {
      for (const op of operations) {
        if (!op.updateOne) continue;
        const { filter, update, upsert } = op.updateOne;
        const idx = groceryStore.findIndex((g) => {
          if (filter._id && String(g._id) !== String(filter._id)) return false;
          if (filter.household && String(g.household) !== String(filter.household)) return false;
          if (filter.normalizedName && g.normalizedName !== filter.normalizedName) return false;
          if (filter.unitGroup && g.unitGroup !== filter.unitGroup) return false;
          return true;
        });

        if (idx !== -1) {
          groceryStore[idx] = {
            ...groceryStore[idx],
            ...(update.$set || {}),
            updatedAt: new Date(),
          };
        } else if (upsert) {
          const model = new GroceryItem({
            ...(update.$setOnInsert || {}),
            ...(update.$set || {}),
          });
          const err = model.validateSync();
          if (err) throw err;
          groceryStore.push({
            _id: new mongoose.Types.ObjectId(),
            ...model.toObject(),
            createdAt: new Date(),
            updatedAt: new Date(),
          });
        }
      }
      return { ok: 1 };
    });
    t.mock.method(GroceryItem, 'findOne', (filter = {}) =>
      makeChainableQuery(({ populates }) => {
        const found = groceryStore.find(
          (g) =>
            String(g._id) === String(filter._id) &&
            String(g.household) === String(filter.household)
        );
        return hydrateGrocery(found, populates);
      })
    );
    t.mock.method(GroceryItem, 'findById', (id) =>
      makeChainableQuery(({ populates }) => {
        const found = groceryStore.find((g) => String(g._id) === String(id));
        return hydrateGrocery(found, populates);
      })
    );
    t.mock.method(GroceryItem, 'create', async (doc) => {
      const model = new GroceryItem(doc);
      const err = model.validateSync();
      if (err) throw err;
      const stored = {
        _id: new mongoose.Types.ObjectId(),
        ...model.toObject(),
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      groceryStore.push(stored);
      return hydrateGrocery(stored);
    });
    t.mock.method(GroceryItem, 'findOneAndDelete', async (filter = {}) => {
      const idx = groceryStore.findIndex(
        (g) =>
          String(g._id) === String(filter._id) &&
          String(g.household) === String(filter.household)
      );
      if (idx === -1) return null;
      const [removed] = groceryStore.splice(idx, 1);
      return removed;
    });
    t.mock.method(GroceryItem, 'deleteMany', async (filter = {}) => {
      const before = groceryStore.length;
      groceryStore = groceryStore.filter((g) => {
        if (filter.household && String(g.household) !== String(filter.household)) return true;
        if (filter.status && g.status !== filter.status) return true;
        if (filter._id?.$in && !filter._id.$in.some((id) => String(id) === String(g._id))) {
          return true;
        }
        return false;
      });
      return { deletedCount: before - groceryStore.length };
    });
    t.mock.method(IngredientPrice, 'find', () => makeChainableQuery(() => []));
    t.mock.method(HouseholdBudget, 'find', () => makeChainableQuery(() => []));
    t.mock.method(RegionalPrice, 'find', () => makeChainableQuery(() => []));
    t.mock.method(RegionalPrice, 'countDocuments', async () => 0);
  });

  afterEach((t) => {
    t.mock.restoreAll();
  });

  const setupUserAndHousehold = async (name, email, hhName) => {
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

  describe('Deterministic Ingredient Normalization & Unit Conversion Engine', () => {
    it('normalizes ingredient names across casing, whitespace, plurals, and culinary spelling aliases', () => {
      assert.equal(normalizeIngredientName('  Fresh  Tomatoes '), 'fresh tomato');
      assert.equal(normalizeIngredientName('Yoghurt'), 'yogurt');
      assert.equal(normalizeIngredientName('Green   Chillies'), 'green chili');
      assert.equal(normalizeIngredientName('Chickpeas'), 'chickpea');
      assert.equal(normalizeIngredientName('Couscous'), 'couscous');
    });

    it('prevents false-positive alias collisions for lemon curd, bean curd, and cilantro vs ground coriander', () => {
      assert.equal(normalizeIngredientName('Lemon Curd'), 'lemon curd');
      assert.equal(normalizeIngredientName('Bean Curd'), 'bean curd');
      assert.equal(normalizeIngredientName('Plain Curd'), 'yogurt');
      assert.equal(normalizeIngredientName('Fresh Cilantro'), 'cilantro');
      assert.equal(normalizeIngredientName('Coriander Leaves'), 'cilantro');
      assert.equal(normalizeIngredientName('Ground Coriander'), 'ground coriander');
      assert.notEqual(
        normalizeIngredientName('Fresh Cilantro'),
        normalizeIngredientName('Ground Coriander')
      );
      assert.notEqual(
        normalizeIngredientName('Cilantro'),
        normalizeIngredientName('Coriander')
      );
    });

    it('does not round tiny positive missing quantities down to zero', () => {
      const { missingItems, summary } = buildMissingGroceryItems({
        mealPlans: [
          {
            _id: new mongoose.Types.ObjectId(),
            date: '2026-12-17',
            mealType: 'dinner',
            servings: 2,
            recipe: {
              name: 'Seasoned Rice',
              servings: 2,
              ingredients: [
                { name: 'Salt', quantity: 1, unit: 'kg' },
                { name: 'Salt', quantity: 4, unit: 'mg' },
              ],
            },
          },
        ],
        pantryItems: [{ name: 'Salt', quantity: 1, unit: 'kg' }],
      });

      assert.equal(summary.coveredByPantryCount, 0);
      assert.equal(missingItems.length, 1);
      assert.equal(missingItems[0].unit, 'kg');
      assert.ok(missingItems[0].missingQuantity > 0);
    });

    it('converts compatible units accurately and rejects incompatible unit conversions', () => {
      assert.equal(areUnitsCompatible('kg', 'grams'), true);
      assert.equal(areUnitsCompatible('litres', 'ml'), true);
      assert.equal(areUnitsCompatible('pieces', 'ml'), false);
      assert.equal(areUnitsCompatible('cloves', 'g'), false);

      assert.equal(convertQuantity(1.5, 'kg', 'g'), 1500);
      assert.equal(convertQuantity(500, 'ml', 'l'), 0.5);
      assert.equal(convertQuantity(2, 'tbsp', 'tsp'), 6);
      assert.equal(convertQuantity(2, 'pieces', 'ml'), null);
    });

    it('aggregates across multiple meals, subtracts compatible pantry units without negatives, and flags incompatible units', () => {
      const mealPlans = [
        {
          _id: new mongoose.Types.ObjectId(),
          date: '2026-12-17',
          mealType: 'lunch',
          servings: 4,
          recipe: {
            name: 'Dal Tadka',
            servings: 2,
            ingredients: [
              { name: 'Yellow Lentils', quantity: 250, unit: 'g' },
              { name: 'Garlic', quantity: 2, unit: 'cloves' },
              { name: 'Milk', quantity: 250, unit: 'ml' },
            ],
          },
        },
        {
          _id: new mongoose.Types.ObjectId(),
          date: '2026-12-17',
          mealType: 'dinner',
          servings: 2,
          recipe: {
            name: 'Lentil Soup',
            servings: 2,
            ingredients: [
              { name: 'yellow lentils', quantity: 1, unit: 'kg' },
              { name: 'Tomatoes', quantity: 3, unit: 'pieces' },
              { name: 'Milk', quantity: 0.5, unit: 'l' },
            ],
          },
        },
      ];

      const pantryItems = [
        { name: 'Yellow Lentils', quantity: 500, unit: 'g' },
        { name: 'Tomato', quantity: 5, unit: 'pcs' },
        { name: 'Milk', quantity: 2, unit: 'bottles' },
      ];

      const { missingItems, summary } = buildMissingGroceryItems({
        mealPlans,
        pantryItems,
      });

      // Tomatoes: 3 pcs required, 5 pcs in pantry -> fully covered (0 missing, never negative!)
      assert.equal(summary.coveredByPantryCount, 1);
      assert.equal(missingItems.some((i) => i.normalizedName === 'tomato'), false);

      // Lentils: (250*2 = 500g) + 1kg (1000g) = 1500g -> 1.5kg required, 500g (0.5kg) in pantry -> 1kg missing
      const lentils = missingItems.find((i) => i.normalizedName === 'yellow lentil');
      assert.ok(lentils);
      assert.equal(lentils.unit, 'kg');
      assert.equal(lentils.requiredQuantity, 1.5);
      assert.equal(lentils.availableQuantity, 0.5);
      assert.equal(lentils.missingQuantity, 1);
      assert.equal(lentils.sourceMealPlans.length, 2);

      // Milk: 500ml + 500ml = 1000ml -> 1l required; pantry has 2 bottles (incompatible) -> flagged for manual review
      const milk = missingItems.find((i) => i.normalizedName === 'milk');
      assert.ok(milk);
      assert.equal(milk.unit, 'l');
      assert.equal(milk.requiredQuantity, 1);
      assert.equal(milk.availableQuantity, 0);
      assert.equal(milk.missingQuantity, 1);
      assert.equal(milk.needsManualReview, true);
      assert.match(milk.reviewReason, /incompatible unit/i);
    });
  });

  describe('Pantry CRUD, Duplicates, Validation & Household Isolation', () => {
    it('supports pantry creation, search/filter, update, deletion, duplicate handling, and merge', async () => {
      const owner = await setupUserAndHousehold('Owner', 'pantry-owner@example.com', 'Kitchen A');

      // Create pantry item
      const createRes = await request(app)
        .post(`/api/households/${owner.household.id}/pantry`)
        .set('Authorization', `Bearer ${owner.token}`)
        .send({ name: 'Basmati Rice', quantity: 2, unit: 'kg', category: 'grains' });
      assert.equal(createRes.status, 201);
      assert.equal(createRes.body.data.item.normalizedName, 'basmati rice');
      assert.equal(createRes.body.data.item.unit, 'kg');

      // Duplicate with compatible unit (grams) without merge -> 409
      const dupRes = await request(app)
        .post(`/api/households/${owner.household.id}/pantry`)
        .set('Authorization', `Bearer ${owner.token}`)
        .send({ name: '  basmati   rice ', quantity: 500, unit: 'grams', category: 'grains' });
      assert.equal(dupRes.status, 409);

      // Duplicate with merge: true converts 500g -> 0.5kg and merges to 2.5kg
      const mergeRes = await request(app)
        .post(`/api/households/${owner.household.id}/pantry`)
        .set('Authorization', `Bearer ${owner.token}`)
        .send({ name: 'Basmati Rice', quantity: 500, unit: 'g', merge: true });
      assert.equal(mergeRes.status, 200);
      assert.equal(mergeRes.body.data.merged, true);
      assert.equal(mergeRes.body.data.item.quantity, 2.5);
      assert.equal(mergeRes.body.data.item.unit, 'kg');

      // Same ingredient with incompatible unit (packets) is allowed separately
      const packetRes = await request(app)
        .post(`/api/households/${owner.household.id}/pantry`)
        .set('Authorization', `Bearer ${owner.token}`)
        .send({ name: 'Basmati Rice', quantity: 1, unit: 'packet', category: 'grains' });
      assert.equal(packetRes.status, 201);

      // List & search
      const searchRes = await request(app)
        .get(`/api/households/${owner.household.id}/pantry?search=rice&category=grains`)
        .set('Authorization', `Bearer ${owner.token}`);
      assert.equal(searchRes.status, 200);
      assert.equal(searchRes.body.data.items.length, 2);

      // Update quantity
      const itemId = createRes.body.data.item.id;
      const updateRes = await request(app)
        .patch(`/api/households/${owner.household.id}/pantry/${itemId}`)
        .set('Authorization', `Bearer ${owner.token}`)
        .send({ quantity: 3 });
      assert.equal(updateRes.status, 200);
      assert.equal(updateRes.body.data.item.quantity, 3);

      // Invalid input -> 400
      const invalidRes = await request(app)
        .post(`/api/households/${owner.household.id}/pantry`)
        .set('Authorization', `Bearer ${owner.token}`)
        .send({ name: 'Salt', quantity: -5, category: 'invalid-cat' });
      assert.equal(invalidRes.status, 400);

      // Delete item
      const deleteRes = await request(app)
        .delete(`/api/households/${owner.household.id}/pantry/${itemId}`)
        .set('Authorization', `Bearer ${owner.token}`);
      assert.equal(deleteRes.status, 200);
    });

    it('enforces household isolation and membership authorization across pantry and grocery endpoints', async () => {
      const ownerA = await setupUserAndHousehold('Owner A', 'a@example.com', 'Home A');
      const outsider = await setupUserAndHousehold('Outsider', 'b@example.com', 'Home B');

      const itemA = await request(app)
        .post(`/api/households/${ownerA.household.id}/pantry`)
        .set('Authorization', `Bearer ${ownerA.token}`)
        .send({ name: 'Onions', quantity: 4, unit: 'pieces', category: 'produce' });
      const itemIdA = itemA.body.data.item.id;

      // Unauthenticated -> 401
      const unauth = await request(app).get(`/api/households/${ownerA.household.id}/pantry`);
      assert.equal(unauth.status, 401);

      // Outsider accessing Home A pantry/grocery -> 403
      const outsiderPantry = await request(app)
        .get(`/api/households/${ownerA.household.id}/pantry`)
        .set('Authorization', `Bearer ${outsider.token}`);
      assert.equal(outsiderPantry.status, 403);

      const outsiderGrocery = await request(app)
        .post(`/api/households/${ownerA.household.id}/grocery-list/generate`)
        .set('Authorization', `Bearer ${outsider.token}`)
        .send({});
      assert.equal(outsiderGrocery.status, 403);

      // Cross-household IDOR: outsider trying to delete Home A's item via Home B's URL -> 404
      const crossDelete = await request(app)
        .delete(`/api/households/${outsider.household.id}/pantry/${itemIdA}`)
        .set('Authorization', `Bearer ${outsider.token}`);
      assert.equal(crossDelete.status, 404);
    });
  });

  describe('Grocery List Generation, Status, Assignment & Safe Regeneration', () => {
    it('generates missing groceries from meal plans, updates status/assignment without pantry deduction, and regenerates without duplicates', async () => {
      const owner = await setupUserAndHousehold('Owner', 'g-owner@example.com', 'Shared Flat');
      const memberReg = await request(app).post('/api/auth/register').send({
        name: 'Flatmate',
        email: 'flatmate@example.com',
        password: 'Password123!',
      });
      const memberToken = memberReg.body.data.token;
      const memberId = memberReg.body.data.user.id;

      await request(app)
        .post('/api/households/join')
        .set('Authorization', `Bearer ${memberToken}`)
        .send({ inviteCode: owner.household.inviteCode });

      const outsider = await setupUserAndHousehold('Outsider', 'g-out@example.com', 'Other Flat');

      // Create recipe and schedule 2 meal plans
      const recipeRes = await request(app)
        .post('/api/recipes')
        .set('Authorization', `Bearer ${owner.token}`)
        .send({
          name: 'Chicken Curry',
          category: 'dinner',
          cuisine: 'South Asian',
          preparationTime: 15,
          cookingTime: 30,
          servings: 2,
          ingredients: [
            { name: 'Chicken', quantity: 500, unit: 'g' },
            { name: 'Onions', quantity: 2, unit: 'pieces' },
          ],
          instructions: ['Cook chicken with onions and spices.'],
        });
      const recipeId = recipeRes.body.data.recipe.id;

      const mp1 = await request(app)
        .post(`/api/households/${owner.household.id}/meal-plans`)
        .set('Authorization', `Bearer ${owner.token}`)
        .send({ recipeId, date: '2026-12-17', mealType: 'dinner', servings: 4 });
      assert.equal(mp1.status, 201);

      // Add partial pantry inventory: 250g Chicken (needs 1000g total -> 750g missing)
      const chickenPantryRes = await request(app)
        .post(`/api/households/${owner.household.id}/pantry`)
        .set('Authorization', `Bearer ${owner.token}`)
        .send({ name: 'Chicken', quantity: 250, unit: 'g', category: 'protein' });
      const chickenPantryId = chickenPantryRes.body.data.item.id;

      // Generate grocery list
      const gen1 = await request(app)
        .post(`/api/households/${owner.household.id}/grocery-list/generate`)
        .set('Authorization', `Bearer ${memberToken}`)
        .send({ mealPlanIds: [mp1.body.data.mealPlan.id] });
      assert.equal(gen1.status, 200);
      assert.equal(gen1.body.data.counts.total, 2);

      const chickenItem = gen1.body.data.items.find((i) => i.normalizedName === 'chicken');
      assert.equal(chickenItem.requiredQuantity, 1000);
      assert.equal(chickenItem.availableQuantity, 250);
      assert.equal(chickenItem.missingQuantity, 750);
      assert.equal(chickenItem.status, 'pending');

      const onionItem = gen1.body.data.items.find((i) => i.normalizedName === 'onion');
      assert.equal(onionItem.requiredQuantity, 4);
      assert.equal(onionItem.missingQuantity, 4);

      // Cannot assign to outsider (non-member) -> 400
      const badAssign = await request(app)
        .patch(`/api/households/${owner.household.id}/grocery-list/${onionItem.id}`)
        .set('Authorization', `Bearer ${owner.token}`)
        .send({ assignedTo: outsider.user.id });
      assert.equal(badAssign.status, 400);

      // Assign to household member and mark Chicken purchased
      const patchRes = await request(app)
        .patch(`/api/households/${owner.household.id}/grocery-list/${chickenItem.id}`)
        .set('Authorization', `Bearer ${owner.token}`)
        .send({ status: 'purchased', assignedTo: memberId });
      assert.equal(patchRes.status, 200);
      assert.equal(patchRes.body.data.item.status, 'purchased');
      assert.equal(patchRes.body.data.item.assignedTo.id, memberId);

      // Marking purchased MUST NOT auto-deduct pantry inventory
      const pantryCheck = await request(app)
        .get(`/api/households/${owner.household.id}/pantry`)
        .set('Authorization', `Bearer ${owner.token}`);
      const chickenAfter = pantryCheck.body.data.items.find((i) => i.id === chickenPantryId);
      assert.equal(chickenAfter.quantity, 250);

      // Update pantry: add Onions to pantry (4 pieces -> fully covered!) and increase Chicken in pantry to 600g
      await request(app)
        .post(`/api/households/${owner.household.id}/pantry`)
        .set('Authorization', `Bearer ${owner.token}`)
        .send({ name: 'Onions', quantity: 4, unit: 'pieces', category: 'produce' });
      await request(app)
        .patch(`/api/households/${owner.household.id}/pantry/${chickenPantryId}`)
        .set('Authorization', `Bearer ${owner.token}`)
        .send({ quantity: 600 });

      // Regenerate grocery list -> no duplicates, stale covered pending item (Onions) removed, Chicken updated with preserved assignment!
      const gen2 = await request(app)
        .post(`/api/households/${owner.household.id}/grocery-list/generate`)
        .set('Authorization', `Bearer ${owner.token}`)
        .send({ mealPlanIds: [mp1.body.data.mealPlan.id] });
      assert.equal(gen2.status, 200);
      assert.equal(gen2.body.data.items.length, 1);
      assert.equal(gen2.body.data.items[0].normalizedName, 'chicken');
      assert.equal(gen2.body.data.items[0].availableQuantity, 600);
      assert.equal(gen2.body.data.items[0].missingQuantity, 400);
      assert.equal(gen2.body.data.items[0].assignedTo.id, memberId);

      // Invalid generate payload (empty mealPlanIds) -> 400
      const invalidGen = await request(app)
        .post(`/api/households/${owner.household.id}/grocery-list/generate`)
        .set('Authorization', `Bearer ${owner.token}`)
        .send({ mealPlanIds: [] });
      assert.equal(invalidGen.status, 400);
    });

    it('compares purchased missing quantities in base units across display-unit switches (800 g -> 1.3 kg and 1.5 kg -> 800 g)', async () => {
      const owner = await setupUserAndHousehold('Unit User', 'unit-comp@example.com', 'Unit Home');

      const rGrams = await request(app)
        .post('/api/recipes')
        .set('Authorization', `Bearer ${owner.token}`)
        .send({
          name: 'Roast Chicken A',
          category: 'dinner',
          preparationTime: 10,
          cookingTime: 30,
          servings: 2,
          ingredients: [{ name: 'Chicken', quantity: 800, unit: 'g' }],
          instructions: ['Roast chicken.'],
        });

      const rHalfKg = await request(app)
        .post('/api/recipes')
        .set('Authorization', `Bearer ${owner.token}`)
        .send({
          name: 'Roast Chicken B',
          category: 'dinner',
          preparationTime: 10,
          cookingTime: 30,
          servings: 2,
          ingredients: [{ name: 'Chicken', quantity: 0.5, unit: 'kg' }],
          instructions: ['Roast more chicken.'],
        });

      const rPointSevenKg = await request(app)
        .post('/api/recipes')
        .set('Authorization', `Bearer ${owner.token}`)
        .send({
          name: 'Roast Chicken C',
          category: 'dinner',
          preparationTime: 10,
          cookingTime: 30,
          servings: 2,
          ingredients: [{ name: 'Chicken', quantity: 0.7, unit: 'kg' }],
          instructions: ['Roast even more chicken.'],
        });

      // Scenario 1: 800 g purchased -> add 0.5 kg -> 1.3 kg (1300 g > 800 g) => resets to pending
      await request(app)
        .post(`/api/households/${owner.household.id}/meal-plans`)
        .set('Authorization', `Bearer ${owner.token}`)
        .send({
          recipeId: rGrams.body.data.recipe.id,
          date: '2026-12-17',
          mealType: 'dinner',
          servings: 2,
        });

      const genA = await request(app)
        .post(`/api/households/${owner.household.id}/grocery-list/generate`)
        .set('Authorization', `Bearer ${owner.token}`)
        .send({});
      assert.equal(genA.body.data.items[0].unit, 'g');
      assert.equal(genA.body.data.items[0].missingQuantity, 800);

      const itemId = genA.body.data.items[0].id;
      await request(app)
        .patch(`/api/households/${owner.household.id}/grocery-list/${itemId}`)
        .set('Authorization', `Bearer ${owner.token}`)
        .send({ status: 'purchased' });

      const mpB = await request(app)
        .post(`/api/households/${owner.household.id}/meal-plans`)
        .set('Authorization', `Bearer ${owner.token}`)
        .send({
          recipeId: rHalfKg.body.data.recipe.id,
          date: '2026-12-18',
          mealType: 'dinner',
          servings: 2,
        });

      const genIncrease = await request(app)
        .post(`/api/households/${owner.household.id}/grocery-list/generate`)
        .set('Authorization', `Bearer ${owner.token}`)
        .send({});
      assert.equal(genIncrease.body.data.items[0].unit, 'kg');
      assert.equal(genIncrease.body.data.items[0].missingQuantity, 1.3);
      assert.equal(genIncrease.body.data.items[0].status, 'pending');

      // Scenario 2: 1.5 kg marked purchased -> remove 0.7 kg meal -> 800 g (800 g < 1500 g) => stays purchased
      await request(app)
        .delete(`/api/households/${owner.household.id}/meal-plans/${mpB.body.data.mealPlan.id}`)
        .set('Authorization', `Bearer ${owner.token}`);
      const mpC = await request(app)
        .post(`/api/households/${owner.household.id}/meal-plans`)
        .set('Authorization', `Bearer ${owner.token}`)
        .send({
          recipeId: rPointSevenKg.body.data.recipe.id,
          date: '2026-12-18',
          mealType: 'dinner',
          servings: 2,
        });

      const genOnePointFive = await request(app)
        .post(`/api/households/${owner.household.id}/grocery-list/generate`)
        .set('Authorization', `Bearer ${owner.token}`)
        .send({});
      assert.equal(genOnePointFive.body.data.items[0].unit, 'kg');
      assert.equal(genOnePointFive.body.data.items[0].missingQuantity, 1.5);

      await request(app)
        .patch(`/api/households/${owner.household.id}/grocery-list/${itemId}`)
        .set('Authorization', `Bearer ${owner.token}`)
        .send({ status: 'purchased' });

      await request(app)
        .delete(`/api/households/${owner.household.id}/meal-plans/${mpC.body.data.mealPlan.id}`)
        .set('Authorization', `Bearer ${owner.token}`);

      const genDecrease = await request(app)
        .post(`/api/households/${owner.household.id}/grocery-list/generate`)
        .set('Authorization', `Bearer ${owner.token}`)
        .send({});
      assert.equal(genDecrease.body.data.items[0].unit, 'g');
      assert.equal(genDecrease.body.data.items[0].missingQuantity, 800);
      assert.equal(genDecrease.body.data.items[0].status, 'purchased');
    });

    it('preserves unrelated items on partial-scope regeneration (weekStart and mealPlanIds) and removes stale items on full regeneration', async () => {
      const owner = await setupUserAndHousehold('Scope User', 'scope@example.com', 'Scope Home');

      const r1 = await request(app)
        .post('/api/recipes')
        .set('Authorization', `Bearer ${owner.token}`)
        .send({
          name: 'Week 1 Tomato Salad',
          category: 'lunch',
          preparationTime: 10,
          cookingTime: 0,
          servings: 2,
          ingredients: [
            { name: 'Tomatoes', quantity: 3, unit: 'pieces' },
            { name: 'Onions', quantity: 2, unit: 'pieces' },
          ],
          instructions: ['Chop and mix.'],
        });

      const r2 = await request(app)
        .post('/api/recipes')
        .set('Authorization', `Bearer ${owner.token}`)
        .send({
          name: 'Week 2 Garlic Stir Fry',
          category: 'dinner',
          preparationTime: 10,
          cookingTime: 15,
          servings: 2,
          ingredients: [
            { name: 'Garlic', quantity: 4, unit: 'cloves' },
            { name: 'Onions', quantity: 3, unit: 'pieces' },
          ],
          instructions: ['Stir fry.'],
        });

      // Week 1 meal (2026-12-16) and Week 2 meal (2026-12-22)
      const mpWeek1 = await request(app)
        .post(`/api/households/${owner.household.id}/meal-plans`)
        .set('Authorization', `Bearer ${owner.token}`)
        .send({
          recipeId: r1.body.data.recipe.id,
          date: '2026-12-16',
          mealType: 'lunch',
          servings: 2,
        });

      const mpWeek2 = await request(app)
        .post(`/api/households/${owner.household.id}/meal-plans`)
        .set('Authorization', `Bearer ${owner.token}`)
        .send({
          recipeId: r2.body.data.recipe.id,
          date: '2026-12-22',
          mealType: 'dinner',
          servings: 2,
        });

      // Generate Week 1 first
      const genW1 = await request(app)
        .post(`/api/households/${owner.household.id}/grocery-list/generate`)
        .set('Authorization', `Bearer ${owner.token}`)
        .send({ weekStart: '2026-12-14' });
      assert.equal(genW1.status, 200);
      assert.equal(genW1.body.data.items.length, 2);

      // Regenerate Week 2 -> Week 1 Tomatoes preserved, Week 2 Garlic added, Onions merged (2 + 3 = 5)
      const genW2 = await request(app)
        .post(`/api/households/${owner.household.id}/grocery-list/generate`)
        .set('Authorization', `Bearer ${owner.token}`)
        .send({ weekStart: '2026-12-21' });
      assert.equal(genW2.status, 200);
      assert.equal(genW2.body.data.items.length, 3);
      const tomato = genW2.body.data.items.find((i) => i.normalizedName === 'tomato');
      const garlic = genW2.body.data.items.find((i) => i.normalizedName === 'garlic');
      const onion = genW2.body.data.items.find((i) => i.normalizedName === 'onion');
      assert.equal(tomato.missingQuantity, 3);
      assert.equal(garlic.missingQuantity, 4);
      assert.equal(onion.missingQuantity, 5);
      assert.equal(onion.sourceMealPlans.length, 2);

      // Regenerate selected mealPlanIds: [mpWeek2] after pantry covers Garlic -> Garlic removed, Week 1 Tomato untouched!
      await request(app)
        .post(`/api/households/${owner.household.id}/pantry`)
        .set('Authorization', `Bearer ${owner.token}`)
        .send({ name: 'Garlic', quantity: 4, unit: 'cloves', category: 'produce' });

      const genSelected = await request(app)
        .post(`/api/households/${owner.household.id}/grocery-list/generate`)
        .set('Authorization', `Bearer ${owner.token}`)
        .send({ mealPlanIds: [mpWeek2.body.data.mealPlan.id] });
      assert.equal(genSelected.status, 200);
      assert.equal(genSelected.body.data.items.some((i) => i.normalizedName === 'tomato'), true);
      assert.equal(genSelected.body.data.items.some((i) => i.normalizedName === 'garlic'), false);

      // Full household regeneration after adding Tomatoes to pantry removes stale pending Tomato
      await request(app)
        .post(`/api/households/${owner.household.id}/pantry`)
        .set('Authorization', `Bearer ${owner.token}`)
        .send({ name: 'Tomatoes', quantity: 5, unit: 'pieces', category: 'produce' });

      const genFull = await request(app)
        .post(`/api/households/${owner.household.id}/grocery-list/generate`)
        .set('Authorization', `Bearer ${owner.token}`)
        .send({});
      assert.equal(genFull.status, 200);
      assert.equal(genFull.body.data.items.length, 1);
      assert.equal(genFull.body.data.items[0].normalizedName, 'onion');
      assert.ok(mpWeek1.body.data.mealPlan.id);
    });

    it('handles concurrent grocery generation and retries safely on 11000 duplicate-key errors', async (t) => {
      const owner = await setupUserAndHousehold('Race User', 'race@example.com', 'Race Home');

      const r = await request(app)
        .post('/api/recipes')
        .set('Authorization', `Bearer ${owner.token}`)
        .send({
          name: 'Omelette',
          category: 'breakfast',
          preparationTime: 5,
          cookingTime: 5,
          servings: 2,
          ingredients: [{ name: 'Eggs', quantity: 4, unit: 'pieces' }],
          instructions: ['Whisk and cook eggs.'],
        });

      await request(app)
        .post(`/api/households/${owner.household.id}/meal-plans`)
        .set('Authorization', `Bearer ${owner.token}`)
        .send({
          recipeId: r.body.data.recipe.id,
          date: '2026-12-17',
          mealType: 'breakfast',
          servings: 2,
        });

      // Concurrent generate calls produce exactly 1 item without failing
      const [c1, c2] = await Promise.all([
        request(app)
          .post(`/api/households/${owner.household.id}/grocery-list/generate`)
          .set('Authorization', `Bearer ${owner.token}`)
          .send({}),
        request(app)
          .post(`/api/households/${owner.household.id}/grocery-list/generate`)
          .set('Authorization', `Bearer ${owner.token}`)
          .send({}),
      ]);
      assert.equal(c1.status, 200);
      assert.equal(c2.status, 200);
      assert.equal(groceryStore.length, 1);

      // Simulate transient 11000 on first bulkWrite attempt -> retries and succeeds
      const origBulkWrite = GroceryItem.bulkWrite;
      let attempts = 0;
      t.mock.method(GroceryItem, 'bulkWrite', async (...args) => {
        attempts += 1;
        if (attempts === 1) {
          const dupErr = new Error('E11000 duplicate key error');
          dupErr.code = 11000;
          throw dupErr;
        }
        return origBulkWrite.apply(GroceryItem, args);
      });

      const retryRes = await request(app)
        .post(`/api/households/${owner.household.id}/grocery-list/generate`)
        .set('Authorization', `Bearer ${owner.token}`)
        .send({});
      assert.equal(retryRes.status, 200);
      assert.equal(attempts, 2);
    });

    it('cleans up grocery sourceMealPlans when deleting a MealPlan or Recipe without deleting unrelated items', async () => {
      const owner = await setupUserAndHousehold('Cleanup User', 'cleanup@example.com', 'Cleanup Home');

      const rA = await request(app)
        .post('/api/recipes')
        .set('Authorization', `Bearer ${owner.token}`)
        .send({
          name: 'Pasta A',
          category: 'dinner',
          preparationTime: 10,
          cookingTime: 15,
          servings: 2,
          ingredients: [
            { name: 'Pasta', quantity: 200, unit: 'g' },
            { name: 'Garlic', quantity: 2, unit: 'cloves' },
          ],
          instructions: ['Boil pasta.'],
        });

      const rB = await request(app)
        .post('/api/recipes')
        .set('Authorization', `Bearer ${owner.token}`)
        .send({
          name: 'Bread B',
          category: 'breakfast',
          preparationTime: 5,
          cookingTime: 5,
          servings: 2,
          ingredients: [
            { name: 'Garlic', quantity: 3, unit: 'cloves' },
            { name: 'Butter', quantity: 50, unit: 'g' },
          ],
          instructions: ['Toast bread with garlic butter.'],
        });

      const mpA = await request(app)
        .post(`/api/households/${owner.household.id}/meal-plans`)
        .set('Authorization', `Bearer ${owner.token}`)
        .send({
          recipeId: rA.body.data.recipe.id,
          date: '2026-12-17',
          mealType: 'dinner',
          servings: 2,
        });

      const mpB = await request(app)
        .post(`/api/households/${owner.household.id}/meal-plans`)
        .set('Authorization', `Bearer ${owner.token}`)
        .send({
          recipeId: rB.body.data.recipe.id,
          date: '2026-12-18',
          mealType: 'breakfast',
          servings: 2,
        });

      await request(app)
        .post(`/api/households/${owner.household.id}/grocery-list/generate`)
        .set('Authorization', `Bearer ${owner.token}`)
        .send({});
      assert.equal(groceryStore.length, 3); // Pasta, Garlic (2+3=5), Butter

      // Delete mpA -> Pasta removed (no sources left), Garlic updated to 3 cloves (mpB only), Butter untouched
      const delMpA = await request(app)
        .delete(`/api/households/${owner.household.id}/meal-plans/${mpA.body.data.mealPlan.id}`)
        .set('Authorization', `Bearer ${owner.token}`);
      assert.equal(delMpA.status, 200);

      const afterMpDel = await request(app)
        .get(`/api/households/${owner.household.id}/grocery-list`)
        .set('Authorization', `Bearer ${owner.token}`);
      assert.equal(afterMpDel.body.data.items.length, 2);
      assert.equal(afterMpDel.body.data.items.some((i) => i.normalizedName === 'pasta'), false);
      const garlicAfterMp = afterMpDel.body.data.items.find((i) => i.normalizedName === 'garlic');
      assert.equal(garlicAfterMp.missingQuantity, 3);
      assert.equal(garlicAfterMp.sourceMealPlans.length, 1);

      // Delete Recipe rB -> deletes mpB and cleans up Garlic & Butter
      const delRecipeB = await request(app)
        .delete(`/api/recipes/${rB.body.data.recipe.id}`)
        .set('Authorization', `Bearer ${owner.token}`);
      assert.equal(delRecipeB.status, 200);

      const afterRecipeDel = await request(app)
        .get(`/api/households/${owner.household.id}/grocery-list`)
        .set('Authorization', `Bearer ${owner.token}`);
      assert.equal(afterRecipeDel.body.data.items.length, 0);
      assert.ok(mpB.body.data.mealPlan.id);
    });

    it('returns clear 409 message on compound index duplicate-key (11000) errors', async (t) => {
      const owner = await setupUserAndHousehold('Dup User', 'dup11000@example.com', 'Dup Home');

      t.mock.method(PantryItem, 'create', async () => {
        const err = new Error('E11000 duplicate key error collection');
        err.code = 11000;
        err.keyPattern = { household: 1, normalizedName: 1, unitGroup: 1 };
        throw err;
      });

      const res = await request(app)
        .post(`/api/households/${owner.household.id}/pantry`)
        .set('Authorization', `Bearer ${owner.token}`)
        .send({ name: 'Sugar', quantity: 1, unit: 'kg', category: 'pantry' });

      assert.equal(res.status, 409);
      assert.equal(
        res.body.message,
        'An ingredient with a compatible unit already exists in this household.'
      );
    });
  });
});
