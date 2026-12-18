import mongoose from 'mongoose';
import {
  convertIngredientQuantityForPricing,
  normalizeIngredientName,
  normalizeUnit,
} from '../utils/ingredients.js';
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
export const BASELINE_ROWS = [
  // DoCA Essential Commodity Benchmarks (All-India baselines)
  { name: 'Rice', category: 'grains', priceAmount: 46, basisQuantity: 1, basisUnit: 'kg', dataSource: DOCA_SOURCE, confidence: 'high' },
  { name: 'Basmati Rice', category: 'grains', priceAmount: 115, basisQuantity: 1, basisUnit: 'kg', dataSource: STAPLES_ESTIMATE_SOURCE, confidence: 'medium' },
  { name: 'Wheat Flour', category: 'grains', priceAmount: 38, basisQuantity: 1, basisUnit: 'kg', dataSource: DOCA_SOURCE, confidence: 'high' },
  { name: 'Atta', category: 'grains', priceAmount: 38, basisQuantity: 1, basisUnit: 'kg', dataSource: DOCA_SOURCE, confidence: 'high' },
  { name: 'All Purpose Flour', category: 'bakery', priceAmount: 48, basisQuantity: 1, basisUnit: 'kg', dataSource: STAPLES_ESTIMATE_SOURCE, confidence: 'medium' },
  { name: 'Gram Flour', category: 'pulses', priceAmount: 98, basisQuantity: 1, basisUnit: 'kg', dataSource: STAPLES_ESTIMATE_SOURCE, confidence: 'medium' },
  { name: 'Cornstarch', category: 'bakery', priceAmount: 110, basisQuantity: 1, basisUnit: 'kg', dataSource: STAPLES_ESTIMATE_SOURCE, confidence: 'medium' },
  { name: 'Oats', category: 'grains', priceAmount: 160, basisQuantity: 1, basisUnit: 'kg', dataSource: STAPLES_ESTIMATE_SOURCE, confidence: 'medium' },
  { name: 'Semolina', category: 'grains', priceAmount: 54, basisQuantity: 1, basisUnit: 'kg', dataSource: STAPLES_ESTIMATE_SOURCE, confidence: 'medium' },
  { name: 'Pasta', category: 'grains', priceAmount: 180, basisQuantity: 1, basisUnit: 'kg', dataSource: STAPLES_ESTIMATE_SOURCE, confidence: 'medium' },
  { name: 'Noodle', category: 'grains', priceAmount: 140, basisQuantity: 1, basisUnit: 'kg', dataSource: STAPLES_ESTIMATE_SOURCE, confidence: 'medium' },

  // Pulses & legumes
  { name: 'Tur Dal', category: 'pulses', priceAmount: 132, basisQuantity: 1, basisUnit: 'kg', dataSource: DOCA_SOURCE, confidence: 'high' },
  { name: 'Toor Dal', category: 'pulses', priceAmount: 132, basisQuantity: 1, basisUnit: 'kg', dataSource: DOCA_SOURCE, confidence: 'high' },
  { name: 'Moong Dal', category: 'pulses', priceAmount: 114, basisQuantity: 1, basisUnit: 'kg', dataSource: DOCA_SOURCE, confidence: 'high' },
  { name: 'Urad Dal', category: 'pulses', priceAmount: 122, basisQuantity: 1, basisUnit: 'kg', dataSource: DOCA_SOURCE, confidence: 'high' },
  { name: 'Masoor Dal', category: 'pulses', priceAmount: 94, basisQuantity: 1, basisUnit: 'kg', dataSource: DOCA_SOURCE, confidence: 'high' },
  { name: 'Red Lentil', category: 'pulses', priceAmount: 94, basisQuantity: 1, basisUnit: 'kg', dataSource: DOCA_SOURCE, confidence: 'high' },
  { name: 'Gram Dal', category: 'pulses', priceAmount: 92, basisQuantity: 1, basisUnit: 'kg', dataSource: DOCA_SOURCE, confidence: 'high' },
  { name: 'Chickpea', category: 'pulses', priceAmount: 110, basisQuantity: 1, basisUnit: 'kg', dataSource: STAPLES_ESTIMATE_SOURCE, confidence: 'medium' },
  { name: 'Kidney Bean', category: 'pulses', priceAmount: 135, basisQuantity: 1, basisUnit: 'kg', dataSource: STAPLES_ESTIMATE_SOURCE, confidence: 'medium' },
  { name: 'Black Bean', category: 'pulses', priceAmount: 135, basisQuantity: 1, basisUnit: 'kg', dataSource: STAPLES_ESTIMATE_SOURCE, confidence: 'medium' },
  { name: 'Green Pea', category: 'vegetables', priceAmount: 110, basisQuantity: 1, basisUnit: 'kg', dataSource: STAPLES_ESTIMATE_SOURCE, confidence: 'medium' },

  // Vegetables
  { name: 'Onion', category: 'vegetables', priceAmount: 40, basisQuantity: 1, basisUnit: 'kg', dataSource: DOCA_SOURCE, confidence: 'high' },
  { name: 'Potato', category: 'vegetables', priceAmount: 24, basisQuantity: 1, basisUnit: 'kg', dataSource: DOCA_SOURCE, confidence: 'high' },
  { name: 'Tomato', category: 'vegetables', priceAmount: 45, basisQuantity: 1, basisUnit: 'kg', dataSource: DOCA_SOURCE, confidence: 'high' },
  { name: 'Garlic', category: 'vegetables', priceAmount: 220, basisQuantity: 1, basisUnit: 'kg', dataSource: STAPLES_ESTIMATE_SOURCE, confidence: 'medium' },
  { name: 'Ginger', category: 'vegetables', priceAmount: 140, basisQuantity: 1, basisUnit: 'kg', dataSource: STAPLES_ESTIMATE_SOURCE, confidence: 'medium' },
  { name: 'Spinach', category: 'vegetables', priceAmount: 60, basisQuantity: 1, basisUnit: 'kg', dataSource: STAPLES_ESTIMATE_SOURCE, confidence: 'medium' },
  { name: 'Green Chili', category: 'vegetables', priceAmount: 100, basisQuantity: 1, basisUnit: 'kg', dataSource: STAPLES_ESTIMATE_SOURCE, confidence: 'medium' },
  { name: 'Bell Pepper', category: 'vegetables', priceAmount: 90, basisQuantity: 1, basisUnit: 'kg', dataSource: STAPLES_ESTIMATE_SOURCE, confidence: 'medium' },
  { name: 'Carrot', category: 'vegetables', priceAmount: 55, basisQuantity: 1, basisUnit: 'kg', dataSource: STAPLES_ESTIMATE_SOURCE, confidence: 'medium' },
  { name: 'Cauliflower', category: 'vegetables', priceAmount: 50, basisQuantity: 1, basisUnit: 'kg', dataSource: STAPLES_ESTIMATE_SOURCE, confidence: 'medium' },
  { name: 'Broccoli', category: 'vegetables', priceAmount: 130, basisQuantity: 1, basisUnit: 'kg', dataSource: STAPLES_ESTIMATE_SOURCE, confidence: 'medium' },
  { name: 'Mushroom', category: 'vegetables', priceAmount: 220, basisQuantity: 1, basisUnit: 'kg', dataSource: STAPLES_ESTIMATE_SOURCE, confidence: 'medium' },
  { name: 'Cucumber', category: 'vegetables', priceAmount: 45, basisQuantity: 1, basisUnit: 'kg', dataSource: STAPLES_ESTIMATE_SOURCE, confidence: 'medium' },
  { name: 'Cabbage', category: 'vegetables', priceAmount: 35, basisQuantity: 1, basisUnit: 'kg', dataSource: STAPLES_ESTIMATE_SOURCE, confidence: 'medium' },
  { name: 'Eggplant', category: 'vegetables', priceAmount: 55, basisQuantity: 1, basisUnit: 'kg', dataSource: STAPLES_ESTIMATE_SOURCE, confidence: 'medium' },
  { name: 'Okra', category: 'vegetables', priceAmount: 65, basisQuantity: 1, basisUnit: 'kg', dataSource: STAPLES_ESTIMATE_SOURCE, confidence: 'medium' },
  { name: 'Green Onion', category: 'vegetables', priceAmount: 80, basisQuantity: 1, basisUnit: 'kg', dataSource: STAPLES_ESTIMATE_SOURCE, confidence: 'medium' },
  { name: 'Fresh Cilantro', category: 'vegetables', priceAmount: 120, basisQuantity: 1, basisUnit: 'kg', dataSource: STAPLES_ESTIMATE_SOURCE, confidence: 'low' },
  { name: 'Mint Leaf', category: 'vegetables', priceAmount: 140, basisQuantity: 1, basisUnit: 'kg', dataSource: STAPLES_ESTIMATE_SOURCE, confidence: 'low' },
  { name: 'Curry Leaf', category: 'vegetables', priceAmount: 160, basisQuantity: 1, basisUnit: 'kg', dataSource: STAPLES_ESTIMATE_SOURCE, confidence: 'low' },

  // Fruits
  { name: 'Lemon', category: 'fruits', priceAmount: 6, basisQuantity: 1, basisUnit: 'piece', dataSource: STAPLES_ESTIMATE_SOURCE, confidence: 'medium' },
  { name: 'Lemon', category: 'fruits', priceAmount: 120, basisQuantity: 1, basisUnit: 'kg', dataSource: STAPLES_ESTIMATE_SOURCE, confidence: 'medium' },
  { name: 'Lemon Juice', category: 'fruits', priceAmount: 180, basisQuantity: 1, basisUnit: 'l', dataSource: STAPLES_ESTIMATE_SOURCE, confidence: 'medium' },
  { name: 'Banana', category: 'fruits', priceAmount: 50, basisQuantity: 1, basisUnit: 'kg', dataSource: STAPLES_ESTIMATE_SOURCE, confidence: 'medium' },
  { name: 'Banana', category: 'fruits', priceAmount: 5, basisQuantity: 1, basisUnit: 'piece', dataSource: STAPLES_ESTIMATE_SOURCE, confidence: 'medium' },
  { name: 'Apple', category: 'fruits', priceAmount: 160, basisQuantity: 1, basisUnit: 'kg', dataSource: STAPLES_ESTIMATE_SOURCE, confidence: 'medium' },
  { name: 'Mango', category: 'fruits', priceAmount: 120, basisQuantity: 1, basisUnit: 'kg', dataSource: STAPLES_ESTIMATE_SOURCE, confidence: 'medium' },
  { name: 'Coconut', category: 'fruits', priceAmount: 45, basisQuantity: 1, basisUnit: 'piece', dataSource: STAPLES_ESTIMATE_SOURCE, confidence: 'medium' },

  // Meat & poultry + Fish & seafood + Eggs/Proteins
  { name: 'Chicken', category: 'meat', priceAmount: 260, basisQuantity: 1, basisUnit: 'kg', dataSource: STAPLES_ESTIMATE_SOURCE, confidence: 'medium' },
  { name: 'Mutton', category: 'meat', priceAmount: 760, basisQuantity: 1, basisUnit: 'kg', dataSource: STAPLES_ESTIMATE_SOURCE, confidence: 'medium' },
  { name: 'Fish', category: 'seafood', priceAmount: 360, basisQuantity: 1, basisUnit: 'kg', dataSource: STAPLES_ESTIMATE_SOURCE, confidence: 'medium' },
  { name: 'Prawn', category: 'seafood', priceAmount: 520, basisQuantity: 1, basisUnit: 'kg', dataSource: STAPLES_ESTIMATE_SOURCE, confidence: 'medium' },
  { name: 'Egg', category: 'meat', priceAmount: 7, basisQuantity: 1, basisUnit: 'piece', dataSource: DOCA_SOURCE, confidence: 'high' },
  { name: 'Egg', category: 'meat', priceAmount: 140, basisQuantity: 1, basisUnit: 'kg', dataSource: DOCA_SOURCE, confidence: 'medium' },
  { name: 'Tofu', category: 'other', priceAmount: 200, basisQuantity: 1, basisUnit: 'kg', dataSource: STAPLES_ESTIMATE_SOURCE, confidence: 'medium' },
  { name: 'Soya Chunk', category: 'other', priceAmount: 160, basisQuantity: 1, basisUnit: 'kg', dataSource: STAPLES_ESTIMATE_SOURCE, confidence: 'medium' },

  // Dairy
  { name: 'Milk', category: 'dairy', priceAmount: 60, basisQuantity: 1, basisUnit: 'l', dataSource: DOCA_SOURCE, confidence: 'high' },
  { name: 'Paneer', category: 'dairy', priceAmount: 420, basisQuantity: 1, basisUnit: 'kg', dataSource: STAPLES_ESTIMATE_SOURCE, confidence: 'medium' },
  { name: 'Yogurt', category: 'dairy', priceAmount: 90, basisQuantity: 1, basisUnit: 'kg', dataSource: STAPLES_ESTIMATE_SOURCE, confidence: 'medium' },
  { name: 'Curd', category: 'dairy', priceAmount: 90, basisQuantity: 1, basisUnit: 'kg', dataSource: STAPLES_ESTIMATE_SOURCE, confidence: 'medium' },
  { name: 'Yogurt', category: 'dairy', priceAmount: 90, basisQuantity: 1, basisUnit: 'l', dataSource: STAPLES_ESTIMATE_SOURCE, confidence: 'low' },
  { name: 'Butter', category: 'dairy', priceAmount: 560, basisQuantity: 1, basisUnit: 'kg', dataSource: STAPLES_ESTIMATE_SOURCE, confidence: 'medium' },
  { name: 'Ghee', category: 'dairy', priceAmount: 650, basisQuantity: 1, basisUnit: 'l', dataSource: STAPLES_ESTIMATE_SOURCE, confidence: 'medium' },
  { name: 'Ghee', category: 'dairy', priceAmount: 680, basisQuantity: 1, basisUnit: 'kg', dataSource: STAPLES_ESTIMATE_SOURCE, confidence: 'medium' },
  { name: 'Heavy Cream', category: 'dairy', priceAmount: 220, basisQuantity: 1, basisUnit: 'l', dataSource: STAPLES_ESTIMATE_SOURCE, confidence: 'medium' },
  { name: 'Cream', category: 'dairy', priceAmount: 220, basisQuantity: 1, basisUnit: 'l', dataSource: STAPLES_ESTIMATE_SOURCE, confidence: 'medium' },
  { name: 'Cheese', category: 'dairy', priceAmount: 560, basisQuantity: 1, basisUnit: 'kg', dataSource: STAPLES_ESTIMATE_SOURCE, confidence: 'medium' },

  // Oils & fats
  { name: 'Mustard Oil', category: 'oils', priceAmount: 200, basisQuantity: 1, basisUnit: 'l', dataSource: DOCA_SOURCE, confidence: 'high' },
  { name: 'Cooking Oil', category: 'oils', priceAmount: 155, basisQuantity: 1, basisUnit: 'l', dataSource: DOCA_SOURCE, confidence: 'medium' },
  { name: 'Vegetable Oil', category: 'oils', priceAmount: 150, basisQuantity: 1, basisUnit: 'l', dataSource: DOCA_SOURCE, confidence: 'medium' },
  { name: 'Olive Oil', category: 'oils', priceAmount: 950, basisQuantity: 1, basisUnit: 'l', dataSource: STAPLES_ESTIMATE_SOURCE, confidence: 'medium' },
  { name: 'Coconut Oil', category: 'oils', priceAmount: 280, basisQuantity: 1, basisUnit: 'l', dataSource: STAPLES_ESTIMATE_SOURCE, confidence: 'medium' },

  // Bakery
  { name: 'Bread', category: 'bakery', priceAmount: 45, basisQuantity: 1, basisUnit: 'pack', dataSource: STAPLES_ESTIMATE_SOURCE, confidence: 'medium' },
  { name: 'Bread', category: 'bakery', priceAmount: 110, basisQuantity: 1, basisUnit: 'kg', dataSource: STAPLES_ESTIMATE_SOURCE, confidence: 'medium' },
  { name: 'Baking Powder', category: 'bakery', priceAmount: 320, basisQuantity: 1, basisUnit: 'kg', dataSource: STAPLES_ESTIMATE_SOURCE, confidence: 'medium' },
  { name: 'Yeast', category: 'bakery', priceAmount: 650, basisQuantity: 1, basisUnit: 'kg', dataSource: STAPLES_ESTIMATE_SOURCE, confidence: 'medium' },

  // Spices & seasonings
  { name: 'Salt', category: 'spices', priceAmount: 26, basisQuantity: 1, basisUnit: 'kg', dataSource: DOCA_SOURCE, confidence: 'high' },
  { name: 'Sugar', category: 'other', priceAmount: 58, basisQuantity: 1, basisUnit: 'kg', dataSource: DOCA_SOURCE, confidence: 'high' },
  { name: 'Brown Sugar', category: 'other', priceAmount: 95, basisQuantity: 1, basisUnit: 'kg', dataSource: STAPLES_ESTIMATE_SOURCE, confidence: 'medium' },
  { name: 'Jaggery', category: 'other', priceAmount: 80, basisQuantity: 1, basisUnit: 'kg', dataSource: STAPLES_ESTIMATE_SOURCE, confidence: 'medium' },
  { name: 'Turmeric', category: 'spices', priceAmount: 280, basisQuantity: 1, basisUnit: 'kg', dataSource: STAPLES_ESTIMATE_SOURCE, confidence: 'medium' },
  { name: 'Cumin', category: 'spices', priceAmount: 520, basisQuantity: 1, basisUnit: 'kg', dataSource: STAPLES_ESTIMATE_SOURCE, confidence: 'medium' },
  { name: 'Chili Powder', category: 'spices', priceAmount: 360, basisQuantity: 1, basisUnit: 'kg', dataSource: STAPLES_ESTIMATE_SOURCE, confidence: 'medium' },
  { name: 'Paprika', category: 'spices', priceAmount: 420, basisQuantity: 1, basisUnit: 'kg', dataSource: STAPLES_ESTIMATE_SOURCE, confidence: 'medium' },
  { name: 'Ground Coriander', category: 'spices', priceAmount: 300, basisQuantity: 1, basisUnit: 'kg', dataSource: STAPLES_ESTIMATE_SOURCE, confidence: 'medium' },
  { name: 'Coriander Seed', category: 'spices', priceAmount: 280, basisQuantity: 1, basisUnit: 'kg', dataSource: STAPLES_ESTIMATE_SOURCE, confidence: 'medium' },
  { name: 'Garam Masala', category: 'spices', priceAmount: 650, basisQuantity: 1, basisUnit: 'kg', dataSource: STAPLES_ESTIMATE_SOURCE, confidence: 'medium' },
  { name: 'Black Pepper', category: 'spices', priceAmount: 820, basisQuantity: 1, basisUnit: 'kg', dataSource: STAPLES_ESTIMATE_SOURCE, confidence: 'medium' },
  { name: 'Cardamom', category: 'spices', priceAmount: 2200, basisQuantity: 1, basisUnit: 'kg', dataSource: STAPLES_ESTIMATE_SOURCE, confidence: 'medium' },
  { name: 'Cinnamon', category: 'spices', priceAmount: 780, basisQuantity: 1, basisUnit: 'kg', dataSource: STAPLES_ESTIMATE_SOURCE, confidence: 'medium' },
  { name: 'Clove', category: 'spices', priceAmount: 1100, basisQuantity: 1, basisUnit: 'kg', dataSource: STAPLES_ESTIMATE_SOURCE, confidence: 'medium' },
  { name: 'Bay Leaf', category: 'spices', priceAmount: 450, basisQuantity: 1, basisUnit: 'kg', dataSource: STAPLES_ESTIMATE_SOURCE, confidence: 'medium' },
  { name: 'Mustard Seed', category: 'spices', priceAmount: 240, basisQuantity: 1, basisUnit: 'kg', dataSource: STAPLES_ESTIMATE_SOURCE, confidence: 'medium' },
  { name: 'Fenugreek', category: 'spices', priceAmount: 260, basisQuantity: 1, basisUnit: 'kg', dataSource: STAPLES_ESTIMATE_SOURCE, confidence: 'medium' },
  { name: 'Kasuri Methi', category: 'spices', priceAmount: 600, basisQuantity: 1, basisUnit: 'kg', dataSource: STAPLES_ESTIMATE_SOURCE, confidence: 'medium' },
  { name: 'Oregano', category: 'spices', priceAmount: 950, basisQuantity: 1, basisUnit: 'kg', dataSource: STAPLES_ESTIMATE_SOURCE, confidence: 'medium' },
  { name: 'Thyme', category: 'spices', priceAmount: 950, basisQuantity: 1, basisUnit: 'kg', dataSource: STAPLES_ESTIMATE_SOURCE, confidence: 'medium' },

  // Sauces & condiments
  { name: 'Ginger Garlic Paste', category: 'condiments', priceAmount: 220, basisQuantity: 1, basisUnit: 'kg', dataSource: STAPLES_ESTIMATE_SOURCE, confidence: 'medium' },
  { name: 'Tomato Puree', category: 'condiments', priceAmount: 140, basisQuantity: 1, basisUnit: 'kg', dataSource: STAPLES_ESTIMATE_SOURCE, confidence: 'medium' },
  { name: 'Tomato Paste', category: 'condiments', priceAmount: 220, basisQuantity: 1, basisUnit: 'kg', dataSource: STAPLES_ESTIMATE_SOURCE, confidence: 'medium' },
  { name: 'Tomato Ketchup', category: 'condiments', priceAmount: 160, basisQuantity: 1, basisUnit: 'kg', dataSource: STAPLES_ESTIMATE_SOURCE, confidence: 'medium' },
  { name: 'Soy Sauce', category: 'condiments', priceAmount: 240, basisQuantity: 1, basisUnit: 'l', dataSource: STAPLES_ESTIMATE_SOURCE, confidence: 'medium' },
  { name: 'Vinegar', category: 'condiments', priceAmount: 110, basisQuantity: 1, basisUnit: 'l', dataSource: STAPLES_ESTIMATE_SOURCE, confidence: 'medium' },
  { name: 'Mayonnaise', category: 'condiments', priceAmount: 280, basisQuantity: 1, basisUnit: 'kg', dataSource: STAPLES_ESTIMATE_SOURCE, confidence: 'medium' },
  { name: 'Honey', category: 'condiments', priceAmount: 420, basisQuantity: 1, basisUnit: 'kg', dataSource: STAPLES_ESTIMATE_SOURCE, confidence: 'medium' },
  { name: 'Coconut Milk', category: 'condiments', priceAmount: 240, basisQuantity: 1, basisUnit: 'l', dataSource: STAPLES_ESTIMATE_SOURCE, confidence: 'medium' },

  // Nuts & dry fruits
  { name: 'Cashew', category: 'nuts', priceAmount: 920, basisQuantity: 1, basisUnit: 'kg', dataSource: STAPLES_ESTIMATE_SOURCE, confidence: 'medium' },
  { name: 'Almond', category: 'nuts', priceAmount: 880, basisQuantity: 1, basisUnit: 'kg', dataSource: STAPLES_ESTIMATE_SOURCE, confidence: 'medium' },
  { name: 'Peanut', category: 'nuts', priceAmount: 180, basisQuantity: 1, basisUnit: 'kg', dataSource: STAPLES_ESTIMATE_SOURCE, confidence: 'medium' },
  { name: 'Raisin', category: 'nuts', priceAmount: 460, basisQuantity: 1, basisUnit: 'kg', dataSource: STAPLES_ESTIMATE_SOURCE, confidence: 'medium' },
  { name: 'Walnut', category: 'nuts', priceAmount: 1150, basisQuantity: 1, basisUnit: 'kg', dataSource: STAPLES_ESTIMATE_SOURCE, confidence: 'medium' },

  // Other common cooking ingredients
  { name: 'Water', category: 'other', priceAmount: 0.5, basisQuantity: 1, basisUnit: 'l', dataSource: STAPLES_ESTIMATE_SOURCE, confidence: 'low' },
  { name: 'Broth', category: 'other', priceAmount: 180, basisQuantity: 1, basisUnit: 'l', dataSource: STAPLES_ESTIMATE_SOURCE, confidence: 'low' },
];

