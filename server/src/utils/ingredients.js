import { roundQuantity } from './scaling.js';

export const PANTRY_CATEGORIES = [
  'produce',
  'dairy',
  'grains',
  'spices',
  'protein',
  'pantry',
  'beverages',
  'frozen',
  'other',
];

const EXACT_PHRASE_ALIASES = {
  'plain curd': 'yogurt',
  'coriander leaf': 'cilantro',
  'coriander leaves': 'cilantro',
  'fresh coriander': 'cilantro',
  'fresh cilantro': 'cilantro',
  'spring onion': 'green onion',
  'spring onions': 'green onion',
  'garbanzo bean': 'chickpea',
  'garbanzo beans': 'chickpea',
};

const WORD_SPELLING_ALIASES = {
  yoghurt: 'yogurt',
  chilli: 'chili',
  chilly: 'chili',
  chillies: 'chili',
  chiles: 'chili',
  chilies: 'chili',
  capsicum: 'bell pepper',
  scallion: 'green onion',
  scallions: 'green onion',
  biriyani: 'biryani',
};

const NON_SINGULAR_SUFFIXES = ['ss', 'us', 'is', 'os'];

const singularizeWord = (word) => {
  if (word.length <= 3) return word;
  if (word.endsWith('ies') && word.length > 4) {
    return `${word.slice(0, -3)}y`;
  }
  if (word.endsWith('oes') && word.length > 4) {
    return word.slice(0, -2);
  }
  if (word.endsWith('ves') && word.length > 4) {
    if (word === 'leaves') return 'leaf';
    if (word === 'cloves') return 'clove';
  }
  if (
    word.endsWith('s') &&
    !NON_SINGULAR_SUFFIXES.some((suffix) => word.endsWith(suffix))
  ) {
    return word.slice(0, -1);
  }
  return word;
};

