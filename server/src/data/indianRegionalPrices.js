import mongoose from 'mongoose';
import { normalizeIngredientName, normalizeUnit } from '../utils/ingredients.js';
import RegionalPrice from '../models/RegionalPrice.js';

// Benchmark date for public Indian Department of Consumer Affairs (DoCA) / PMS
// average commodity reference figures (2025-2026 published ranges) + regional baseline estimates.
export const REGIONAL_DATASET_UPDATED_AT = new Date('2026-02-01T00:00:00.000Z');

const DOCA_SOURCE =
  'DoCA India Price Monitoring System (2025-2026 Average Retail Benchmark)';
const STAPLES_ESTIMATE_SOURCE =
  'BazaarBol India Regional Kitchen Baseline Estimate (2026)';

/**
 * Core Indian regional baseline dataset.
 * High-confidence rows correspond to DoCA-tracked essential food commodities;
 * medium/low-confidence rows provide honest fallback estimates labeled clearly
 * as estimates rather than live retailer quotes.
 */
const BASELINE_ROWS = [
  // DoCA Essential Commodity Benchmarks (All-India baselines)
  { name: 'Rice', category: 'grains', priceAmount: 46, basisQuantity: 1, basisUnit: 'kg', dataSource: DOCA_SOURCE, confidence: 'high' },
  { name: 'Basmati Rice', category: 'grains', priceAmount: 115, basisQuantity: 1, basisUnit: 'kg', dataSource: STAPLES_ESTIMATE_SOURCE, confidence: 'medium' },
  { name: 'Wheat Flour', category: 'grains', priceAmount: 38, basisQuantity: 1, basisUnit: 'kg', dataSource: DOCA_SOURCE, confidence: 'high' },
  { name: 'Atta', category: 'grains', priceAmount: 38, basisQuantity: 1, basisUnit: 'kg', dataSource: DOCA_SOURCE, confidence: 'high' },
  { name: 'Tur Dal', category: 'pulses', priceAmount: 132, basisQuantity: 1, basisUnit: 'kg', dataSource: DOCA_SOURCE, confidence: 'high' },
  { name: 'Toor Dal', category: 'pulses', priceAmount: 132, basisQuantity: 1, basisUnit: 'kg', dataSource: DOCA_SOURCE, confidence: 'high' },
  { name: 'Moong Dal', category: 'pulses', priceAmount: 114, basisQuantity: 1, basisUnit: 'kg', dataSource: DOCA_SOURCE, confidence: 'high' },
  { name: 'Urad Dal', category: 'pulses', priceAmount: 122, basisQuantity: 1, basisUnit: 'kg', dataSource: DOCA_SOURCE, confidence: 'high' },
  { name: 'Masoor Dal', category: 'pulses', priceAmount: 94, basisQuantity: 1, basisUnit: 'kg', dataSource: DOCA_SOURCE, confidence: 'high' },
  { name: 'Red Lentil', category: 'pulses', priceAmount: 94, basisQuantity: 1, basisUnit: 'kg', dataSource: DOCA_SOURCE, confidence: 'high' },
  { name: 'Gram Dal', category: 'pulses', priceAmount: 92, basisQuantity: 1, basisUnit: 'kg', dataSource: DOCA_SOURCE, confidence: 'high' },
  { name: 'Chickpea', category: 'pulses', priceAmount: 110, basisQuantity: 1, basisUnit: 'kg', dataSource: STAPLES_ESTIMATE_SOURCE, confidence: 'medium' },
  { name: 'Onion', category: 'vegetables', priceAmount: 40, basisQuantity: 1, basisUnit: 'kg', dataSource: DOCA_SOURCE, confidence: 'high' },
  { name: 'Potato', category: 'vegetables', priceAmount: 24, basisQuantity: 1, basisUnit: 'kg', dataSource: DOCA_SOURCE, confidence: 'high' },
  { name: 'Tomato', category: 'vegetables', priceAmount: 45, basisQuantity: 1, basisUnit: 'kg', dataSource: DOCA_SOURCE, confidence: 'high' },
  { name: 'Mustard Oil', category: 'oils', priceAmount: 200, basisQuantity: 1, basisUnit: 'l', dataSource: DOCA_SOURCE, confidence: 'high' },
  { name: 'Cooking Oil', category: 'oils', priceAmount: 155, basisQuantity: 1, basisUnit: 'l', dataSource: DOCA_SOURCE, confidence: 'medium' },
  { name: 'Vegetable Oil', category: 'oils', priceAmount: 150, basisQuantity: 1, basisUnit: 'l', dataSource: DOCA_SOURCE, confidence: 'medium' },
  { name: 'Milk', category: 'dairy', priceAmount: 60, basisQuantity: 1, basisUnit: 'l', dataSource: DOCA_SOURCE, confidence: 'high' },
  { name: 'Sugar', category: 'pantry', priceAmount: 58, basisQuantity: 1, basisUnit: 'kg', dataSource: DOCA_SOURCE, confidence: 'high' },
  { name: 'Salt', category: 'pantry', priceAmount: 26, basisQuantity: 1, basisUnit: 'kg', dataSource: DOCA_SOURCE, confidence: 'high' },
  { name: 'Egg', category: 'protein', priceAmount: 7, basisQuantity: 1, basisUnit: 'piece', dataSource: DOCA_SOURCE, confidence: 'high' },

  // Common household kitchen staples (clearly labeled regional baseline estimates)
  { name: 'Chicken', category: 'protein', priceAmount: 260, basisQuantity: 1, basisUnit: 'kg', dataSource: STAPLES_ESTIMATE_SOURCE, confidence: 'medium' },
  { name: 'Paneer', category: 'dairy', priceAmount: 420, basisQuantity: 1, basisUnit: 'kg', dataSource: STAPLES_ESTIMATE_SOURCE, confidence: 'medium' },
  { name: 'Tofu', category: 'protein', priceAmount: 180, basisQuantity: 1, basisUnit: 'kg', dataSource: STAPLES_ESTIMATE_SOURCE, confidence: 'medium' },
  { name: 'Soya Chunk', category: 'protein', priceAmount: 160, basisQuantity: 1, basisUnit: 'kg', dataSource: STAPLES_ESTIMATE_SOURCE, confidence: 'medium' },
  { name: 'Yogurt', category: 'dairy', priceAmount: 90, basisQuantity: 1, basisUnit: 'kg', dataSource: STAPLES_ESTIMATE_SOURCE, confidence: 'medium' },
  { name: 'Curd', category: 'dairy', priceAmount: 90, basisQuantity: 1, basisUnit: 'kg', dataSource: STAPLES_ESTIMATE_SOURCE, confidence: 'medium' },
  { name: 'Yogurt', category: 'dairy', priceAmount: 90, basisQuantity: 1, basisUnit: 'l', dataSource: STAPLES_ESTIMATE_SOURCE, confidence: 'low' },
  { name: 'Butter', category: 'dairy', priceAmount: 560, basisQuantity: 1, basisUnit: 'kg', dataSource: STAPLES_ESTIMATE_SOURCE, confidence: 'medium' },
  { name: 'Ghee', category: 'dairy', priceAmount: 650, basisQuantity: 1, basisUnit: 'l', dataSource: STAPLES_ESTIMATE_SOURCE, confidence: 'medium' },
  { name: 'Ghee', category: 'dairy', priceAmount: 680, basisQuantity: 1, basisUnit: 'kg', dataSource: STAPLES_ESTIMATE_SOURCE, confidence: 'medium' },
  { name: 'Garlic', category: 'vegetables', priceAmount: 220, basisQuantity: 1, basisUnit: 'kg', dataSource: STAPLES_ESTIMATE_SOURCE, confidence: 'medium' },
  { name: 'Ginger', category: 'vegetables', priceAmount: 140, basisQuantity: 1, basisUnit: 'kg', dataSource: STAPLES_ESTIMATE_SOURCE, confidence: 'medium' },
  { name: 'Spinach', category: 'vegetables', priceAmount: 60, basisQuantity: 1, basisUnit: 'kg', dataSource: STAPLES_ESTIMATE_SOURCE, confidence: 'medium' },
  { name: 'Green Chili', category: 'vegetables', priceAmount: 100, basisQuantity: 1, basisUnit: 'kg', dataSource: STAPLES_ESTIMATE_SOURCE, confidence: 'medium' },
  { name: 'Bell Pepper', category: 'vegetables', priceAmount: 90, basisQuantity: 1, basisUnit: 'kg', dataSource: STAPLES_ESTIMATE_SOURCE, confidence: 'medium' },
  { name: 'Carrot', category: 'vegetables', priceAmount: 55, basisQuantity: 1, basisUnit: 'kg', dataSource: STAPLES_ESTIMATE_SOURCE, confidence: 'medium' },
  { name: 'Cauliflower', category: 'vegetables', priceAmount: 50, basisQuantity: 1, basisUnit: 'kg', dataSource: STAPLES_ESTIMATE_SOURCE, confidence: 'medium' },
  { name: 'Green Pea', category: 'vegetables', priceAmount: 110, basisQuantity: 1, basisUnit: 'kg', dataSource: STAPLES_ESTIMATE_SOURCE, confidence: 'medium' },
  { name: 'Lemon', category: 'produce', priceAmount: 6, basisQuantity: 1, basisUnit: 'piece', dataSource: STAPLES_ESTIMATE_SOURCE, confidence: 'medium' },
  { name: 'Lemon', category: 'produce', priceAmount: 120, basisQuantity: 1, basisUnit: 'kg', dataSource: STAPLES_ESTIMATE_SOURCE, confidence: 'medium' },
  { name: 'Fresh Cilantro', category: 'herbs', priceAmount: 120, basisQuantity: 1, basisUnit: 'kg', dataSource: STAPLES_ESTIMATE_SOURCE, confidence: 'low' },
  { name: 'Turmeric', category: 'spices', priceAmount: 280, basisQuantity: 1, basisUnit: 'kg', dataSource: STAPLES_ESTIMATE_SOURCE, confidence: 'medium' },
  { name: 'Cumin', category: 'spices', priceAmount: 520, basisQuantity: 1, basisUnit: 'kg', dataSource: STAPLES_ESTIMATE_SOURCE, confidence: 'medium' },
  { name: 'Chili Powder', category: 'spices', priceAmount: 360, basisQuantity: 1, basisUnit: 'kg', dataSource: STAPLES_ESTIMATE_SOURCE, confidence: 'medium' },
  { name: 'Ground Coriander', category: 'spices', priceAmount: 300, basisQuantity: 1, basisUnit: 'kg', dataSource: STAPLES_ESTIMATE_SOURCE, confidence: 'medium' },
  { name: 'Garam Masala', category: 'spices', priceAmount: 650, basisQuantity: 1, basisUnit: 'kg', dataSource: STAPLES_ESTIMATE_SOURCE, confidence: 'medium' },
  { name: 'Black Pepper', category: 'spices', priceAmount: 820, basisQuantity: 1, basisUnit: 'kg', dataSource: STAPLES_ESTIMATE_SOURCE, confidence: 'medium' },
  { name: 'Bread', category: 'bakery', priceAmount: 45, basisQuantity: 1, basisUnit: 'pack', dataSource: STAPLES_ESTIMATE_SOURCE, confidence: 'medium' },
  { name: 'Pasta', category: 'grains', priceAmount: 180, basisQuantity: 1, basisUnit: 'kg', dataSource: STAPLES_ESTIMATE_SOURCE, confidence: 'medium' },
  { name: 'Olive Oil', category: 'oils', priceAmount: 950, basisQuantity: 1, basisUnit: 'l', dataSource: STAPLES_ESTIMATE_SOURCE, confidence: 'medium' },
  { name: 'Coconut Milk', category: 'pantry', priceAmount: 240, basisQuantity: 1, basisUnit: 'l', dataSource: STAPLES_ESTIMATE_SOURCE, confidence: 'medium' },
  { name: 'Banana', category: 'fruits', priceAmount: 50, basisQuantity: 1, basisUnit: 'kg', dataSource: STAPLES_ESTIMATE_SOURCE, confidence: 'medium' },
  { name: 'Banana', category: 'fruits', priceAmount: 5, basisQuantity: 1, basisUnit: 'piece', dataSource: STAPLES_ESTIMATE_SOURCE, confidence: 'medium' },
];

