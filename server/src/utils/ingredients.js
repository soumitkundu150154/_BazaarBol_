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
  fillets: 'fillet',
  breasts: 'breast',
  thighs: 'thigh',
  knobs: 'knob',
  bulbs: 'bulb',
  wedges: 'wedge',
  pods: 'pod',
  inches: 'inch',
  medium: 'medium',
  large: 'large',
  small: 'small',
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

const PRICING_DESCRIPTOR_WORDS = new Set([
  'boneless',
  'skinless',
  'finely',
  'freshly',
  'roughly',
  'thinly',
  'thickly',
  'chopped',
  'minced',
  'diced',
  'sliced',
  'crushed',
  'grated',
  'shredded',
  'peeled',
  'seeded',
  'deseeded',
  'halved',
  'quartered',
  'melted',
  'softened',
  'cubed',
  'warm',
  'cold',
  'hot',
  'raw',
  'cooked',
  'boiled',
  'roasted',
  'toasted',
  'ripe',
  'large',
  'medium',
  'small',
  'extra',
  'virgin',
  'unsalted',
  'salted',
  'low',
  'fat',
  'full',
  'skim',
  'organic',
  'beaten',
  'whisked',
  'washed',
  'soaked',
  'drained',
  'dried',
  'fresh',
]);

const PRICING_SYNONYM_MAP = {
  'chicken breast': 'chicken',
  'chicken thigh': 'chicken',
  'chicken leg': 'chicken',
  'chicken wing': 'chicken',
  'chicken drumstick': 'chicken',
  'chicken fillet': 'chicken',
  'chicken piece': 'chicken',
  'chicken cube': 'chicken',
  'minced chicken': 'chicken',
  'lamb': 'mutton',
  'goat meat': 'mutton',
  'shrimp': 'prawn',
  'tiger prawn': 'prawn',
  'fish fillet': 'fish',
  'rohu': 'fish',
  'pomfret': 'fish',
  'salmon': 'fish',
  'yellow onion': 'onion',
  'red onion': 'onion',
  'white onion': 'onion',
  'sweet onion': 'onion',
  'roma tomato': 'tomato',
  'plum tomato': 'tomato',
  'cherry tomato': 'tomato',
  'tomato puree': 'tomato',
  'tomato paste': 'tomato',
  'heavy whipping cream': 'heavy cream',
  'whipping cream': 'heavy cream',
  'fresh cream': 'heavy cream',
  'dairy cream': 'heavy cream',
  'cream': 'heavy cream',
  'greek yogurt': 'yogurt',
  'hung curd': 'yogurt',
  'dahi': 'yogurt',
  'curd': 'yogurt',
  'cheddar cheese': 'cheese',
  'mozzarella cheese': 'cheese',
  'parmesan cheese': 'cheese',
  'processed cheese': 'cheese',
  'chilli powder': 'chili powder',
  'red chili powder': 'chili powder',
  'red chilli powder': 'chili powder',
  'kashmiri chili powder': 'chili powder',
  'kashmiri red chili powder': 'chili powder',
  'chili flake': 'chili powder',
  'red chili flake': 'chili powder',
  'coriander powder': 'ground coriander',
  'dhaniya powder': 'ground coriander',
  'cumin seed': 'cumin',
  'cumin powder': 'cumin',
  'jeera': 'cumin',
  'turmeric powder': 'turmeric',
  'haldi': 'turmeric',
  'whole wheat flour': 'wheat flour',
  'wheat atta': 'wheat flour',
  'atta': 'wheat flour',
  'all purpose flour': 'all purpose flour',
  'plain flour': 'all purpose flour',
  'refined flour': 'all purpose flour',
  'maida': 'all purpose flour',
  'chickpea flour': 'gram flour',
  'besan': 'gram flour',
  'sunflower oil': 'cooking oil',
  'refined oil': 'cooking oil',
  'canola oil': 'cooking oil',
  'groundnut oil': 'cooking oil',
  'peanut oil': 'cooking oil',
  'soybean oil': 'cooking oil',
  'soyabean oil': 'cooking oil',
  'white rice': 'rice',
  'jasmine rice': 'rice',
  'long grain rice': 'rice',
  'brown rice': 'rice',
  'cottage cheese': 'paneer',
  'green chilli': 'green chili',
  'dark soy sauce': 'soy sauce',
  'light soy sauce': 'soy sauce',
  'garbanzo bean': 'chickpea',
  'dried oregano': 'oregano',
  'black peppercorn': 'black pepper',
  'pepper powder': 'black pepper',
  'black pepper powder': 'black pepper',
  'bay leaves': 'bay leaf',
  'green cardamom': 'cardamom',
  'cinnamon stick': 'cinnamon',
  'fenugreek leaf': 'kasuri methi',
  'dried fenugreek leaf': 'kasuri methi',
  'mustard seeds': 'mustard seed',
  'ginger garlic paste': 'ginger garlic paste',
  'ginger root': 'ginger',
  'garlic clove': 'garlic',
  'lemon juice': 'lemon',
  'lime juice': 'lemon',
  'lime': 'lemon',
  'caster sugar': 'sugar',
  'granulated sugar': 'sugar',
  'powdered sugar': 'sugar',
  'kosher salt': 'salt',
  'sea salt': 'salt',
  'table salt': 'salt',
};

