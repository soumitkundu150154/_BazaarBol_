import { afterEach, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import request from 'supertest';

process.env.JWT_SECRET = 'test-only-jwt-secret-key-for-bazaarbol-m6';
process.env.JWT_EXPIRES_IN = '1h';
process.env.NODE_ENV = 'test';

import app from '../src/app.js';
import User from '../src/models/User.js';
import Household from '../src/models/Household.js';
import GroceryItem from '../src/models/GroceryItem.js';
import Expense from '../src/models/Expense.js';
import Settlement from '../src/models/Settlement.js';
import {
  calculateHouseholdBalances,
  computeEqualSplits,
  resolveExpenseSplits,
} from '../src/utils/expenses.js';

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

describe('M6 — Deterministic Splits, Balances & Debt Settlement Engine', () => {
  it('handles equal split rounding remainders safely to the exact cent', () => {
    const u1 = new mongoose.Types.ObjectId();
    const u2 = new mongoose.Types.ObjectId();
    const u3 = new mongoose.Types.ObjectId();

    const splits = computeEqualSplits({
      totalAmount: 100,
      participantIds: [u1, u2, u3],
    });

    assert.equal(splits.length, 3);
    assert.deepEqual(
      splits.map((s) => s.shareAmount),
      [33.34, 33.33, 33.33]
    );
    const total = Math.round(
      splits.reduce((acc, s) => acc + s.shareAmount * 100, 0)
    );
    assert.equal(total, 10000);
  });

  it('rejects custom splits that do not sum to total or involve non-household members', () => {
    const u1 = String(new mongoose.Types.ObjectId());
    const u2 = String(new mongoose.Types.ObjectId());
    const outsider = String(new mongoose.Types.ObjectId());
    const allowed = new Set([u1, u2]);

    assert.throws(
      () =>
        resolveExpenseSplits({
          totalAmount: 200,
          splitMethod: 'custom',
          customSplits: [
            { userId: u1, shareAmount: 120 },
            { userId: u2, shareAmount: 79.99 },
          ],
          allowedMemberIds: allowed,
        }),
      /must add up exactly/
    );

    assert.throws(
      () =>
        resolveExpenseSplits({
          totalAmount: 200,
          splitMethod: 'equal',
          participantIds: [u1, outsider],
          allowedMemberIds: allowed,
        }),
      /must belong to this household/
    );
  });

  it('computes net balances, who-owes-whom, settlement effects, and isolates currencies', () => {
    const aliceId = String(new mongoose.Types.ObjectId());
    const bobId = String(new mongoose.Types.ObjectId());
    const charlieId = String(new mongoose.Types.ObjectId());

    const household = {
      members: [
        { user: { _id: aliceId, name: 'Alice', email: 'alice@test.com' }, role: 'owner' },
        { user: { _id: bobId, name: 'Bob', email: 'bob@test.com' }, role: 'member' },
        { user: { _id: charlieId, name: 'Charlie', email: 'charlie@test.com' }, role: 'member' },
      ],
    };

    const expenses = [
      {
        totalAmount: 300,
        currency: 'INR',
        paidBy: aliceId,
        splits: [
          { user: aliceId, shareAmount: 100 },
          { user: bobId, shareAmount: 100 },
          { user: charlieId, shareAmount: 100 },
        ],
      },
      {
        totalAmount: 40,
        currency: 'USD', // Different currency MUST stay completely separate
        paidBy: bobId,
        splits: [
          { user: aliceId, shareAmount: 20 },
          { user: bobId, shareAmount: 20 },
        ],
      },
    ];

    const settlements = [
      {
        payer: bobId,
        receiver: aliceId,
        amount: 60,
        currency: 'INR',
        status: 'completed',
      },
      {
        payer: charlieId,
        receiver: aliceId,
        amount: 100,
        currency: 'INR',
        status: 'reversed', // Must NOT affect active balances
      },
    ];

    const balances = calculateHouseholdBalances({
      household,
      expenses,
      settlements,
    });

    assert.equal(balances.hasMultipleCurrencies, true);
    assert.deepEqual(balances.currencies, ['INR', 'USD']);

    const inr = balances.byCurrency.INR;
    const aliceInr = inr.members.find((m) => m.userId === aliceId);
    const bobInr = inr.members.find((m) => m.userId === bobId);
    const charlieInr = inr.members.find((m) => m.userId === charlieId);

    // Alice paid 300, owes 100, received 60 => +140
    assert.equal(aliceInr.totalPaid, 300);
    assert.equal(aliceInr.totalShareOwed, 100);
    assert.equal(aliceInr.netBalance, 140);
    // Bob paid 0, owes 100, settled 60 => -40
    assert.equal(bobInr.netBalance, -40);
    // Charlie paid 0, owes 100 (reversed settlement ignored) => -100
    assert.equal(charlieInr.netBalance, -100);

    assert.equal(inr.suggestedTransfers.length, 2);
    assert.equal(inr.suggestedTransfers[0].fromUserId, charlieId);
    assert.equal(inr.suggestedTransfers[0].toUserId, aliceId);
    assert.equal(inr.suggestedTransfers[0].amount, 100);
    assert.equal(inr.suggestedTransfers[1].fromUserId, bobId);
    assert.equal(inr.suggestedTransfers[1].amount, 40);

    // USD ledger stays completely separate
    const usd = balances.byCurrency.USD;
    const aliceUsd = usd.members.find((m) => m.userId === aliceId);
    const bobUsd = usd.members.find((m) => m.userId === bobId);
    assert.equal(aliceUsd.netBalance, -20);
    assert.equal(bobUsd.netBalance, 20);
  });
});

describe('M6 — Expense CRUD, Settlements, Reversals & Household Authorization APIs', () => {
  let usersStore = [];
  let householdsStore = [];
  let groceryStore = [];
  let expensesStore = [];
  let settlementsStore = [];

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
    groceryStore = [];
    expensesStore = [];
    settlementsStore = [];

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

    GroceryItem.find = (filter = {}) =>
      makeChainableQuery(() =>
        groceryStore.filter((g) => {
          if (filter.household && !matchesId(g.household, filter.household)) return false;
          if (filter._id?.$in) {
            return filter._id.$in.some((id) => String(id) === String(g._id));
          }
          return true;
        })
      );

    Expense.find = (filter = {}) =>
      makeChainableQuery(() =>
        expensesStore.filter(
          (e) => !filter.household || matchesId(e.household, filter.household)
        )
      );
    Expense.findById = (id) =>
      makeChainableQuery(
        () => expensesStore.find((e) => String(e._id) === String(id)) || null
      );
    Expense.findOne = (filter = {}) =>
      makeChainableQuery(
        () =>
          expensesStore.find(
            (e) =>
              (!filter._id || matchesId(e._id, filter._id)) &&
              (!filter.household || matchesId(e.household, filter.household))
          ) || null
      );
    Expense.create = async (payload) => {
      const doc = makeDoc(expensesStore, {
        _id: new mongoose.Types.ObjectId(),
        ...payload,
        createdAt: new Date(),
        updatedAt: new Date(),
      });
      expensesStore.push(doc);
      return doc;
    };
    Expense.findOneAndDelete = async (filter = {}) => {
      const idx = expensesStore.findIndex(
        (e) =>
          (!filter._id || matchesId(e._id, filter._id)) &&
          (!filter.household || matchesId(e.household, filter.household))
      );
      if (idx === -1) return null;
      const [removed] = expensesStore.splice(idx, 1);
      return removed;
    };

    Settlement.find = (filter = {}) =>
      makeChainableQuery(() =>
        settlementsStore.filter(
          (s) => !filter.household || matchesId(s.household, filter.household)
        )
      );
    Settlement.findById = (id) =>
      makeChainableQuery(
        () => settlementsStore.find((s) => String(s._id) === String(id)) || null
      );
    Settlement.findOne = (filter = {}) =>
      makeChainableQuery(
        () =>
          settlementsStore.find((s) => {
            if (filter._id && !matchesId(s._id, filter._id)) return false;
            if (filter.household && !matchesId(s.household, filter.household)) return false;
            if (filter.idempotencyKey && s.idempotencyKey !== filter.idempotencyKey) return false;
            if (filter.payer && !matchesId(s.payer, filter.payer)) return false;
            if (filter.receiver && !matchesId(s.receiver, filter.receiver)) return false;
            if (filter.amount !== undefined && s.amount !== filter.amount) return false;
            if (filter.currency && s.currency !== filter.currency) return false;
            if (filter.status && s.status !== filter.status) return false;
            if (filter.settlementDate) {
              if (
                new Date(s.settlementDate).toISOString().slice(0, 10) !==
                new Date(filter.settlementDate).toISOString().slice(0, 10)
              ) {
                return false;
              }
            }
            if (filter.createdAt?.$gte && new Date(s.createdAt) < filter.createdAt.$gte) {
              return false;
            }
            return true;
          }) || null
      );
    Settlement.create = async (payload) => {
      const doc = makeDoc(settlementsStore, {
        _id: new mongoose.Types.ObjectId(),
        ...payload,
        createdAt: new Date(),
        updatedAt: new Date(),
      });
      settlementsStore.push(doc);
      return doc;
    };
  });

  afterEach(() => {
    delete User.findOne;
    delete User.findById;
    delete Household.findById;
    delete GroceryItem.find;
    delete Expense.find;
    delete Expense.findById;
    delete Expense.findOne;
    delete Expense.create;
    delete Expense.findOneAndDelete;
    delete Settlement.find;
    delete Settlement.findById;
    delete Settlement.findOne;
    delete Settlement.create;
  });

  it('supports equal/custom expenses, edit/delete, balances, settlements, reversals, and isolation', async () => {
    const { user: alice, token: aliceToken } = await createMember(
      'Alice',
      'alice@m6.com'
    );
    const { user: bob, token: bobToken } = await createMember(
      'Bob',
      'bob@m6.com'
    );
    const { user: outsider, token: outsiderToken } = await createMember(
      'Outsider',
      'outsider@m6.com'
    );

    const household = {
      _id: new mongoose.Types.ObjectId(),
      name: 'Roommates M6',
      createdBy: alice._id,
      members: [
        { user: alice._id, role: 'owner', joinedAt: new Date() },
        { user: bob._id, role: 'member', joinedAt: new Date() },
      ],
    };
    householdsStore.push(household);

    const validGroceryId = new mongoose.Types.ObjectId();
    const foreignGroceryId = new mongoose.Types.ObjectId();
    groceryStore.push({
      _id: validGroceryId,
      household: household._id,
      name: 'Paneer',
      missingQuantity: 500,
      unit: 'g',
      status: 'purchased',
    });
    groceryStore.push({
      _id: foreignGroceryId,
      household: new mongoose.Types.ObjectId(),
      name: 'Foreign Item',
    });

    // Reject non-member in paidBy -> 400
    const badPayerRes = await request(app)
      .post(`/api/households/${household._id}/expenses`)
      .set('Authorization', `Bearer ${aliceToken}`)
      .send({
        description: 'Invalid Payer',
        totalAmount: 100,
        paidBy: String(outsider._id),
        splitMethod: 'equal',
        participantIds: [String(alice._id), String(bob._id)],
      });
    assert.equal(badPayerRes.status, 400);

    // Reject foreign grocery item link -> 400
    const badGroceryLinkRes = await request(app)
      .post(`/api/households/${household._id}/expenses`)
      .set('Authorization', `Bearer ${aliceToken}`)
      .send({
        description: 'Foreign Grocery',
        totalAmount: 100,
        paidBy: String(alice._id),
        linkedGroceryItems: [String(foreignGroceryId)],
        splitMethod: 'equal',
        participantIds: [String(alice._id), String(bob._id)],
      });
    assert.equal(badGroceryLinkRes.status, 400);

    // Create equal split expense with linked grocery item
    const exp1Res = await request(app)
      .post(`/api/households/${household._id}/expenses`)
      .set('Authorization', `Bearer ${aliceToken}`)
      .send({
        description: 'Weekly Groceries',
        totalAmount: 201,
        currency: 'INR',
        paidBy: String(alice._id),
        expenseDate: '2026-12-17',
        linkedGroceryItems: [String(validGroceryId)],
        splitMethod: 'equal',
        participantIds: [String(alice._id), String(bob._id)],
      });
    assert.equal(exp1Res.status, 201);
    assert.equal(exp1Res.body.data.expense.splits[0].shareAmount, 100.5);
    assert.equal(exp1Res.body.data.expense.splits[1].shareAmount, 100.5);
    const exp1Id = exp1Res.body.data.expense.id;

    // Reject mismatched custom split -> 400
    const badCustomRes = await request(app)
      .post(`/api/households/${household._id}/expenses`)
      .set('Authorization', `Bearer ${aliceToken}`)
      .send({
        description: 'Bad Custom Split',
        totalAmount: 100,
        paidBy: String(bob._id),
        splitMethod: 'custom',
        splits: [
          { userId: String(alice._id), shareAmount: 50 },
          { userId: String(bob._id), shareAmount: 40 },
        ],
      });
    assert.equal(badCustomRes.status, 400);

    // Update expense total on equal split -> recalculates shares & balances cleanly
    const patchRes = await request(app)
      .patch(`/api/households/${household._id}/expenses/${exp1Id}`)
      .set('Authorization', `Bearer ${bobToken}`)
      .send({ totalAmount: 300 });
    assert.equal(patchRes.status, 200);
    assert.equal(patchRes.body.data.expense.splits[0].shareAmount, 150);
    const inrAfterPatch = patchRes.body.data.balances.byCurrency.INR;
    assert.equal(
      inrAfterPatch.members.find((m) => m.userId === String(alice._id)).netBalance,
      150
    );
    assert.equal(
      inrAfterPatch.members.find((m) => m.userId === String(bob._id)).netBalance,
      -150
    );

    // Record invalid self-settlement -> 400
    const selfStl = await request(app)
      .post(`/api/households/${household._id}/settlements`)
      .set('Authorization', `Bearer ${bobToken}`)
      .send({
        payer: String(bob._id),
        receiver: String(bob._id),
        amount: 50,
      });
    assert.equal(selfStl.status, 400);

    // Record valid partial settlement (Bob pays Alice 100 INR)
    const stlRes = await request(app)
      .post(`/api/households/${household._id}/settlements`)
      .set('Authorization', `Bearer ${bobToken}`)
      .send({
        payer: String(bob._id),
        receiver: String(alice._id),
        amount: 100,
        currency: 'INR',
        settlementDate: '2026-12-17',
        note: 'Partial UPI payment',
        idempotencyKey: 'stl-key-1',
      });
    assert.equal(stlRes.status, 201);
    const stlId = stlRes.body.data.settlement.id;
    assert.equal(
      stlRes.body.data.balances.byCurrency.INR.members.find(
        (m) => m.userId === String(bob._id)
      ).netBalance,
      -50
    );

    // Duplicate settlement with same idempotencyKey -> 409
    const dupStl = await request(app)
      .post(`/api/households/${household._id}/settlements`)
      .set('Authorization', `Bearer ${bobToken}`)
      .send({
        payer: String(bob._id),
        receiver: String(alice._id),
        amount: 100,
        currency: 'INR',
        settlementDate: '2026-12-17',
        idempotencyKey: 'stl-key-1',
      });
    assert.equal(dupStl.status, 409);

    // Reverse settlement safely -> restores -150 / +150 balances
    const revRes = await request(app)
      .post(`/api/households/${household._id}/settlements/${stlId}/reverse`)
      .set('Authorization', `Bearer ${aliceToken}`)
      .send({ reason: 'Transfer bounced' });
    assert.equal(revRes.status, 200);
    assert.equal(revRes.body.data.settlement.status, 'reversed');
    assert.equal(
      revRes.body.data.balances.byCurrency.INR.members.find(
        (m) => m.userId === String(bob._id)
      ).netBalance,
      -150
    );

    // Reversing twice -> 409
    const dupRev = await request(app)
      .post(`/api/households/${household._id}/settlements/${stlId}/reverse`)
      .set('Authorization', `Bearer ${aliceToken}`)
      .send({ reason: 'Retry' });
    assert.equal(dupRev.status, 409);

    // Outsider cannot access expenses, settlements, or balances -> 403
    const outExp = await request(app)
      .get(`/api/households/${household._id}/expenses`)
      .set('Authorization', `Bearer ${outsiderToken}`);
    const outStl = await request(app)
      .get(`/api/households/${household._id}/settlements`)
      .set('Authorization', `Bearer ${outsiderToken}`);
    const outBal = await request(app)
      .get(`/api/households/${household._id}/balances`)
      .set('Authorization', `Bearer ${outsiderToken}`);
    assert.equal(outExp.status, 403);
    assert.equal(outStl.status, 403);
    assert.equal(outBal.status, 403);

    // Delete expense resets balances to 0
    const delExp = await request(app)
      .delete(`/api/households/${household._id}/expenses/${exp1Id}`)
      .set('Authorization', `Bearer ${aliceToken}`);
    assert.equal(delExp.status, 200);
    assert.equal(
      delExp.body.data.balances.byCurrency.INR.totalExpensesAmount,
      0
    );
    assert.equal(
      delExp.body.data.balances.byCurrency.INR.members[0].netBalance,
      0
    );
  });
});
