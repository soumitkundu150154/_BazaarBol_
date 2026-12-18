import { afterEach, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import request from 'supertest';

process.env.JWT_SECRET = 'test-only-jwt-secret-key-for-bazaarbol-auto-pricing';
process.env.JWT_EXPIRES_IN = '1h';
process.env.NODE_ENV = 'test';

import app from '../src/app.js';
import { buildRegionalSeedDocuments } from '../src/data/indianRegionalPrices.js';
import GroceryItem from '../src/models/GroceryItem.js';
import Household from '../src/models/Household.js';
import HouseholdBudget from '../src/models/HouseholdBudget.js';
import IngredientPrice from '../src/models/IngredientPrice.js';
import MealPlan from '../src/models/MealPlan.js';
import PantryItem from '../src/models/PantryItem.js';
import Recipe from '../src/models/Recipe.js';
import RegionalPrice from '../src/models/RegionalPrice.js';
import User from '../src/models/User.js';
import { createCustomRetailApiAdapter, parseProductPackSize, selectBestRelevantProduct } from '../src/pricing/adapters/customRetailApiAdapter.js';
import { createDataGovInAdapter } from '../src/pricing/adapters/dataGovInAdapter.js';
import { createPriceResolver } from '../src/pricing/priceResolver.js';
import {
  calculateRecipeCost,
  calculateRecipeShoppingList,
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
  const actual =
    docVal && typeof docVal === 'object' && docVal._id ? docVal._id : docVal;
  if (expected && typeof expected === 'object' && expected.$ne !== undefined) {
    return String(actual) !== String(expected.$ne);
  }
  return String(actual) === String(expected);
};

describe('M5 Upgrade — Live Market Adapters, Package Parsing & Relevance Matching', () => {
  it('parses package sizes and selects relevant available retail products over out-of-stock or mismatched items', () => {
    assert.deepEqual(
      {
        qty: parseProductPackSize({ productName: 'Tata Sampann Toor Dal 500 g' }).quantity,
        unit: parseProductPackSize({ productName: 'Tata Sampann Toor Dal 500 g' }).unit,
      },
      { qty: 500, unit: 'g' }
    );

    const best = selectBestRelevantProduct({
      normalizedName: 'paneer',
      preferredUnit: 'g',
      products: [
        {
          productName: 'Out of Stock Cheap Paneer 500 g',
          priceAmount: 50,
          packQuantity: 500,
          packUnit: 'g',
          available: false,
        },
        {
          productName: 'Paneer Masala Spice Mix 100 ml', // Wrong unit group
          priceAmount: 40,
          packQuantity: 100,
          packUnit: 'ml',
          available: true,
        },
        {
          productName: 'Amul Malai Fresh Paneer 500 g',
          priceAmount: 215,
          packQuantity: 500,
          packUnit: 'g',
          retailer: 'Retail Partner',
          productUrl: 'https://example.com/amul-paneer',
          available: true,
        },
      ],
    });

    assert.ok(best);
    assert.equal(best.title, 'Amul Malai Fresh Paneer 500 g');
    assert.equal(best.price, 215);
    assert.equal(best.pack.quantity, 500);
    assert.equal(best.pack.unit, 'g');
  });

  it('calls data.gov.in Agmarknet adapter, converts modal_price per Quintal cleanly, and handles failures gracefully', async () => {
    const adapter = createDataGovInAdapter({
      apiKey: 'test-ogd-key',
      fetchFn: async () => ({
        ok: true,
        status: 200,
        json: async () => ({
          records: [
            {
              state: 'Karnataka',
              district: 'Bengaluru',
              market: 'Binny Mills',
              commodity: 'Onion',
              variety: 'Red',
              modal_price: '4200', // Rs 4200 / Quintal => Rs 42 / kg
            },
          ],
        }),
      }),
    });

    const hit = await adapter.lookupPrice({
      name: 'Onion',
      normalizedName: 'onion',
      unit: 'g',
      location: { country: 'India', state: 'Karnataka', city: 'Bengaluru' },
    });
    assert.equal(hit.matched, true);
    assert.equal(hit.entry.priceAmount, 42);
    assert.equal(hit.entry.basisQuantity, 1);
    assert.equal(hit.entry.basisUnit, 'kg');
    assert.equal(hit.entry.priceType, 'live_market');

    const failedAdapter = createDataGovInAdapter({
      apiKey: 'test-ogd-key',
      fetchFn: async () => {
        throw new Error('Network timeout');
      },
    });
    const miss = await failedAdapter.lookupPrice({
      name: 'Onion',
      normalizedName: 'onion',
      unit: 'g',
    });
    assert.equal(miss.matched, false);
    assert.equal(miss.reason, 'provider_request_failed');

    const retailAdapter = createCustomRetailApiAdapter({
      apiUrl: 'https://retail.example.com/prices',
      apiKey: 'partner-key',
      fetchFn: async () => ({
        ok: true,
        status: 200,
        json: async () => ({
          products: [
            {
              productName: 'Basmati Rice 1 kg',
              priceAmount: 130,
              currency: 'INR',
              retailer: 'CityMart',
              productUrl: 'https://citymart.example.com/rice',
              available: true,
            },
          ],
        }),
      }),
    });
    const retailHit = await retailAdapter.lookupPrice({
      name: 'Basmati Rice',
      normalizedName: 'basmati rice',
      unit: 'g',
      location: { country: 'India', city: 'Mumbai', pincode: '400001' },
    });
    assert.equal(retailHit.matched, true);
    assert.equal(retailHit.entry.retailer, 'CityMart');
    assert.equal(retailHit.entry.priceAmount, 130);
  });
});

describe('M5 Upgrade — Automatic Regional Fallback, Caching, Overrides, Restore & Location', () => {
  let usersStore = [];
  let householdsStore = [];
  let recipesStore = [];
  let mealPlansStore = [];
  let pantryStore = [];
  let groceryStore = [];
  let pricesStore = [];
  let budgetsStore = [];
  let regionalStore = [];

  const createMember = async (name, email, location = {}) => {
    const passwordHash = await bcrypt.hash('Password123!', 4);
    const userId = new mongoose.Types.ObjectId();
    const userDoc = {
      _id: userId,
      name,
      email,
      password: passwordHash,
      async comparePassword(candidate) {
        return bcrypt.compare(candidate, this.password);
      },
    };
    const householdId = new mongoose.Types.ObjectId();
    const householdDoc = {
      _id: householdId,
      name: `${name}'s Home`,
      inviteCode: `LOC${String(householdsStore.length + 1).padStart(5, '0')}`,
      createdBy: userId,
      pricingLocation: {
        country: location.country || 'India',
        state: location.state || '',
        city: location.city || '',
        pincode: location.pincode || '',
        currency: location.currency || 'INR',
      },
      members: [{ user: userId, role: 'owner', joinedAt: new Date() }],
    };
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
    regionalStore = buildRegionalSeedDocuments().map((d) => ({
      _id: new mongoose.Types.ObjectId(),
      ...d,
    }));

    User.findOne = (q) =>
      makeChainableQuery(
        () => usersStore.find((u) => (q.email ? u.email === q.email : false)) || null
      );
    User.findById = (id) =>
      makeChainableQuery(
        () => usersStore.find((u) => String(u._id) === String(id)) || null
      );

    Household.findById = (id) =>
      makeChainableQuery(
        () => householdsStore.find((h) => String(h._id) === String(id)) || null
      );
    Household.findByIdAndUpdate = (id, update) =>
      makeChainableQuery(() => {
        const hh = householdsStore.find((h) => String(h._id) === String(id));
        if (!hh) return null;
        if (update?.$set) Object.assign(hh, update.$set);
        return hh;
      });

    Recipe.findById = (id) =>
      makeChainableQuery(
        () => recipesStore.find((r) => String(r._id) === String(id)) || null
      );
    MealPlan.find = (f = {}) =>
      makeChainableQuery(() =>
        mealPlansStore.filter((m) => !f.household || matchesId(m.household, f.household))
      );
    PantryItem.find = (f = {}) =>
      makeChainableQuery(() =>
        pantryStore.filter((p) => !f.household || matchesId(p.household, f.household))
      );
    GroceryItem.find = (f = {}) =>
      makeChainableQuery(() =>
        groceryStore.filter((g) => !f.household || matchesId(g.household, f.household))
      );
    HouseholdBudget.find = (f = {}) =>
      makeChainableQuery(() =>
        budgetsStore.filter((b) => !f.household || matchesId(b.household, f.household))
      );

    RegionalPrice.countDocuments = async () => regionalStore.length;
    RegionalPrice.find = (filter = {}) =>
      makeChainableQuery(() =>
        regionalStore.filter((r) => {
          if (filter.normalizedName?.$in) {
            return filter.normalizedName.$in.includes(r.normalizedName);
          }
          if (filter.$or) {
            return filter.$or.some(
              (c) =>
                (c.name && c.name.test(r.name)) ||
                (c.normalizedName && c.normalizedName.test(r.normalizedName))
            );
          }
          return true;
        })
      );

    IngredientPrice.find = (filter = {}) =>
      makeChainableQuery(() =>
        pricesStore.filter((p) => {
          if (filter.household && !matchesId(p.household, filter.household)) return false;
          if (filter.$or) {
            return filter.$or.some(
              (c) =>
                (c.name && c.name.test(p.name)) ||
                (c.normalizedName && c.normalizedName.test(p.normalizedName))
            );
          }
          return true;
        })
      );
    IngredientPrice.findById = (id) =>
      makeChainableQuery(
        () => pricesStore.find((p) => String(p._id) === String(id)) || null
      );
    IngredientPrice.findOne = (filter = {}) =>
      makeChainableQuery(
        () =>
          pricesStore.find((p) => {
            if (filter._id && !matchesId(p._id, filter._id)) return false;
            if (filter.household && !matchesId(p.household, filter.household)) return false;
            if (filter.normalizedName && p.normalizedName !== filter.normalizedName)
              return false;
            if (filter.unitGroup && p.unitGroup !== filter.unitGroup) return false;
            return true;
          }) || null
      );
    IngredientPrice.create = async (payload) => {
      const model = new IngredientPrice(payload);
      const doc = {
        ...model.toObject(),
        _id: new mongoose.Types.ObjectId(),
        createdAt: new Date(),
        updatedAt: new Date(),
        async save() {
          this.updatedAt = new Date();
          return this;
        },
      };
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
  });

  afterEach(() => {
    delete User.findOne;
    delete User.findById;
    delete Household.findById;
    delete Household.findByIdAndUpdate;
    delete Recipe.findById;
    delete MealPlan.find;
    delete PantryItem.find;
    delete GroceryItem.find;
    delete HouseholdBudget.find;
    delete RegionalPrice.countDocuments;
    delete RegionalPrice.find;
    delete IngredientPrice.find;
    delete IngredientPrice.findById;
    delete IngredientPrice.findOne;
    delete IngredientPrice.create;
    delete IngredientPrice.findOneAndDelete;
  });

  it('automatically calculates recipe total, per-serving, missing, and pantry-subtracted shopping costs without manual entries', async () => {
    const { user, household, token } = await createMember(
      'AutoChef',
      'autochef@example.com'
    );

    const recipeDoc = {
      _id: new mongoose.Types.ObjectId(),
      name: 'Chicken Curry',
      description: 'Home style',
      category: 'dinner',
      cuisine: 'Indian',
      servings: 2,
      preparationTime: 15,
      cookingTime: 30,
      ingredients: [
        { name: 'Chicken', quantity: 500, unit: 'g' }, // All-India baseline Rs 260/kg => Rs 130
        { name: 'Onion', quantity: 500, unit: 'g' }, // DoCA baseline Rs 40/kg => Rs 20
        { name: 'Exotic Saffron Mist', quantity: 1, unit: 'g' }, // Level 3 fallback estimate (Spices baseline Rs 480/kg => Rs 0.48)
      ],
      instructions: ['Prep and cook'],
      createdBy: user._id,
    };
    recipesStore.push(recipeDoc);

    // 250g Onion already in pantry => only 250g Onion (Rs 10) + 500g Chicken (Rs 130) + 1g fallback (Rs 0.48) = Rs 140.48 to buy!
    pantryStore.push({
      _id: new mongoose.Types.ObjectId(),
      household: household._id,
      name: 'Onion',
      normalizedName: 'onion',
      quantity: 250,
      unit: 'g',
    });

    // NO IngredientPrice records created manually!
    const res = await request(app)
      .get(`/api/recipes/${recipeDoc._id}?servings=2&householdId=${household._id}`)
      .set('Authorization', `Bearer ${token}`);

    assert.equal(res.status, 200);
    const { pricing, shoppingList } = res.body.data.recipe;
    assert.equal(pricing.totalEstimatedCost, 150.48);
    assert.equal(pricing.costPerServing, 75.24);
    assert.equal(pricing.regionalEstimateCount, 2);
    assert.equal(pricing.fallbackCount, 1);
    assert.equal(pricing.missingPriceCount, 0);
    assert.equal(pricing.items[0].priceStatus, 'regional_estimate');
    assert.equal(pricing.items[2].priceStatus, 'fallback_estimate');
    assert.equal(pricing.items[2].reliability, 'low');

    assert.equal(shoppingList.summary.totalRecipeCost, 150.48);
    assert.equal(shoppingList.summary.totalShoppingCost, 140.48);
  });

  it('supports manual override, preserves it on refresh, restores automatic price, and applies location-specific pricing & isolation', async () => {
    const { household, token } = await createMember('Priya', 'priya@example.com');
    const { token: outsiderToken } = await createMember('Outsider', 'out@example.com');

    // Update location to Mumbai -> regional index applies (Rice 46 * 1.08 = 49.68 / kg)
    const locRes = await request(app)
      .patch(`/api/households/${household._id}/location`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        country: 'India',
        state: 'Maharashtra',
        city: 'Mumbai',
        pincode: '400001',
        currency: 'INR',
      });
    assert.equal(locRes.status, 200);
    assert.equal(locRes.body.data.household.pricingLocation.city, 'Mumbai');

    // Outsider cannot update location or refresh prices -> 403
    const outsiderLoc = await request(app)
      .patch(`/api/households/${household._id}/location`)
      .set('Authorization', `Bearer ${outsiderToken}`)
      .send({ country: 'India', city: 'Delhi' });
    assert.equal(outsiderLoc.status, 403);

    const outsiderRefresh = await request(app)
      .post(`/api/households/${household._id}/prices/refresh`)
      .set('Authorization', `Bearer ${outsiderToken}`);
    assert.equal(outsiderRefresh.status, 403);

    // Check GET /prices returns Mumbai regional estimates alongside empty overrides
    const catRes = await request(app)
      .get(`/api/households/${household._id}/prices?search=Rice`)
      .set('Authorization', `Bearer ${token}`);
    assert.equal(catRes.status, 200);
    const riceEst = catRes.body.data.regionalEstimates.find(
      (e) => e.normalizedName === 'rice'
    );
    assert.ok(riceEst);
    assert.equal(riceEst.priceAmount, 49.68);
    assert.equal(riceEst.priceType, 'regional_estimate');

    // Create a manual override for Rice (Rs 80 / kg)
    const overrideRes = await request(app)
      .post(`/api/households/${household._id}/prices`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        name: 'Rice',
        priceAmount: 80,
        basisQuantity: 1,
        basisUnit: 'kg',
        currency: 'INR',
        source: 'Local Kirana',
      });
    assert.equal(overrideRes.status, 201);
    const overrideId = overrideRes.body.data.price.id;
    assert.equal(overrideRes.body.data.price.isManualOverride, true);
    assert.equal(overrideRes.body.data.price.priceType, 'manual_override');

    // Manual override must NOT be overwritten on refresh
    const refreshRes = await request(app)
      .post(`/api/households/${household._id}/prices/refresh`)
      .set('Authorization', `Bearer ${token}`);
    assert.equal(refreshRes.status, 200);
    const riceStoredAfterRefresh = refreshRes.body.data.prices.find(
      (p) => p.normalizedName === 'rice'
    );
    assert.equal(riceStoredAfterRefresh.priceAmount, 80);
    assert.equal(riceStoredAfterRefresh.isManualOverride, true);

    // Restore automatic price -> removes manual override & falls back to Mumbai regional estimate (49.68)
    const restoreRes = await request(app)
      .post(`/api/households/${household._id}/prices/${overrideId}/restore`)
      .set('Authorization', `Bearer ${token}`);
    assert.equal(restoreRes.status, 200);
    assert.equal(restoreRes.body.data.deletedOverride, true);
    assert.equal(restoreRes.body.data.price.priceType, 'regional_estimate');
    assert.equal(restoreRes.body.data.price.priceAmount, 49.68);
  });

  it('caches live prices, detects stale cache when provider fails, and handles mixed currencies safely', async () => {
    const expiredDate = new Date(Date.now() - 60_000);
    const hhId = new mongoose.Types.ObjectId();

    pricesStore.push({
      _id: new mongoose.Types.ObjectId(),
      household: hhId,
      name: 'Onion',
      normalizedName: 'onion',
      priceAmount: 42,
      basisQuantity: 1,
      basisUnit: 'kg',
      unitGroup: 'mass',
      currency: 'INR',
      source: 'AGMARKNET APMC (Bengaluru)',
      priceType: 'live_market',
      isManualOverride: false,
      reliability: 'high',
      locationKey: 'india|karnataka|bengaluru|560001',
      fetchedAt: new Date(Date.now() - 3600_000),
      expiresAt: expiredDate,
    });

    // Simulate live provider temporarily failing => keeps old cached price flagged isStale: true!
    const failingResolver = createPriceResolver({
      getConfig: () => ({
        provider: 'data_gov_in',
        dataGovInApiKey: 'test-key',
        dataGovInResourceId: '9ef84268-d588-465a-a308-a864a43d0070',
        timeoutMs: 1000,
        cacheTtlMs: 3600_000,
      }),
      fetchFn: async () => {
        throw new Error('Provider down');
      },
    });

    const staleResolved = await failingResolver.resolveHouseholdPriceEntries({
      household: {
        _id: hhId,
        pricingLocation: {
          country: 'India',
          state: 'Karnataka',
          city: 'Bengaluru',
          pincode: '560001',
          currency: 'INR',
        },
      },
      ingredientInputs: [{ name: 'Onion', unit: 'kg' }],
      forceRefresh: true,
    });

    const onionEntry = staleResolved.entries.find((e) => e.normalizedName === 'onion');
    assert.equal(onionEntry.priceAmount, 42);
    assert.equal(onionEntry.isStale, true);
    assert.equal(onionEntry.staleReason, 'provider_request_failed');

    // Mixed currency check: never combine INR and USD without exchange rate
    const mixedPriceMap = groupPricesByNormalizedName([
      onionEntry,
      {
        _id: new mongoose.Types.ObjectId(),
        name: 'Olive Oil',
        normalizedName: 'olive oil',
        priceAmount: 12,
        basisQuantity: 1,
        basisUnit: 'l',
        unitGroup: 'volume',
        currency: 'USD',
        priceType: 'manual_override',
        isManualOverride: true,
      },
    ]);

    const mixedCost = calculateRecipeCost({
      ingredients: [
        { name: 'Onion', quantity: 1, unit: 'kg' },
        { name: 'Olive Oil', quantity: 500, unit: 'ml' },
      ],
      baseServings: 2,
      targetServings: 2,
      priceMap: mixedPriceMap,
    });
    assert.equal(mixedCost.hasMixedCurrencies, true);
    assert.equal(mixedCost.totalsByCurrency.INR, 42);
    assert.equal(mixedCost.totalsByCurrency.USD, 6);

    const shopCheck = calculateRecipeShoppingList({
      ingredients: [{ name: 'Onion', quantity: 2, unit: 'kg' }],
      baseServings: 2,
      targetServings: 2,
      priceMap: mixedPriceMap,
    });
    assert.equal(shopCheck.items[0].isStale, true);
  });
});
