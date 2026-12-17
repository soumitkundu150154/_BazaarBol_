export const RECIPE_CATEGORIES = [
  'breakfast',
  'lunch',
  'dinner',
  'snacks',
  'dessert',
  'beverage',
  'other',
];

export const MEAL_TYPES = ['breakfast', 'lunch', 'dinner', 'snacks'];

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

export const SUPPORTED_CURRENCIES = ['INR', 'USD', 'EUR', 'GBP', 'BDT'];

const CURRENCY_SYMBOLS = {
  INR: '₹',
  USD: '$',
  EUR: '€',
  GBP: '£',
  BDT: '৳',
};

export const formatCurrency = (amount, currency = 'INR') => {
  if (amount === null || amount === undefined || !Number.isFinite(Number(amount))) {
    return '—';
  }
  const code = String(currency || 'INR').toUpperCase();
  const symbol = CURRENCY_SYMBOLS[code] || `${code} `;
  return `${symbol}${Number(amount).toFixed(2)}`;
};

export const MEAL_TYPE_LABELS = {
  breakfast: 'Breakfast',
  lunch: 'Lunch',
  dinner: 'Dinner',
  snacks: 'Snacks',
};

export const scaleIngredientQuantity = (quantity, baseServings, targetServings) => {
  const base = Number(baseServings);
  const target = Number(targetServings);
  const qty = Number(quantity);

  if (!Number.isFinite(qty) || !Number.isFinite(base) || base <= 0 || !Number.isFinite(target) || target <= 0) {
    return quantity;
  }

  const rounded = Math.round(qty * (target / base) * 100) / 100;
  return Object.is(rounded, -0) ? 0 : rounded;
};

export const getMondayIsoDate = (date = new Date()) => {
  const utcDay = date.getUTCDay();
  const diffToMonday = utcDay === 0 ? -6 : 1 - utcDay;
  const monday = new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() + diffToMonday)
  );
  return monday.toISOString().slice(0, 10);
};

export const addDaysIsoDate = (isoDate, days) => {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
};

export const getWeekDays = (weekStartIso) => {
  return Array.from({ length: 7 }, (_, index) => {
    const iso = addDaysIsoDate(weekStartIso, index);
    const [y, m, d] = iso.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d));
    const label = dt.toLocaleDateString('en-US', {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      timeZone: 'UTC',
    });
    return { iso, label };
  });
};