export const resolvePricingLookupNames = (rawName = '') => {
  const candidates = [];
  const pushUnique = (val) => {
    const clean = String(val || '').trim().toLowerCase();
    if (clean && !candidates.includes(clean)) {
      candidates.push(clean);
    }
  };

  const baseNorm = normalizeIngredientName(rawName);
  pushUnique(baseNorm);
  if (PRICING_SYNONYM_MAP[baseNorm]) {
    pushUnique(PRICING_SYNONYM_MAP[baseNorm]);
  }

  // Keep 'ground coriander' intact and distinct from 'fresh cilantro' -> 'cilantro'
  const words = baseNorm.split(' ').filter(Boolean);
  if (words.length > 1 && baseNorm !== 'ground coriander') {
    const filtered = words.filter((w) => !PRICING_DESCRIPTOR_WORDS.has(w));
    if (filtered.length > 0) {
      const stripped = normalizeIngredientName(filtered.join(' '));
      pushUnique(stripped);
      if (PRICING_SYNONYM_MAP[stripped]) {
        pushUnique(PRICING_SYNONYM_MAP[stripped]);
      }
    }
  }

  return candidates;
};

// Ingredient-specific culinary densities in g/ml (NEVER uniform 1.0 across all ingredients)
export const INGREDIENT_DENSITY_G_PER_ML = {
  butter: 0.911,
  ghee: 0.91,
  'cooking oil': 0.92,
  'vegetable oil': 0.92,
  'olive oil': 0.915,
  'mustard oil': 0.915,
  'coconut oil': 0.924,
  'heavy cream': 0.994,
  cream: 0.994,
  milk: 1.03,
  yogurt: 1.03,
  curd: 1.03,
  'coconut milk': 1.01,
  cheese: 0.95,
  paneer: 1.05,
  honey: 1.42,
  sugar: 0.85,
  'brown sugar': 0.8,
  salt: 1.2,
  'soy sauce': 1.15,
  vinegar: 1.01,
  'tomato ketchup': 1.15,
  mayonnaise: 0.91,
  'ginger garlic paste': 1.05,
  lemon: 1.03,
  water: 1.0,
  turmeric: 0.52,
  cumin: 0.48,
  'chili powder': 0.5,
  'ground coriander': 0.46,
  'garam masala': 0.52,
  'black pepper': 0.5,
  paprika: 0.48,
  cinnamon: 0.5,
  cardamom: 0.45,
  'mustard seed': 0.65,
  fenugreek: 0.68,
  'kasuri methi': 0.25,
  oregano: 0.25,
  'wheat flour': 0.55,
  atta: 0.55,
  'all purpose flour': 0.53,
  'gram flour': 0.52,
  cornstarch: 0.54,
  oats: 0.38,
  rice: 0.85,
  'basmati rice': 0.82,
  'tur dal': 0.82,
  'toor dal': 0.82,
  'moong dal': 0.82,
  'urad dal': 0.82,
  'masoor dal': 0.82,
  'red lentil': 0.82,
  'gram dal': 0.8,
  chickpea: 0.8,
  'kidney bean': 0.78,
  garlic: 0.62,
  ginger: 0.6,
  onion: 0.65,
  spinach: 0.18,
  cilantro: 0.25,
  mint: 0.25,
  'green pea': 0.65,
  peanut: 0.62,
  cashew: 0.58,
  almond: 0.6,
  raisin: 0.65,
};