// Regional city multipliers applied transparently for metro cost-of-living variations
export const CITY_REGIONAL_OVERRIDES = [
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

const CATEGORY_FALLBACK_BASELINES = [
  {
    category: 'seafood',
    label: 'Fish & Seafood',
    keywords: ['fish', 'salmon', 'tuna', 'shrimp', 'prawn', 'crab', 'pomfret', 'rohu', 'hilsa', 'seafood', 'cod'],
    pricePerKg: 420,
    pricePerL: 420,
    pricePerPiece: 120,
  },
  {
    category: 'meat',
    label: 'Meat & Poultry',
    keywords: ['chicken', 'mutton', 'lamb', 'beef', 'pork', 'turkey', 'duck', 'keema', 'mince', 'meat', 'sausage', 'bacon', 'egg'],
    pricePerKg: 280,
    pricePerL: 280,
    pricePerPiece: 45,
  },
  {
    category: 'condiments',
    label: 'Sauces & Condiments',
    keywords: ['sauce', 'paste', 'puree', 'ketchup', 'vinegar', 'mayo', 'mayonnaise', 'chutney', 'pickle', 'honey', 'syrup', 'jam', 'tamarind', 'stock', 'broth', 'dressing'],
    pricePerKg: 210,
    pricePerL: 210,
    pricePerPiece: 25,
  },
  {
    category: 'nuts',
    label: 'Nuts & Dry Fruits',
    keywords: ['cashew', 'almond', 'pistachio', 'walnut', 'raisin', 'peanut', 'pecan', 'hazelnut', 'date', 'fig', 'nut', 'seed'],
    pricePerKg: 750,
    pricePerL: 700,
    pricePerPiece: 10,
  },
  {
    category: 'spices',
    label: 'Spices & Seasonings',
    keywords: ['masala', 'spice', 'powder', 'seasoning', 'turmeric', 'cumin', 'chili', 'chilli', 'pepper', 'cardamom', 'cinnamon', 'clove', 'bay', 'coriander', 'oregano', 'thyme', 'rosemary', 'basil', 'paprika', 'nutmeg', 'saffron', 'asafoetida', 'hing', 'fenugreek', 'methi', 'mustard', 'curry'],
    pricePerKg: 480,
    pricePerL: 480,
    pricePerPiece: 15,
  },
  {
    category: 'oils',
    label: 'Oils & Fats',
    keywords: ['oil', 'ghee', 'fat', 'lard', 'shortening', 'margarine'],
    pricePerKg: 180,
    pricePerL: 170,
    pricePerPiece: 15,
  },
  {
    category: 'dairy',
    label: 'Dairy',
    keywords: ['milk', 'cheese', 'cream', 'butter', 'paneer', 'yogurt', 'curd', 'yoghurt', 'whey', 'khoya', 'mawa', 'mozzarella', 'cheddar', 'parmesan'],
    pricePerKg: 320,
    pricePerL: 120,
    pricePerPiece: 35,
  },
  {
    category: 'pulses',
    label: 'Pulses & Legumes',
    keywords: ['dal', 'lentil', 'chickpea', 'bean', 'rajma', 'chana', 'moong', 'toor', 'tur', 'urad', 'masoor', 'soy', 'soya', 'tofu'],
    pricePerKg: 120,
    pricePerL: 120,
    pricePerPiece: 25,
  },
  {
    category: 'bakery',
    label: 'Flour & Bakery',
    keywords: ['bread', 'bun', 'loaf', 'tortilla', 'roti', 'naan', 'pav', 'pita', 'flour', 'maida', 'starch', 'yeast', 'baking', 'croissant', 'cake'],
    pricePerKg: 75,
    pricePerL: 90,
    pricePerPiece: 12,
  },
  {
    category: 'grains',
    label: 'Rice & Grains',
    keywords: ['rice', 'biryani', 'pulao', 'wheat', 'oat', 'quinoa', 'millet', 'pasta', 'noodle', 'vermicelli', 'semolina', 'rava', 'poha', 'couscous', 'barley'],
    pricePerKg: 85,
    pricePerL: 85,
    pricePerPiece: 20,
  },
  {
    category: 'fruits',
    label: 'Fruits',
    keywords: ['apple', 'banana', 'mango', 'orange', 'lemon', 'lime', 'berry', 'grape', 'pineapple', 'papaya', 'guava', 'pomegranate', 'coconut', 'avocado', 'fruit'],
    pricePerKg: 110,
    pricePerL: 140,
    pricePerPiece: 12,
  },
  {
    category: 'vegetables',
    label: 'Vegetables & Herbs',
    keywords: ['onion', 'tomato', 'potato', 'garlic', 'ginger', 'chili', 'pepper', 'spinach', 'carrot', 'pea', 'cabbage', 'cauliflower', 'broccoli', 'mushroom', 'eggplant', 'brinjal', 'okra', 'bhindi', 'cucumber', 'zucchini', 'celery', 'cilantro', 'coriander', 'mint', 'parsley', 'scallion', 'leek', 'radish', 'beet', 'pumpkin', 'gourd', 'lettuce'],
    pricePerKg: 70,
    pricePerL: 70,
    pricePerPiece: 15,
  },
];

const DEFAULT_FALLBACK_CATEGORY = {
  category: 'other',
  label: 'General Pantry',
  pricePerKg: 140,
  pricePerL: 140,
  pricePerPiece: 20,
};

const getCityFactor = (location = {}) => {
  const city = String(location?.city || '').trim().toLowerCase();
  if (!city) return 1;
  const matched = CITY_REGIONAL_OVERRIDES.find(
    (entry) => entry.city.toLowerCase() === city
  );
  return matched ? matched.factor : 1;
};

export const inferFallbackCategory = (rawName = '') => {
  const normalized = normalizeIngredientName(rawName || '');
  for (const spec of CATEGORY_FALLBACK_BASELINES) {
    if (spec.keywords.some((kw) => normalized.includes(kw))) {
      return spec;
    }
  }
  return DEFAULT_FALLBACK_CATEGORY;
};

/**
 * Level 3 deterministic fallback estimate when neither live pricing nor
 * the regional catalog returned a usable quote for the ingredient.
 * Uses conservative category-level Indian retail assumptions and marks
 * reliability='low' and priceType='fallback_estimate'.
 */
export const buildFallbackEstimateForIngredient = ({
  name = '',
  normalizedName = '',
  unit = '',
  location = {},
  currency = 'INR',
} = {}) => {
  const cleanName = String(name || normalizedName || 'Ingredient').trim() || 'Ingredient';
  const norm = normalizedName || normalizeIngredientName(cleanName);
  const spec = inferFallbackCategory(norm || cleanName);
  const unitInfo = normalizeUnit(unit || '');
  const factor = getCityFactor(location);

  let basisUnit = 'kg';
  let unitGroup = 'mass';
  let priceAmount = spec.pricePerKg;

  const canConvertToKg = Boolean(
    convertIngredientQuantityForPricing({
      name: cleanName,
      normalizedName: norm,
      quantity: 1,
      fromUnit: unitInfo.canonical || unit || '',
      toUnit: 'kg',
    })
  );

  if (unitInfo.group === 'volume') {
    if (
      !canConvertToKg ||
      ['oils', 'dairy', 'condiments'].includes(spec.category) ||
      ['ml', 'l'].includes(unitInfo.canonical)
    ) {
      basisUnit = 'l';
      unitGroup = 'volume';
      priceAmount = spec.pricePerL;
    }
  } else if (unitInfo.group !== 'mass' && !canConvertToKg) {
    basisUnit = unitInfo.canonical || 'piece';
    unitGroup = unitInfo.group || 'count';
    priceAmount = spec.pricePerPiece;
  }

  return {
    name: cleanName,
    normalizedName: norm,
    category: spec.category,
    priceAmount: Math.round(priceAmount * factor * 100) / 100,
    basisQuantity: 1,
    basisUnit,
    unitGroup,
    currency: String(currency || 'INR').trim().toUpperCase() || 'INR',
    priceType: 'fallback_estimate',
    source: `Automatic Fallback Estimate (${spec.label} baseline)`,
    reliability: 'low',
    confidence: 'low',
    isEstimate: true,
    isManualOverride: false,
    isFallbackEstimate: true,
    lastUpdated: REGIONAL_DATASET_UPDATED_AT,
  };
};

export const findInMemoryRegionalCandidates = (lookupNames = [], location = {}) => {
  const namesSet = new Set((lookupNames || []).map((n) => String(n).trim().toLowerCase()).filter(Boolean));
  const factor = getCityFactor(location);
  const matched = [];

  for (const row of BASELINE_ROWS) {
    const rowNorm = normalizeIngredientName(row.name);
    if (!namesSet.has(rowNorm)) continue;
    const unitInfo = normalizeUnit(row.basisUnit);
    matched.push({
      name: row.name,
      normalizedName: rowNorm,
      category: row.category,
      priceAmount: Math.round(row.priceAmount * factor * 100) / 100,
      basisQuantity: row.basisQuantity,
      basisUnit: unitInfo.canonical || row.basisUnit,
      normalizedUnit: unitInfo.canonical,
      unitGroup: unitInfo.group,
      currency: 'INR',
      country: 'India',
      state: location?.state || '',
      city: location?.city || 'All-India',
      dataSource: location?.city ? `${row.dataSource} (${location.city} Index)` : row.dataSource,
      confidence: row.confidence,
      isEstimate: true,
      lastUpdated: REGIONAL_DATASET_UPDATED_AT,
    });
  }

  return matched;
};

export const seedRegionalPricesIfNeeded = async () => {
  if (
    mongoose.connection?.readyState !== 1 ||
    typeof RegionalPrice.countDocuments !== 'function'
  ) {
    return;
  }
  const expectedCount = BASELINE_ROWS.length * (1 + CITY_REGIONAL_OVERRIDES.length);
  const existingCount = await RegionalPrice.countDocuments({});
  if (existingCount >= expectedCount) {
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
