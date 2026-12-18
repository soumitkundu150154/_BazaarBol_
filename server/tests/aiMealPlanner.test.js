import { afterEach, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import request from 'supertest';

process.env.JWT_SECRET = 'test-only-jwt-secret-key-for-bazaarbol-ai-tests';
process.env.JWT_EXPIRES_IN = '1h';
process.env.NODE_ENV = 'test';

import app from '../src/app.js';
import User from '../src/models/User.js';
import RegionalPrice from '../src/models/RegionalPrice.js';
import { createGroqAdapter } from '../src/ai/adapters/groqAdapter.js';
import { createGeminiAdapter } from '../src/ai/adapters/geminiAdapter.js';
import { createMealPlanAiService } from '../src/ai/aiService.js';
import { extractContextFromPrompt } from '../src/ai/promptParser.js';

const validAiPayload = {
  recipe: {
    name: 'Spiced Lentil & Spinach Bowl',
    description: 'Hearty high-protein weeknight lentil dish.',
    category: 'Dinner',
    cuisine: 'South Asian',
    preparationTime: 10,
    cookingTime: 25,
    servings: 2,
    dietaryTags: ['Vegetarian', 'High-Protein'],
    ingredients: [
      { name: 'Red lentils', quantity: 1, unit: 'cup', price: 999 },
      { name: 'Spinach', quantity: 150, unit: 'g', estimatedCost: 40 },
    ],
    instructions: ['Rinse lentils.', 'Simmer with spinach and spices.'],
    totalPrice: 500,
  },
  estimatedTotalCost: 500,
  alternatives: [
    {
      title: 'Chickpea & Spinach Curry',
      reason: 'Uses canned chickpeas for faster prep.',
      substitutionSummary: 'Swap red lentils for 2 cups cooked chickpeas.',
    },
  ],
  notes: 'Serve with steamed rice or flatbread.',
};

const makeMockResponse = ({ ok = true, status = 200, jsonBody }) => ({
  ok,
  status,
  async json() {
    return jsonBody;
  },
});

describe('AI Smart Meal Planner (Groq & Gemini Adapters + Zod Validation)', () => {
  const originalEnv = { ...process.env };
  let usersStore;

  beforeEach((t) => {
    usersStore = [];

    t.mock.method(User, 'findOne', (query = {}) => ({
      select() {
        return this;
      },
      then(onFulfilled, onRejected) {
        const found = usersStore.find(
          (u) => u.email === String(query.email).toLowerCase()
        );
        return Promise.resolve(found || null).then(onFulfilled, onRejected);
      },
    }));

    t.mock.method(User, 'findById', (id) => ({
      select() {
        return this;
      },
      then(onFulfilled, onRejected) {
        const found = usersStore.find((u) => String(u._id) === String(id));
        return Promise.resolve(found || null).then(onFulfilled, onRejected);
      },
    }));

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
    t.mock.method(RegionalPrice, 'find', async () => []);
    t.mock.method(RegionalPrice, 'countDocuments', async () => 0);
  });

  afterEach((t) => {
    t.mock.restoreAll();
    process.env = { ...originalEnv };
  });

  describe('Groq Adapter', () => {
    it('calls Groq chat completions endpoint with configured model and parses JSON', async () => {
      let capturedUrl = '';
      let capturedInit = null;

      const adapter = createGroqAdapter({
        apiKey: 'groq-test-key',
        model: 'llama-3.3-70b-versatile',
        fetchFn: async (url, init) => {
          capturedUrl = url;
          capturedInit = init;
          return makeMockResponse({
            jsonBody: {
              choices: [
                {
                  message: {
                    content: JSON.stringify(validAiPayload),
                  },
                },
              ],
            },
          });
        },
      });

      const result = await adapter.generateMealPlan({
        systemPrompt: 'sys',
        userPrompt: 'usr',
      });

      assert.equal(
        capturedUrl,
        'https://api.groq.com/openai/v1/chat/completions'
      );
      assert.equal(capturedInit.headers.Authorization, 'Bearer groq-test-key');
      const sentBody = JSON.parse(capturedInit.body);
      assert.equal(sentBody.model, 'llama-3.3-70b-versatile');
      assert.equal(result.provider, 'groq');
      assert.equal(result.model, 'llama-3.3-70b-versatile');
      assert.equal(result.rawJson.recipe.name, 'Spiced Lentil & Spinach Bowl');
    });

    it('handles missing Groq key, rate limits (429), and malformed JSON', async () => {
      const noKeyAdapter = createGroqAdapter({
        apiKey: '',
        model: 'llama-3.3-70b-versatile',
      });
      await assert.rejects(
        () => noKeyAdapter.generateMealPlan({ systemPrompt: 's', userPrompt: 'u' }),
        (err) => err.statusCode === 503
      );

      const rateLimitAdapter = createGroqAdapter({
        apiKey: 'k',
        model: 'llama-3.3-70b-versatile',
        fetchFn: async () => makeMockResponse({ ok: false, status: 429 }),
      });
      await assert.rejects(
        () =>
          rateLimitAdapter.generateMealPlan({ systemPrompt: 's', userPrompt: 'u' }),
        (err) => err.statusCode === 429
      );

      const badJsonAdapter = createGroqAdapter({
        apiKey: 'k',
        model: 'llama-3.3-70b-versatile',
        fetchFn: async () =>
          makeMockResponse({
            jsonBody: { choices: [{ message: { content: 'not valid json{' } }] },
          }),
      });
      await assert.rejects(
        () => badJsonAdapter.generateMealPlan({ systemPrompt: 's', userPrompt: 'u' }),
        (err) => err.statusCode === 502
      );
    });
  });

  describe('Gemini Adapter', () => {
    it('calls Gemini generateContent endpoint with configured model and strips markdown fences', async () => {
      let capturedUrl = '';
      let capturedInit = null;

      const adapter = createGeminiAdapter({
        apiKey: 'gemini-test-key',
        model: 'gemini-2.5-flash',
        fetchFn: async (url, init) => {
          capturedUrl = url;
          capturedInit = init;
          return makeMockResponse({
            jsonBody: {
              candidates: [
                {
                  content: {
                    parts: [
                      {
                        text: `\`\`\`json\n${JSON.stringify(validAiPayload)}\n\`\`\``,
                      },
                    ],
                  },
                },
              ],
            },
          });
        },
      });

      const result = await adapter.generateMealPlan({
        systemPrompt: 'sys',
        userPrompt: 'usr',
      });

      assert.equal(
        capturedUrl,
        'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent'
      );
      assert.equal(capturedInit.headers['x-goog-api-key'], 'gemini-test-key');
      assert.equal(result.provider, 'gemini');
      assert.equal(result.model, 'gemini-2.5-flash');
      assert.equal(result.rawJson.recipe.name, 'Spiced Lentil & Spinach Bowl');
    });

    it('handles missing Gemini key, rate limits (429), and provider 500 errors', async () => {
      const noKeyAdapter = createGeminiAdapter({
        apiKey: '',
        model: 'gemini-2.5-flash',
      });
      await assert.rejects(
        () => noKeyAdapter.generateMealPlan({ systemPrompt: 's', userPrompt: 'u' }),
        (err) => err.statusCode === 503
      );

      const rateLimitAdapter = createGeminiAdapter({
        apiKey: 'k',
        model: 'gemini-2.5-flash',
        fetchFn: async () => makeMockResponse({ ok: false, status: 429 }),
      });
      await assert.rejects(
        () =>
          rateLimitAdapter.generateMealPlan({ systemPrompt: 's', userPrompt: 'u' }),
        (err) => err.statusCode === 429
      );

      const serverErrAdapter = createGeminiAdapter({
        apiKey: 'k',
        model: 'gemini-2.5-flash',
        fetchFn: async () => makeMockResponse({ ok: false, status: 500 }),
      });
      await assert.rejects(
        () =>
          serverErrAdapter.generateMealPlan({ systemPrompt: 's', userPrompt: 'u' }),
        (err) => err.statusCode === 502
      );
    });
  });

  describe('Provider Switching, Zod Validation & Price Stripping', () => {
    it('returns identical application response shape when switching between groq and gemini and strips AI price fields', async () => {
      let currentProvider = 'groq';

      const service = createMealPlanAiService({
        getConfig: () => ({
          provider: currentProvider,
          groqApiKey: 'g-key',
          groqModel: 'llama-3.3-70b-versatile',
          geminiApiKey: 'gem-key',
          geminiModel: 'gemini-2.5-flash',
        }),
        fetchFn: async (url) => {
          if (url.includes('groq.com')) {
            return makeMockResponse({
              jsonBody: {
                choices: [{ message: { content: JSON.stringify(validAiPayload) } }],
              },
            });
          }
          return makeMockResponse({
            jsonBody: {
              candidates: [
                {
                  content: {
                    parts: [{ text: JSON.stringify(validAiPayload) }],
                  },
                },
              ],
            },
          });
        },
      });

      const requestBody = {
        prompt: 'Make a lentil spinach dinner for 4 under 500 BDT',
        peopleCount: 4,
        budget: '500 BDT',
        availableIngredients: ['lentils', 'spinach'],
        preferences: ['vegetarian'],
      };

      currentProvider = 'groq';
      const groqRes = await service.generateMealPlan(requestBody);

      currentProvider = 'gemini';
      const geminiRes = await service.generateMealPlan(requestBody);

      assert.deepEqual(Object.keys(groqRes).sort(), Object.keys(geminiRes).sort());
      assert.deepEqual(groqRes.mealPlan, geminiRes.mealPlan);
      assert.deepEqual(groqRes.requestContext, geminiRes.requestContext);

      assert.equal(groqRes.meta.provider, 'groq');
      assert.equal(geminiRes.meta.provider, 'gemini');
      assert.equal(groqRes.mealPlan.recipe.servings, 4);
      // Quantities scaled from AI servings=2 to requested peopleCount=4
      assert.equal(groqRes.mealPlan.recipe.ingredients[0].quantity, 2);
      assert.equal(groqRes.mealPlan.recipe.ingredients[1].quantity, 300);

      // AI-generated price/cost calculations are stripped and never trusted
      assert.equal('estimatedTotalCost' in groqRes.mealPlan, false);
      assert.equal('totalPrice' in groqRes.mealPlan.recipe, false);
      assert.equal('price' in groqRes.mealPlan.recipe.ingredients[0], false);
      assert.equal('estimatedCost' in groqRes.mealPlan.recipe.ingredients[1], false);
    });

    it('extracts people count, meal slot, and budget automatically from natural-language-only prompts', async () => {
      assert.deepEqual(extractContextFromPrompt('Chicken biriyani for 6 people'), {
        peopleCount: 6,
        mealType: undefined,
        budget: null,
      });

      assert.deepEqual(
        extractContextFromPrompt('Quick vegetarian dinner for four people under 500 BDT'),
        {
          peopleCount: 4,
          mealType: 'dinner',
          budget: '500 BDT',
        }
      );

      let capturedPrompt = '';
      const service = createMealPlanAiService({
        getConfig: () => ({
          provider: 'groq',
          groqApiKey: 'g-key',
          groqModel: 'llama-3.3-70b-versatile',
          geminiApiKey: '',
          geminiModel: 'gemini-2.5-flash',
        }),
        fetchFn: async (_url, init) => {
          const parsedBody = JSON.parse(init.body);
          capturedPrompt = parsedBody.messages[1].content;
          return makeMockResponse({
            jsonBody: {
              choices: [
                {
                  message: {
                    content: JSON.stringify({
                      ...validAiPayload,
                      recipe: {
                        ...validAiPayload.recipe,
                        name: 'Chicken Biriyani',
                        servings: 2,
                      },
                    }),
                  },
                },
              ],
            },
          });
        },
      });

      const res = await service.generateMealPlan({
        prompt: 'Chicken biriyani for 6 people',
      });

      assert.match(capturedPrompt, /People count \(target servings\): 6/);
      assert.equal(res.mealPlan.recipe.name, 'Chicken Biriyani');
      assert.equal(res.mealPlan.recipe.servings, 6);
      assert.equal(res.mealPlan.recipe.ingredients[0].quantity, 3);
      assert.equal(res.mealPlan.recipe.ingredients[1].quantity, 450);
      assert.equal(res.requestContext.peopleCount, 6);
      assert.equal(res.requestContext.dishName, 'Chicken Biriyani');
    });

    it('rejects invalid AI schema output using Zod and rejects unsupported AI_PROVIDER', async () => {
      const badSchemaService = createMealPlanAiService({
        getConfig: () => ({
          provider: 'groq',
          groqApiKey: 'g-key',
          groqModel: 'llama-3.3-70b-versatile',
          geminiApiKey: '',
          geminiModel: 'gemini-2.5-flash',
        }),
        fetchFn: async () =>
          makeMockResponse({
            jsonBody: {
              choices: [
                {
                  message: {
                    content: JSON.stringify({
                      recipe: {
                        name: 'Incomplete',
                        category: 'invalid-category',
                        ingredients: [],
                        instructions: [],
                      },
                    }),
                  },
                },
              ],
            },
          }),
      });

      await assert.rejects(
        () => badSchemaService.generateMealPlan({ dishName: 'Soup', peopleCount: 2 }),
        (err) => err.statusCode === 502
      );

      const unknownProviderService = createMealPlanAiService({
        getConfig: () => ({
          provider: 'unknown-llm',
          groqApiKey: '',
          groqModel: '',
          geminiApiKey: '',
          geminiModel: '',
        }),
      });

      await assert.rejects(
        () =>
          unknownProviderService.generateMealPlan({ dishName: 'Soup', peopleCount: 2 }),
        (err) => err.statusCode === 500
      );
    });
  });

  describe('POST /api/ai/generate-meal-plan Endpoint', () => {
    it('enforces auth, validates input, and works seamlessly across AI_PROVIDER switches', async (t) => {
      const unauthRes = await request(app)
        .post('/api/ai/generate-meal-plan')
        .send({ prompt: 'Dinner for 2' });
      assert.equal(unauthRes.status, 401);

      const regRes = await request(app).post('/api/auth/register').send({
        name: 'Planner User',
        email: 'planner@example.com',
        password: 'Password123!',
      });
      const token = regRes.body.data.token;

      const invalidReqRes = await request(app)
        .post('/api/ai/generate-meal-plan')
        .set('Authorization', `Bearer ${token}`)
        .send({ peopleCount: 3 });
      assert.equal(invalidReqRes.status, 400);

      t.mock.method(globalThis, 'fetch', async (url) => {
        if (String(url).includes('groq.com')) {
          return makeMockResponse({
            jsonBody: {
              choices: [{ message: { content: JSON.stringify(validAiPayload) } }],
            },
          });
        }
        return makeMockResponse({
          jsonBody: {
            candidates: [
              {
                content: { parts: [{ text: JSON.stringify(validAiPayload) }] },
              },
            ],
          },
        });
      });

      process.env.AI_PROVIDER = 'groq';
      process.env.GROQ_API_KEY = 'mock-groq-key';
      process.env.GROQ_MODEL = 'llama-3.3-70b-versatile';

      const groqHttpRes = await request(app)
        .post('/api/ai/generate-meal-plan')
        .set('Authorization', `Bearer ${token}`)
        .send({
          dishName: 'Lentil Bowl',
          peopleCount: 2,
          budget: '400 BDT',
          availableIngredients: ['lentils', 'spinach'],
          preferences: ['vegetarian'],
        });

      assert.equal(groqHttpRes.status, 200);
      assert.equal(groqHttpRes.body.status, 'ok');
      assert.equal(groqHttpRes.body.data.meta.provider, 'groq');
      assert.equal(
        groqHttpRes.body.data.mealPlan.recipe.name,
        'Spiced Lentil & Spinach Bowl'
      );

      process.env.AI_PROVIDER = 'gemini';
      process.env.GEMINI_API_KEY = 'mock-gemini-key';
      process.env.GEMINI_MODEL = 'gemini-2.5-flash';

      const geminiHttpRes = await request(app)
        .post('/api/ai/generate-meal-plan')
        .set('Authorization', `Bearer ${token}`)
        .send({
          dishName: 'Lentil Bowl',
          peopleCount: 2,
          budget: '400 BDT',
          availableIngredients: ['lentils', 'spinach'],
          preferences: ['vegetarian'],
        });

      assert.equal(geminiHttpRes.status, 200);
      assert.equal(geminiHttpRes.body.status, 'ok');
      assert.equal(geminiHttpRes.body.data.meta.provider, 'gemini');
      assert.deepEqual(
        geminiHttpRes.body.data.mealPlan,
        groqHttpRes.body.data.mealPlan
      );
    });
  });
});