// Ingredient-specific piece / clove / sprig average gram weights
export const INGREDIENT_COUNT_WEIGHT_G = {
  onion: { piece: 110, medium: 110, small: 75, large: 160 },
  'green onion': { piece: 15, stalk: 15, sprig: 15, bunch: 100 },
  tomato: { piece: 95, medium: 95, small: 65, large: 140 },
  potato: { piece: 150, medium: 150, small: 100, large: 220 },
  garlic: { clove: 5, piece: 5, head: 45, bulb: 45 },
  ginger: { piece: 20, inch: 15, knob: 30, slice: 5 },
  lemon: { piece: 50, medium: 50, small: 35, large: 75, wedge: 10 },
  'green chili': { piece: 5, medium: 5, small: 3, large: 8 },
  'bell pepper': { piece: 150, medium: 150, small: 110, large: 200 },
  carrot: { piece: 80, medium: 80, small: 55, large: 120 },
  cucumber: { piece: 200, medium: 200 },
  cauliflower: { piece: 600, head: 600, medium: 600 },
  cabbage: { piece: 750, head: 750 },
  egg: { piece: 55, medium: 55, large: 62, small: 48 },
  chicken: { piece: 150, breast: 200, thigh: 140, leg: 140, wing: 70 },
  fish: { piece: 160, fillet: 180 },
  cilantro: { sprig: 3, bunch: 50, handful: 15, leaf: 0.5 },
  mint: { sprig: 3, bunch: 40, leaf: 0.5, handful: 12 },
  'curry leaf': { sprig: 2, leaf: 0.2, handful: 5 },
  'bay leaf': { leaf: 0.5, piece: 0.5 },
  cardamom: { piece: 0.4, pod: 0.4 },
  clove: { piece: 0.3, clove: 0.3 },
  cinnamon: { stick: 4, piece: 4, inch: 3 },
  bread: { slice: 30, pack: 400, piece: 30 },
  banana: { piece: 120, medium: 120 },
  apple: { piece: 160, medium: 160 },
};

const GENERIC_COUNT_GRAMS = {
  clove: 5,
  sprig: 3,
  bunch: 50,
  handful: 20,
  pinch: 0.5,
  dash: 0.5,
  leaf: 0.5,
  slice: 30,
  stick: 5,
  head: 400,
  stalk: 25,
  inch: 15,
  knob: 25,
  bulb: 45,
  wedge: 10,
  pod: 0.5,
  medium: 100,
  large: 150,
  small: 65,
  piece: 100,
};

const lookupDensityForIngredient = (lookupKeys = []) => {
  for (const key of lookupKeys) {
    if (INGREDIENT_DENSITY_G_PER_ML[key] !== undefined) {
      return { density: INGREDIENT_DENSITY_G_PER_ML[key], matchedKey: key };
    }
  }
  return null;
};

const lookupCountWeightForIngredient = (lookupKeys = [], canonicalUnit = '') => {
  const unitKey = canonicalUnit === 'dozen' ? 'piece' : canonicalUnit || 'piece';
  for (const key of lookupKeys) {
    const map = INGREDIENT_COUNT_WEIGHT_G[key];
    if (map && map[unitKey] !== undefined) {
      return {
        gramsPerUnit: map[unitKey],
        matchedKey: key,
        isGeneric: false,
      };
    }
  }
  if (GENERIC_COUNT_GRAMS[unitKey] !== undefined) {
    return {
      gramsPerUnit: GENERIC_COUNT_GRAMS[unitKey],
      matchedKey: null,
      isGeneric: true,
    };
  }
  return null;
};

/**
 * Converts recipe ingredient quantity into a target price basis unit deterministically,
 * using same-group scaling first, then ingredient-specific average piece weights or
 * culinary densities with documented assumptions.
 */
