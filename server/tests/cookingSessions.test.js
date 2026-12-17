import { afterEach, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import request from 'supertest';

process.env.JWT_SECRET = 'test-only-jwt-secret-key-for-bazaarbol-m7';
process.env.JWT_EXPIRES_IN = '1h';
process.env.NODE_ENV = 'test';

import app from '../src/app.js';
import User from '../src/models/User.js';
import Household from '../src/models/Household.js';
import Recipe from '../src/models/Recipe.js';
import MealPlan from '../src/models/MealPlan.js';
import CookingSession from '../src/models/CookingSession.js';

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
  return String(actual) === String(expected);
};

describe('M7 — Interactive Cooking Assistant Sessions & Authorization', () => {
  let usersStore = [];
  let householdsStore = [];
  let recipesStore = [];
  let mealPlansStore = [];
  let sessionsStore = [];

  const makeSessionDoc = (item) => ({
    ...item,
    async save() {
      this.updatedAt = new Date();
      const idx = sessionsStore.findIndex((s) => String(s._id) === String(this._id));
      if (idx !== -1) {
        sessionsStore[idx] = this;
      }
      return this;
    },
  });

  const createMember = async (name, email) => {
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
    usersStore.push(userDoc);
    const loginRes = await request(app)
      .post('/api/auth/login')
      .send({ email, password: 'Password123!' });
    return {
      user: userDoc,
      token: loginRes.body.data.token,
    };
  };

  beforeEach(() => {
    usersStore = [];
    householdsStore = [];
    recipesStore = [];
    mealPlansStore = [];
    sessionsStore = [];

    User.findOne = (query) =>
      makeChainableQuery(
        () =>
          usersStore.find((u) => (query.email ? u.email === query.email : false)) ||
          null
      );
    User.findById = (id) =>
      makeChainableQuery(
        () => usersStore.find((u) => String(u._id) === String(id)) || null
      );

    Household.findById = (id) =>
      makeChainableQuery(() => {
        const h = householdsStore.find((item) => String(item._id) === String(id));
        if (!h) return null;
        return {
          ...h,
          members: h.members.map((m) => ({
            ...m,
            user: usersStore.find((u) => String(u._id) === String(m.user)) || m.user,
          })),
        };
      });

    Recipe.findById = (id) =>
      makeChainableQuery(
        () => recipesStore.find((r) => String(r._id) === String(id)) || null
      );

    MealPlan.findOne = (filter = {}) =>
      makeChainableQuery(
        () =>
          mealPlansStore.find(
            (m) =>
              (!filter._id || matchesId(m._id, filter._id)) &&
              (!filter.household || matchesId(m.household, filter.household))
          ) || null
      );

    const hydrateRecipe = (session) => {
      if (!session) return null;
      const hydrated = makeSessionDoc({
        ...session,
        recipe:
          recipesStore.find((r) => String(r._id) === String(session.recipe)) ||
          session.recipe,
      });
      return hydrated;
    };

    CookingSession.find = (filter = {}) =>
      makeChainableQuery(() =>
        sessionsStore
          .filter((s) => {
            if (filter.household && !matchesId(s.household, filter.household)) return false;
            if (filter.user && !matchesId(s.user, filter.user)) return false;
            if (filter.recipe && !matchesId(s.recipe, filter.recipe)) return false;
            if (filter.status && s.status !== filter.status) return false;
            return true;
          })
          .map(hydrateRecipe)
      );

    CookingSession.findOne = (filter = {}) =>
      makeChainableQuery(() => {
        const found = sessionsStore.find((s) => {
          if (filter._id && !matchesId(s._id, filter._id)) return false;
          if (filter.household && !matchesId(s.household, filter.household)) return false;
          if (filter.user && !matchesId(s.user, filter.user)) return false;
          if (filter.recipe && !matchesId(s.recipe, filter.recipe)) return false;
          if (filter.status && s.status !== filter.status) return false;
          return true;
        });
        return hydrateRecipe(found);
      });

    CookingSession.findById = (id) =>
      makeChainableQuery(() => {
        const found = sessionsStore.find((s) => String(s._id) === String(id));
        return hydrateRecipe(found);
      });

    CookingSession.create = async (payload) => {
      const doc = makeSessionDoc({
        _id: new mongoose.Types.ObjectId(),
        ...payload,
        createdAt: new Date(),
        updatedAt: new Date(),
      });
      sessionsStore.push(doc);
      return doc;
    };
  });

  afterEach(() => {
    delete User.findOne;
    delete User.findById;
    delete Household.findById;
    delete Recipe.findById;
    delete MealPlan.findOne;
    delete CookingSession.find;
    delete CookingSession.findOne;
    delete CookingSession.findById;
    delete CookingSession.create;
  });

  it('creates, resumes, updates step progress, completes, restarts, abandons, and isolates sessions', async () => {
    const { user: alice, token: aliceToken } = await createMember(
      'Alice',
      'alice@m7.com'
    );
    const { user: bob, token: bobToken } = await createMember(
      'Bob',
      'bob@m7.com'
    );
    const { token: outsiderToken } = await createMember(
      'Outsider',
      'outsider@m7.com'
    );

    const household = {
      _id: new mongoose.Types.ObjectId(),
      name: 'Kitchen M7',
      createdBy: alice._id,
      members: [
        { user: alice._id, role: 'owner', joinedAt: new Date() },
        { user: bob._id, role: 'member', joinedAt: new Date() },
      ],
    };
    householdsStore.push(household);

    const recipe = {
      _id: new mongoose.Types.ObjectId(),
      name: 'Masala Dal',
      description: 'Comforting lentil stew',
      category: 'dinner',
      cuisine: 'Indian',
      servings: 2,
      preparationTime: 10,
      cookingTime: 25,
      ingredients: [
        { name: 'Toor Dal', quantity: 200, unit: 'g' },
        { name: 'Turmeric', quantity: 1, unit: 'tsp' },
      ],
      instructions: [
        'Rinse and soak lentils for 10 minutes.',
        'Pressure cook lentils with turmeric.',
        'Prepare cumin-garlic tempering and pour over dal.',
      ],
      dietaryTags: ['vegetarian'],
      createdBy: alice._id,
    };
    recipesStore.push(recipe);

    const mealPlan = {
      _id: new mongoose.Types.ObjectId(),
      household: household._id,
      recipe: recipe._id,
      servings: 4,
    };
    mealPlansStore.push(mealPlan);

    // 1. Start session linked to MealPlan (inherits servings: 4 -> 400g Toor Dal)
    const startRes = await request(app)
      .post(`/api/households/${household._id}/cooking-sessions`)
      .set('Authorization', `Bearer ${aliceToken}`)
      .send({
        recipeId: String(recipe._id),
        mealPlanId: String(mealPlan._id),
      });

    assert.equal(startRes.status, 201);
    assert.equal(startRes.body.data.resumed, false);
    const session = startRes.body.data.session;
    assert.equal(session.servings, 4);
    assert.equal(session.totalSteps, 3);
    assert.equal(session.status, 'active');
    assert.equal(session.recipe.ingredients[0].quantity, 400);

    // 2. Starting again without restart resumes existing active session
    const resumeCallRes = await request(app)
      .post(`/api/households/${household._id}/cooking-sessions`)
      .set('Authorization', `Bearer ${aliceToken}`)
      .send({ recipeId: String(recipe._id) });

    assert.equal(resumeCallRes.status, 200);
    assert.equal(resumeCallRes.body.data.resumed, true);
    assert.equal(resumeCallRes.body.data.session.id, session.id);

    // 3. Update progress: complete step 0, move to step 1, adjust servings to 6 -> 600g
    const step1Res = await request(app)
      .patch(`/api/households/${household._id}/cooking-sessions/${session.id}`)
      .set('Authorization', `Bearer ${aliceToken}`)
      .send({
        toggleStepIndex: 0,
        currentStepIndex: 1,
        servings: 6,
      });

    assert.equal(step1Res.status, 200);
    assert.deepEqual(step1Res.body.data.session.completedSteps, [0]);
    assert.equal(step1Res.body.data.session.currentStepIndex, 1);
    assert.equal(step1Res.body.data.session.progressPercentage, 33);
    assert.equal(step1Res.body.data.session.recipe.ingredients[0].quantity, 600);

    // Reject out-of-range step index -> 400
    const badStepRes = await request(app)
      .patch(`/api/households/${household._id}/cooking-sessions/${session.id}`)
      .set('Authorization', `Bearer ${aliceToken}`)
      .send({ currentStepIndex: 99 });
    assert.equal(badStepRes.status, 400);

    // 4. Complete session
    const completeRes = await request(app)
      .patch(`/api/households/${household._id}/cooking-sessions/${session.id}`)
      .set('Authorization', `Bearer ${aliceToken}`)
      .send({
        completedSteps: [0, 1, 2],
        currentStepIndex: 2,
        status: 'completed',
      });
    assert.equal(completeRes.status, 200);
    assert.equal(completeRes.body.data.session.status, 'completed');
    assert.equal(completeRes.body.data.session.progressPercentage, 100);
    assert.ok(completeRes.body.data.session.completedAt);

    // 5. Restart completed session -> resets step index, completedSteps, and status
    const restartRes = await request(app)
      .patch(`/api/households/${household._id}/cooking-sessions/${session.id}`)
      .set('Authorization', `Bearer ${aliceToken}`)
      .send({ restart: true });
    assert.equal(restartRes.status, 200);
    assert.equal(restartRes.body.data.session.status, 'active');
    assert.equal(restartRes.body.data.session.currentStepIndex, 0);
    assert.deepEqual(restartRes.body.data.session.completedSteps, []);

    // 6. Abandon and verify status filter
    const abandonRes = await request(app)
      .patch(`/api/households/${household._id}/cooking-sessions/${session.id}`)
      .set('Authorization', `Bearer ${aliceToken}`)
      .send({ status: 'abandoned' });
    assert.equal(abandonRes.status, 200);
    assert.equal(abandonRes.body.data.session.status, 'abandoned');
    assert.ok(abandonRes.body.data.session.abandonedAt);

    const listAbandoned = await request(app)
      .get(`/api/households/${household._id}/cooking-sessions?status=abandoned`)
      .set('Authorization', `Bearer ${aliceToken}`);
    assert.equal(listAbandoned.status, 200);
    assert.equal(listAbandoned.body.data.sessions.length, 1);

    // 7. Authorization: outsider -> 403; another member Bob cannot read Alice's personal session -> 404
    const outsiderGet = await request(app)
      .get(`/api/households/${household._id}/cooking-sessions/${session.id}`)
      .set('Authorization', `Bearer ${outsiderToken}`);
    assert.equal(outsiderGet.status, 403);

    const bobGetAliceSession = await request(app)
      .get(`/api/households/${household._id}/cooking-sessions/${session.id}`)
      .set('Authorization', `Bearer ${bobToken}`);
    assert.equal(bobGetAliceSession.status, 404);
  });
});
