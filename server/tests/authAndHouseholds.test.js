import { afterEach, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import request from 'supertest';

process.env.JWT_SECRET = 'test-only-jwt-secret-key-for-bazaarbol-milestone-1';
process.env.JWT_EXPIRES_IN = '1h';
process.env.NODE_ENV = 'test';

import app from '../src/app.js';
import User from '../src/models/User.js';
import Household from '../src/models/Household.js';
import { generateInviteCode } from '../src/utils/inviteCode.js';

const makeChainableQuery = (resolver) => {
  const state = {
    selectExpr: '',
    populates: [],
    sortSpec: null,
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
    then(onFulfilled, onRejected) {
      return Promise.resolve()
        .then(() => resolver(state))
        .then(onFulfilled, onRejected);
    },
  };

  return query;
};

describe('Milestone 1: Authentication and Household Management', () => {
  let usersStore;
  let householdsStore;

  const findUserByIdRaw = (id) =>
    usersStore.find((u) => String(u._id) === String(id)) || null;

  const formatUser = (rawUser, selectExpr = '') => {
    if (!rawUser) {
      return null;
    }

    const includePassword = selectExpr.includes('+password');
    const obj = {
      _id: rawUser._id,
      name: rawUser.name,
      email: rawUser.email,
      createdAt: rawUser.createdAt,
      updatedAt: rawUser.updatedAt,
      ...(includePassword ? { password: rawUser.password } : {}),
      async comparePassword(candidate) {
        return bcrypt.compare(candidate, rawUser.password);
      },
      toJSON() {
        return {
          _id: rawUser._id,
          name: rawUser.name,
          email: rawUser.email,
          createdAt: rawUser.createdAt,
          updatedAt: rawUser.updatedAt,
        };
      },
    };
    return obj;
  };

  const hydrateHousehold = (rawHousehold, populates = []) => {
    if (!rawHousehold) {
      return null;
    }

    const populateCreatedBy = populates.some((p) => p.path === 'createdBy');
    const populateMembers = populates.some((p) => p.path === 'members.user');

    const createdByUser = findUserByIdRaw(rawHousehold.createdBy);
    return {
      ...rawHousehold,
      createdBy:
        populateCreatedBy && createdByUser
          ? {
              _id: createdByUser._id,
              name: createdByUser.name,
              email: createdByUser.email,
            }
          : rawHousehold.createdBy,
      members: rawHousehold.members.map((member) => {
        const memberUser = findUserByIdRaw(member.user);
        return {
          ...member,
          user:
            populateMembers && memberUser
              ? {
                  _id: memberUser._id,
                  name: memberUser.name,
                  email: memberUser.email,
                }
              : member.user,
        };
      }),
    };
  };

  beforeEach((t) => {
    usersStore = [];
    householdsStore = [];

    t.mock.method(User, 'findOne', (query = {}) =>
      makeChainableQuery(({ selectExpr }) => {
        const found = usersStore.find((u) => {
          if (query.email !== undefined) {
            return u.email === String(query.email).toLowerCase();
          }
          if (query._id !== undefined) {
            return String(u._id) === String(query._id);
          }
          return false;
        });
        return formatUser(found, selectExpr);
      })
    );

    t.mock.method(User, 'findById', (id) =>
      makeChainableQuery(({ selectExpr }) => {
        const found = findUserByIdRaw(id);
        return formatUser(found, selectExpr);
      })
    );

    t.mock.method(User, 'create', async (doc) => {
      const model = new User(doc);
      const validationError = model.validateSync();
      if (validationError) {
        throw validationError;
      }
      const hashedPassword = await bcrypt.hash(doc.password, 10);
      const now = new Date();
      const stored = {
        _id: new mongoose.Types.ObjectId(),
        name: model.name,
        email: model.email,
        password: hashedPassword,
        createdAt: now,
        updatedAt: now,
      };
      usersStore.push(stored);
      return formatUser(stored);
    });

    t.mock.method(Household, 'findOne', (query = {}) =>
      makeChainableQuery(({ populates }) => {
        const found = householdsStore.find((h) => {
          if (query.inviteCode !== undefined) {
            return h.inviteCode === String(query.inviteCode).toUpperCase();
          }
          return false;
        });
        return hydrateHousehold(found, populates);
      })
    );

    t.mock.method(Household, 'findById', (id) =>
      makeChainableQuery(({ populates }) => {
        const found = householdsStore.find((h) => String(h._id) === String(id));
        return hydrateHousehold(found, populates);
      })
    );

    t.mock.method(Household, 'find', (query = {}) =>
      makeChainableQuery(({ populates, sortSpec }) => {
        let results = householdsStore.filter((h) => {
          if (query['members.user']) {
            const target = String(query['members.user']);
            return h.members.some((m) => String(m.user) === target);
          }
          return true;
        });

        if (sortSpec?.createdAt === -1) {
          results = [...results].sort(
            (a, b) => b.createdAt.getTime() - a.createdAt.getTime()
          );
        }

        return results.map((h) => hydrateHousehold(h, populates));
      })
    );

    t.mock.method(Household, 'create', async (doc) => {
      const model = new Household(doc);
      const validationError = model.validateSync();
      if (validationError) {
        throw validationError;
      }
      const now = new Date();
      const stored = {
        _id: new mongoose.Types.ObjectId(),
        name: model.name,
        description: model.description || '',
        inviteCode: model.inviteCode,
        createdBy: model.createdBy,
        members: model.members.map((m) => ({
          user: m.user,
          role: m.role,
          joinedAt: m.joinedAt || now,
        })),
        createdAt: now,
        updatedAt: now,
      };
      householdsStore.push(stored);
      return hydrateHousehold(stored);
    });

    t.mock.method(Household, 'findOneAndUpdate', (filter, update) =>
      makeChainableQuery(({ populates }) => {
        const notMemberId = filter['members.user']?.$ne;
        const found = householdsStore.find((h) => {
          if (String(h._id) !== String(filter._id)) {
            return false;
          }
          if (
            notMemberId &&
            h.members.some((m) => String(m.user) === String(notMemberId))
          ) {
            return false;
          }
          return true;
        });

        if (!found) {
          return null;
        }

        if (update.$push?.members) {
          found.members.push({
            user: update.$push.members.user,
            role: update.$push.members.role || 'member',
            joinedAt: update.$push.members.joinedAt || new Date(),
          });
          found.updatedAt = new Date();
        }

        return hydrateHousehold(found, populates);
      })
    );
  });

  afterEach((t) => {
    t.mock.restoreAll();
  });

  describe('Models & Utilities', () => {
    it('hashes user passwords via bcryptjs in the User pre-save hook and strips password on JSON serialization', async () => {
      const user = new User({
        name: 'Amina Rahman',
        email: 'Amina@Example.com',
        password: 'StrongPassword123!',
      });

      await new Promise((resolve, reject) => {
        User.schema.s.hooks.execPre('save', user, [], (err) =>
          err ? reject(err) : resolve()
        );
      });

      assert.notEqual(user.password, 'StrongPassword123!');
      assert.ok(user.password.startsWith('$2'));
      assert.equal(await user.comparePassword('StrongPassword123!'), true);
      assert.equal(await user.comparePassword('WrongPassword'), false);

      const json = user.toJSON();
      assert.equal('password' in json, false);
    });

    it('generates 8-character uppercase unambiguous invite codes', () => {
      const codes = new Set();
      for (let i = 0; i < 20; i += 1) {
        const code = generateInviteCode();
        assert.match(code, /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{8}$/);
        codes.add(code);
      }
      assert.equal(codes.size, 20);
    });
  });

  describe('Authentication & JWT Middleware', () => {
    it('registers a user, returns a JWT, and never exposes password hashes', async () => {
      const res = await request(app).post('/api/auth/register').send({
        name: 'Amina Rahman',
        email: 'Amina@Example.com',
        password: 'Password123!',
      });

      assert.equal(res.status, 201);
      assert.equal(res.body.status, 'ok');
      assert.ok(res.body.data.token);
      assert.equal(res.body.data.user.email, 'amina@example.com');
      assert.equal(res.body.data.user.password, undefined);
      assert.equal(JSON.stringify(res.body).includes('Password123!'), false);
    });

    it('rejects duplicate email registration and invalid inputs', async () => {
      await request(app).post('/api/auth/register').send({
        name: 'Amina Rahman',
        email: 'amina@example.com',
        password: 'Password123!',
      });

      const dupRes = await request(app).post('/api/auth/register').send({
        name: 'Amina Two',
        email: 'AMINA@example.com',
        password: 'Password123!',
      });
      assert.equal(dupRes.status, 409);

      const badRes = await request(app).post('/api/auth/register').send({
        name: 'A',
        email: 'not-an-email',
        password: '123',
      });
      assert.equal(badRes.status, 400);
    });

    it('logs in valid users and rejects invalid credentials with 401', async () => {
      await request(app).post('/api/auth/register').send({
        name: 'Bilal Khan',
        email: 'bilal@example.com',
        password: 'Password123!',
      });

      const loginOk = await request(app).post('/api/auth/login').send({
        email: 'bilal@example.com',
        password: 'Password123!',
      });
      assert.equal(loginOk.status, 200);
      assert.ok(loginOk.body.data.token);
      assert.equal(loginOk.body.data.user.password, undefined);

      const loginWrongPass = await request(app).post('/api/auth/login').send({
        email: 'bilal@example.com',
        password: 'WrongPassword!',
      });
      assert.equal(loginWrongPass.status, 401);

      const loginUnknownEmail = await request(app).post('/api/auth/login').send({
        email: 'nobody@example.com',
        password: 'Password123!',
      });
      assert.equal(loginUnknownEmail.status, 401);
    });

    it('protects /api/auth/me with JWT authentication middleware', async () => {
      const noTokenRes = await request(app).get('/api/auth/me');
      assert.equal(noTokenRes.status, 401);

      const badTokenRes = await request(app)
        .get('/api/auth/me')
        .set('Authorization', 'Bearer invalid.jwt.token');
      assert.equal(badTokenRes.status, 401);

      const registerRes = await request(app).post('/api/auth/register').send({
        name: 'Sara Ali',
        email: 'sara@example.com',
        password: 'Password123!',
      });

      const meRes = await request(app)
        .get('/api/auth/me')
        .set('Authorization', `Bearer ${registerRes.body.data.token}`);
      assert.equal(meRes.status, 200);
      assert.equal(meRes.body.data.user.email, 'sara@example.com');
      assert.equal(meRes.body.data.user.password, undefined);
    });
  });

  describe('Households & Membership Authorization', () => {
    it('rejects unauthenticated access to all household endpoints', async () => {
      const fakeId = new mongoose.Types.ObjectId().toString();
      const responses = await Promise.all([
        request(app).get('/api/households'),
        request(app).post('/api/households').send({ name: 'Test Home' }),
        request(app).post('/api/households/join').send({ inviteCode: 'ABCD1234' }),
        request(app).get(`/api/households/${fakeId}`),
        request(app).get(`/api/households/${fakeId}/members`),
      ]);

      for (const res of responses) {
        assert.equal(res.status, 401);
      }
    });

    it('creates households from authenticated user, supports invite-code joining, and enforces membership authorization', async () => {
      const ownerReg = await request(app).post('/api/auth/register').send({
        name: 'Owner User',
        email: 'owner@example.com',
        password: 'Password123!',
      });
      const memberReg = await request(app).post('/api/auth/register').send({
        name: 'Member User',
        email: 'member@example.com',
        password: 'Password123!',
      });
      const outsiderReg = await request(app).post('/api/auth/register').send({
        name: 'Outsider User',
        email: 'outsider@example.com',
        password: 'Password123!',
      });

      const ownerToken = ownerReg.body.data.token;
      const memberToken = memberReg.body.data.token;
      const outsiderToken = outsiderReg.body.data.token;
      const spoofedId = new mongoose.Types.ObjectId().toString();

      // Create household while attempting to spoof createdBy/members/inviteCode
      const createRes = await request(app)
        .post('/api/households')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          name: 'Maple Apartment',
          description: 'Shared flat',
          createdBy: spoofedId,
          inviteCode: 'SPOOFED1',
          members: [{ user: spoofedId, role: 'owner' }],
        });

      assert.equal(createRes.status, 201);
      const household = createRes.body.data.household;
      assert.equal(household.name, 'Maple Apartment');
      assert.equal(household.createdBy.id, ownerReg.body.data.user.id);
      assert.notEqual(household.inviteCode, 'SPOOFED1');
      assert.equal(household.members.length, 1);
      assert.equal(household.members[0].role, 'owner');
      assert.equal(household.members[0].id, ownerReg.body.data.user.id);

      // Invalid invite code returns 404
      const missingInviteRes = await request(app)
        .post('/api/households/join')
        .set('Authorization', `Bearer ${memberToken}`)
        .send({ inviteCode: 'ZZZZ9999' });
      assert.equal(missingInviteRes.status, 404);

      // Join household with lowercase/spaced invite code normalization
      const joinRes = await request(app)
        .post('/api/households/join')
        .set('Authorization', `Bearer ${memberToken}`)
        .send({ inviteCode: ` ${household.inviteCode.toLowerCase()} ` });
      assert.equal(joinRes.status, 200);
      assert.equal(joinRes.body.data.household.members.length, 2);

      // Duplicate join is rejected with 409
      const dupJoinRes = await request(app)
        .post('/api/households/join')
        .set('Authorization', `Bearer ${memberToken}`)
        .send({ inviteCode: household.inviteCode });
      assert.equal(dupJoinRes.status, 409);

      // Member can list households and fetch household details & members
      const memberListRes = await request(app)
        .get('/api/households')
        .set('Authorization', `Bearer ${memberToken}`);
      assert.equal(memberListRes.status, 200);
      assert.equal(memberListRes.body.data.households.length, 1);

      const memberDetailsRes = await request(app)
        .get(`/api/households/${household.id}`)
        .set('Authorization', `Bearer ${memberToken}`);
      assert.equal(memberDetailsRes.status, 200);
      assert.equal(memberDetailsRes.body.data.household.id, household.id);

      const membersListRes = await request(app)
        .get(`/api/households/${household.id}/members`)
        .set('Authorization', `Bearer ${memberToken}`);
      assert.equal(membersListRes.status, 200);
      assert.equal(membersListRes.body.data.members.length, 2);
      assert.equal(
        membersListRes.body.data.members.every((m) => m.password === undefined),
        true
      );

      // Outsider sees empty household list and receives 403 on household endpoints
      const outsiderListRes = await request(app)
        .get('/api/households')
        .set('Authorization', `Bearer ${outsiderToken}`);
      assert.equal(outsiderListRes.status, 200);
      assert.equal(outsiderListRes.body.data.households.length, 0);

      const outsiderDetailsRes = await request(app)
        .get(`/api/households/${household.id}`)
        .set('Authorization', `Bearer ${outsiderToken}`);
      assert.equal(outsiderDetailsRes.status, 403);

      const outsiderMembersRes = await request(app)
        .get(`/api/households/${household.id}/members`)
        .set('Authorization', `Bearer ${outsiderToken}`);
      assert.equal(outsiderMembersRes.status, 403);

      // Invalid householdId format returns 400; non-existent ObjectId returns 404
      const invalidIdRes = await request(app)
        .get('/api/households/not-a-valid-id')
        .set('Authorization', `Bearer ${ownerToken}`);
      assert.equal(invalidIdRes.status, 400);

      const missingIdRes = await request(app)
        .get(`/api/households/${new mongoose.Types.ObjectId().toString()}`)
        .set('Authorization', `Bearer ${ownerToken}`);
      assert.equal(missingIdRes.status, 404);
    });
  });
});