const roundPricingQuantity = (value) => {
  const num = Number(value);
  if (!Number.isFinite(num) || num <= 0) return 0;
  return Math.round(num * 1000000) / 1000000;
};

export const convertIngredientQuantityForPricing = ({
  name = '',
  normalizedName = '',
  quantity = 0,
  fromUnit = '',
  toUnit = '',
} = {}) => {
  const qty = Number(quantity) || 0;
  const fromInfo = normalizeUnit(fromUnit);
  const toInfo = normalizeUnit(toUnit);

  if (fromInfo.group === toInfo.group) {
    if (!toInfo.toBase) return null;
    const baseValue = qty * fromInfo.toBase;
    return {
      convertedQuantity: roundPricingQuantity(baseValue / toInfo.toBase),
      conversionAssumption: '',
    };
  }

  const lookupKeys = resolvePricingLookupNames(normalizedName || name);

  // Volume -> Mass or Mass -> Volume via ingredient-specific density
  if (
    (fromInfo.group === 'volume' && toInfo.group === 'mass') ||
    (fromInfo.group === 'mass' && toInfo.group === 'volume')
  ) {
    const densityHit = lookupDensityForIngredient(lookupKeys);
    if (!densityHit) {
      return null;
    }

    if (fromInfo.group === 'volume' && toInfo.group === 'mass') {
      const ml = qty * fromInfo.toBase;
      const grams = ml * densityHit.density;
      const convertedQuantity = roundPricingQuantity(grams / toInfo.toBase);
      return {
        convertedQuantity,
        conversionAssumption: `Converted ${qty} ${
          fromInfo.canonical || fromUnit
        } using ${densityHit.matchedKey} density ${densityHit.density} g/ml (${roundQuantity(
          grams
        )} g)`,
      };
    }

    const grams = qty * fromInfo.toBase;
    const ml = grams / densityHit.density;
    const convertedQuantity = roundPricingQuantity(ml / toInfo.toBase);
    return {
      convertedQuantity,
      conversionAssumption: `Converted ${qty} ${
        fromInfo.canonical || fromUnit
      } using ${densityHit.matchedKey} density ${densityHit.density} g/ml (${roundQuantity(
        ml
      )} ml)`,
    };
  }

  // Count / Culinary descriptor unit (clove, medium, sprig, piece, bunch, etc.) -> Mass
  const fromCountKey = fromInfo.canonical || 'piece';
  const isFromCountLike =
    fromInfo.group === 'count' ||
    fromInfo.group.startsWith('custom:') ||
    fromInfo.group === 'unitless';

  if (isFromCountLike && toInfo.group === 'mass') {
    const pieceMultiplier = fromCountKey === 'dozen' ? 12 : 1;
    const countHit = lookupCountWeightForIngredient(lookupKeys, fromCountKey);
    if (!countHit) return null;

    const grams = qty * pieceMultiplier * countHit.gramsPerUnit;
    const convertedQuantity = roundPricingQuantity(grams / toInfo.toBase);
    const labelUnit = fromCountKey || 'unit';
    const assumptionTarget = countHit.matchedKey || name || 'ingredient';
    return {
      convertedQuantity,
      conversionAssumption: `Estimated ${qty} ${labelUnit} ${assumptionTarget} ≈ ${roundQuantity(
        grams
      )} g (${countHit.gramsPerUnit} g/${labelUnit})`,
    };
  }

  // Count / Culinary descriptor -> Volume (via ingredient weight -> density -> ml)
  if (isFromCountLike && toInfo.group === 'volume') {
    const pieceMultiplier = fromCountKey === 'dozen' ? 12 : 1;
    const countHit = lookupCountWeightForIngredient(lookupKeys, fromCountKey);
    const densityHit = lookupDensityForIngredient(lookupKeys);
    if (!countHit || !densityHit) return null;

    const grams = qty * pieceMultiplier * countHit.gramsPerUnit;
    const ml = grams / densityHit.density;
    const convertedQuantity = roundPricingQuantity(ml / toInfo.toBase);
    return {
      convertedQuantity,
      conversionAssumption: `Estimated ${qty} ${
        fromCountKey || 'unit'
      } ≈ ${roundQuantity(grams)} g (${roundQuantity(ml)} ml)`,
    };
  }

  return null;
};