// Regional city multipliers applied transparently for metro cost-of-living variations
const CITY_REGIONAL_OVERRIDES = [
  { city: 'Mumbai', state: 'Maharashtra', factor: 1.08 },
  { city: 'Bengaluru', state: 'Karnataka', factor: 1.06 },
  { city: 'Delhi', state: 'Delhi', factor: 1.04 },
  { city: 'Pune', state: 'Maharashtra', factor: 1.04 },
  { city: 'Hyderabad', state: 'Telangana', factor: 1.02 },
  { city: 'Chennai', state: 'Tamil Nadu', factor: 1.03 },
  { city: 'Kolkata', state: 'West Bengal', factor: 0.96 },
];

export const buildRegionalSeedDocuments = () => {
  const docs = [];

  for (const row of BASELINE_ROWS) {
    const unitInfo = normalizeUnit(row.basisUnit);
    const normName = normalizeIngredientName(row.name);

    // National All-India baseline
    docs.push({
      name: row.name,
      normalizedName: normName,
      category: row.category,
      priceAmount: row.priceAmount,
      basisQuantity: row.basisQuantity,
      basisUnit: unitInfo.canonical || row.basisUnit,
      normalizedUnit: unitInfo.canonical,
      unitGroup: unitInfo.group,
      currency: 'INR',
      country: 'India',
      state: '',
      city: 'All-India',
      dataSource: row.dataSource,
      confidence: row.confidence,
      isEstimate: true,
      lastUpdated: REGIONAL_DATASET_UPDATED_AT,
    });

    // Major city regional variants
    for (const region of CITY_REGIONAL_OVERRIDES) {
      docs.push({
        name: row.name,
        normalizedName: normName,
        category: row.category,
        priceAmount: Math.round(row.priceAmount * region.factor * 100) / 100,
        basisQuantity: row.basisQuantity,
        basisUnit: unitInfo.canonical || row.basisUnit,
        normalizedUnit: unitInfo.canonical,
        unitGroup: unitInfo.group,
        currency: 'INR',
        country: 'India',
        state: region.state,
        city: region.city,
        dataSource: `${row.dataSource} (${region.city} Index)`,
        confidence: row.confidence === 'high' ? 'medium' : 'low',
        isEstimate: true,
        lastUpdated: REGIONAL_DATASET_UPDATED_AT,
      });
    }
  }

  return docs;
};

let seedPromise = null;

export const seedRegionalPricesIfNeeded = async () => {
  if (
    mongoose.connection?.readyState !== 1 ||
    typeof RegionalPrice.countDocuments !== 'function'
  ) {
    return;
  }
  const existingCount = await RegionalPrice.countDocuments({});
  if (existingCount > 0) {
    return;
  }
  if (!seedPromise) {
    seedPromise = (async () => {
      try {
        const docs = buildRegionalSeedDocuments();
        if (typeof RegionalPrice.bulkWrite === 'function') {
          const ops = docs.map((doc) => ({
            updateOne: {
              filter: {
                normalizedName: doc.normalizedName,
                unitGroup: doc.unitGroup,
                country: doc.country,
                state: doc.state,
                city: doc.city,
              },
              update: { $setOnInsert: doc },
              upsert: true,
            },
          }));
          await RegionalPrice.bulkWrite(ops, { ordered: false });
        }
      } finally {
        seedPromise = null;
      }
    })();
  }
  await seedPromise;
};
