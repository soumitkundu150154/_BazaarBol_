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

export const INDIAN_CITY_PRESETS = [
  { label: 'All-India Default', city: '', state: '', pincode: '' },
  { label: 'Bengaluru, Karnataka', city: 'Bengaluru', state: 'Karnataka', pincode: '560001' },
  { label: 'Mumbai, Maharashtra', city: 'Mumbai', state: 'Maharashtra', pincode: '400001' },
  { label: 'Delhi NCR, Delhi', city: 'Delhi', state: 'Delhi', pincode: '110001' },
  { label: 'Pune, Maharashtra', city: 'Pune', state: 'Maharashtra', pincode: '411001' },
  { label: 'Hyderabad, Telangana', city: 'Hyderabad', state: 'Telangana', pincode: '500001' },
  { label: 'Chennai, Tamil Nadu', city: 'Chennai', state: 'Tamil Nadu', pincode: '600001' },
  { label: 'Kolkata, West Bengal', city: 'Kolkata', state: 'West Bengal', pincode: '700001' },
];

export const getPriceStatusMeta = (priceStatus, isStale = false) => {
  if (priceStatus === 'manual_override') {
    return {
      label: 'Household-Corrected Price',
      shortLabel: 'Corrected',
      className: 'bg-indigo-100 text-indigo-800 border-indigo-200',
    };
  }
  if (priceStatus === 'live_market') {
    if (isStale) {
      return {
        label: 'Cached Live (Stale)',
        shortLabel: 'Cached Stale',
        className: 'bg-amber-100 text-amber-800 border-amber-200',
      };
    }
    return {
      label: 'Live Retailer Price',
      shortLabel: 'Live Price',
      className: 'bg-emerald-100 text-emerald-800 border-emerald-200',
    };
  }
  if (priceStatus === 'regional_estimate') {
    return {
      label: 'Regional Reference Estimate',
      shortLabel: 'Regional Est.',
      className: 'bg-sky-100 text-sky-800 border-sky-200',
    };
  }
  if (priceStatus === 'fallback_estimate') {
    return {
      label: 'Fallback Estimate (Low Conf.)',
      shortLabel: 'Fallback Est.',
      className: 'bg-amber-50 text-amber-800 border-amber-200',
    };
  }
  return {
    label: 'Unavailable Price',
    shortLabel: 'Unavailable',
    className: 'bg-stone-100 text-stone-700 border-stone-200',
  };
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