export const normalizeIngredientName = (name = '') => {
  if (typeof name !== 'string') return '';

  const cleaned = name
    .toLowerCase()
    .replace(/[_-]+/g, ' ')
    .replace(/[^\w\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned) return '';

  if (EXACT_PHRASE_ALIASES[cleaned]) {
    return EXACT_PHRASE_ALIASES[cleaned];
  }

  const words = cleaned.split(' ');
  const lastIdx = words.length - 1;
  words[lastIdx] = singularizeWord(words[lastIdx]);
  const normalizedWords = words.map((word) => WORD_SPELLING_ALIASES[word] || word);
  const singularized = normalizedWords.join(' ');

  return EXACT_PHRASE_ALIASES[singularized] || WORD_SPELLING_ALIASES[singularized] || singularized;
};

const UNIT_DEFINITIONS = {
  // Mass (base: g)
  g: { canonical: 'g', group: 'mass', toBase: 1 },
  gm: { canonical: 'g', group: 'mass', toBase: 1 },
  gms: { canonical: 'g', group: 'mass', toBase: 1 },
  gram: { canonical: 'g', group: 'mass', toBase: 1 },
  grams: { canonical: 'g', group: 'mass', toBase: 1 },
  kg: { canonical: 'kg', group: 'mass', toBase: 1000 },
  kilo: { canonical: 'kg', group: 'mass', toBase: 1000 },
  kilos: { canonical: 'kg', group: 'mass', toBase: 1000 },
  kilogram: { canonical: 'kg', group: 'mass', toBase: 1000 },
  kilograms: { canonical: 'kg', group: 'mass', toBase: 1000 },
  mg: { canonical: 'mg', group: 'mass', toBase: 0.001 },
  milligram: { canonical: 'mg', group: 'mass', toBase: 0.001 },
  milligrams: { canonical: 'mg', group: 'mass', toBase: 0.001 },
  oz: { canonical: 'oz', group: 'mass', toBase: 28.3495 },
  ounce: { canonical: 'oz', group: 'mass', toBase: 28.3495 },
  ounces: { canonical: 'oz', group: 'mass', toBase: 28.3495 },
  lb: { canonical: 'lb', group: 'mass', toBase: 453.592 },
  lbs: { canonical: 'lb', group: 'mass', toBase: 453.592 },
  pound: { canonical: 'lb', group: 'mass', toBase: 453.592 },
  pounds: { canonical: 'lb', group: 'mass', toBase: 453.592 },

  // Volume (base: ml)
  ml: { canonical: 'ml', group: 'volume', toBase: 1 },
  milliliter: { canonical: 'ml', group: 'volume', toBase: 1 },
  milliliters: { canonical: 'ml', group: 'volume', toBase: 1 },
  millilitre: { canonical: 'ml', group: 'volume', toBase: 1 },
  millilitres: { canonical: 'ml', group: 'volume', toBase: 1 },
  l: { canonical: 'l', group: 'volume', toBase: 1000 },
  liter: { canonical: 'l', group: 'volume', toBase: 1000 },
  liters: { canonical: 'l', group: 'volume', toBase: 1000 },
  litre: { canonical: 'l', group: 'volume', toBase: 1000 },
  litres: { canonical: 'l', group: 'volume', toBase: 1000 },
  tsp: { canonical: 'tsp', group: 'volume', toBase: 5 },
  teaspoon: { canonical: 'tsp', group: 'volume', toBase: 5 },
  teaspoons: { canonical: 'tsp', group: 'volume', toBase: 5 },
  tbsp: { canonical: 'tbsp', group: 'volume', toBase: 15 },
  tablespoon: { canonical: 'tbsp', group: 'volume', toBase: 15 },
  tablespoons: { canonical: 'tbsp', group: 'volume', toBase: 15 },
  cup: { canonical: 'cup', group: 'volume', toBase: 240 },
  cups: { canonical: 'cup', group: 'volume', toBase: 240 },

  // Count (base: piece)
  pc: { canonical: 'piece', group: 'count', toBase: 1 },
  pcs: { canonical: 'piece', group: 'count', toBase: 1 },
  piece: { canonical: 'piece', group: 'count', toBase: 1 },
  pieces: { canonical: 'piece', group: 'count', toBase: 1 },
  unit: { canonical: 'piece', group: 'count', toBase: 1 },
  units: { canonical: 'piece', group: 'count', toBase: 1 },
  whole: { canonical: 'piece', group: 'count', toBase: 1 },
  item: { canonical: 'piece', group: 'count', toBase: 1 },
  items: { canonical: 'piece', group: 'count', toBase: 1 },
  dozen: { canonical: 'dozen', group: 'count', toBase: 12 },
  dozens: { canonical: 'dozen', group: 'count', toBase: 12 },
};

const CUSTOM_UNIT_SINGULARS = {
  cloves: 'clove',
  bunches: 'bunch',
  sprigs: 'sprig',
  slices: 'slice',
  cans: 'can',
  packs: 'pack',
  packets: 'packet',
  bottles: 'bottle',
  jars: 'jar',
  heads: 'head',
  stalks: 'stalk',
  pinches: 'pinch',
  dashes: 'dash',
  handfuls: 'handful',
  sticks: 'stick',
  leaves: 'leaf',
};

export const normalizeUnit = (unit = '') => {
  if (typeof unit !== 'string') {
    return { canonical: '', group: 'unitless', toBase: 1 };
  }

  const cleaned = unit
    .toLowerCase()
    .replace(/\./g, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned) {
    return { canonical: '', group: 'unitless', toBase: 1 };
  }

  if (UNIT_DEFINITIONS[cleaned]) {
    return UNIT_DEFINITIONS[cleaned];
  }

  const customCanonical = CUSTOM_UNIT_SINGULARS[cleaned] || cleaned;
  return {
    canonical: customCanonical,
    group: `custom:${customCanonical}`,
    toBase: 1,
  };
};

export const areUnitsCompatible = (unitA, unitB) => {
  return normalizeUnit(unitA).group === normalizeUnit(unitB).group;
};

export const convertQuantity = (quantity, fromUnit, toUnit) => {
  const from = normalizeUnit(fromUnit);
  const to = normalizeUnit(toUnit);

  if (from.group !== to.group) {
    return null;
  }

  const baseValue = Number(quantity) * from.toBase;
  return roundQuantity(baseValue / to.toBase);
};

const chooseDisplayUnitForGroup = (group, baseTotal, observedUnits) => {
  const uniqueUnits = [...new Set(observedUnits)];
  if (uniqueUnits.length === 1) {
    return normalizeUnit(uniqueUnits[0]);
  }

  if (group === 'mass') {
    return baseTotal >= 1000
      ? UNIT_DEFINITIONS.kg
      : UNIT_DEFINITIONS.g;
  }
  if (group === 'volume') {
    return baseTotal >= 1000
      ? UNIT_DEFINITIONS.l
      : UNIT_DEFINITIONS.ml;
  }
  if (group === 'count') {
    return UNIT_DEFINITIONS.piece;
  }

  return normalizeUnit(uniqueUnits[0] || '');
};

export const computeQuantityInUnit = (baseValue, unitInfo) => {
  if (!Number.isFinite(baseValue) || baseValue <= 0) {
    return 0;
  }
  const raw = baseValue / (unitInfo?.toBase || 1);
  const rounded = roundQuantity(raw);
  if (rounded > 0) {
    return rounded;
  }
  return Number(raw.toPrecision(2));
};

export const groupPantryByName = (pantryItems = []) => {
  const pantryByName = new Map();
  for (const item of pantryItems) {
    const key = item.normalizedName || normalizeIngredientName(item.name);
    if (!key) continue;
    const unitInfo = normalizeUnit(item.unit);
    if (!pantryByName.has(key)) {
      pantryByName.set(key, []);
    }
    pantryByName.get(key).push({
      name: item.name,
      quantity: Number(item.quantity) || 0,
      unit: unitInfo.canonical || item.unit || '',
      unitInfo,
    });
  }
  return pantryByName;
};

export const computeGroceryBucketFromSources = ({
  name,
  normalizedName,
  unitGroup,
  sourceMealPlans = [],
  pantryByName = new Map(),
}) => {
  let baseTotal = 0;
  const observedUnits = [];

  for (const src of sourceMealPlans) {
    const unitInfo = normalizeUnit(src.unit || '');
    baseTotal += (Number(src.quantity) || 0) * unitInfo.toBase;
    observedUnits.push(unitInfo.canonical);
  }

  const displayUnit = chooseDisplayUnitForGroup(
    unitGroup,
    baseTotal,
    observedUnits
  );
  const requiredQuantity = computeQuantityInUnit(baseTotal, displayUnit);

  const matchingPantry = pantryByName.get(normalizedName) || [];
  const compatiblePantry = matchingPantry.filter(
    (p) => p.unitInfo.group === unitGroup
  );
  const incompatiblePantry = matchingPantry.filter(
    (p) => p.unitInfo.group !== unitGroup
  );

  let availableBase = 0;
  for (const p of compatiblePantry) {
    availableBase += p.quantity * p.unitInfo.toBase;
  }

  const availableQuantity = computeQuantityInUnit(availableBase, displayUnit);
  const missingBase = Math.max(0, baseTotal - availableBase);
  const missingQuantity = computeQuantityInUnit(missingBase, displayUnit);

  let needsManualReview = false;
  let reviewReason = '';

  if (compatiblePantry.length === 0 && incompatiblePantry.length > 0) {
    const pantryDesc = incompatiblePantry
      .map((p) => `${p.quantity} ${p.unit || 'unitless'}`.trim())
      .join(', ');
    needsManualReview = true;
    reviewReason = `Pantry has "${incompatiblePantry[0].name}" in incompatible unit (${pantryDesc}); could not auto-convert to ${displayUnit.canonical || 'unitless'}.`;
  }

  return {
    covered: missingBase <= 0 || missingQuantity <= 0,
    missingBase,
    item: {
      name,
      normalizedName,
      requiredQuantity,
      availableQuantity,
      missingQuantity,
      unit: displayUnit.canonical,
      normalizedUnit: displayUnit.canonical,
      unitGroup,
      needsManualReview,
      reviewReason,
      sourceMealPlans,
    },
  };
};

export const buildMissingGroceryItems = ({ mealPlans = [], pantryItems = [] }) => {
  const pantryByName = groupPantryByName(pantryItems);

  // Aggregate required meal plan ingredients by (normalizedName, unitGroup)
  const requiredBuckets = new Map();

  for (const plan of mealPlans) {
    const recipe = plan.recipe;
    if (!recipe || !Array.isArray(recipe.ingredients)) continue;

    const baseServings = Number(recipe.servings) || 1;
    const targetServings = Number(plan.servings) || baseServings;
    const scaleFactor = targetServings / baseServings;
    const dateStr =
      plan.date instanceof Date
        ? plan.date.toISOString().slice(0, 10)
        : String(plan.date).slice(0, 10);

    for (const ing of recipe.ingredients) {
      const normalizedName = normalizeIngredientName(ing.name);
      if (!normalizedName) continue;

      const scaledQty = roundQuantity((Number(ing.quantity) || 0) * scaleFactor);
      const unitInfo = normalizeUnit(ing.unit || '');
      const bucketKey = `${normalizedName}__${unitInfo.group}`;

      if (!requiredBuckets.has(bucketKey)) {
        requiredBuckets.set(bucketKey, {
          name: ing.name.trim(),
          normalizedName,
          unitGroup: unitInfo.group,
          sourceMealPlans: [],
        });
      }

      const bucket = requiredBuckets.get(bucketKey);
      bucket.sourceMealPlans.push({
        mealPlan: plan._id,
        recipeName: recipe.name,
        date: dateStr,
        mealType: plan.mealType,
        servings: targetServings,
        quantity: scaledQty,
        unit: unitInfo.canonical || ing.unit || '',
      });
    }
  }

  const missingItems = [];
  const coveredKeys = [];
  let coveredByPantryCount = 0;

  for (const [bucketKey, bucket] of requiredBuckets.entries()) {
    const result = computeGroceryBucketFromSources({
      name: bucket.name,
      normalizedName: bucket.normalizedName,
      unitGroup: bucket.unitGroup,
      sourceMealPlans: bucket.sourceMealPlans,
      pantryByName,
    });

    if (result.covered) {
      coveredByPantryCount += 1;
      coveredKeys.push(bucketKey);
      continue;
    }

    missingItems.push(result.item);
  }

  return {
    missingItems,
    requiredBuckets,
    coveredKeys,
    summary: {
      totalRequiredGroups: requiredBuckets.size,
      coveredByPantryCount,
      missingItemsCount: missingItems.length,
      manualReviewCount: missingItems.filter((item) => item.needsManualReview).length,
    },
  };
};
