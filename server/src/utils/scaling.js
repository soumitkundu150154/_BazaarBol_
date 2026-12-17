export const roundQuantity = (value) => {
  const rounded = Math.round(Number(value) * 100) / 100;
  return Object.is(rounded, -0) ? 0 : rounded;
};

export const calculateScaleFactor = (baseServings, targetServings) => {
  const base = Number(baseServings);
  const target = Number(targetServings);

  if (!Number.isFinite(base) || base <= 0 || !Number.isFinite(target) || target <= 0) {
    return 1;
  }

  return target / base;
};

export const scaleIngredients = (ingredients = [], baseServings = 1, targetServings = baseServings) => {
  const factor = calculateScaleFactor(baseServings, targetServings);

  return ingredients.map((item) => ({
    name: item.name,
    unit: item.unit || '',
    baseQuantity: item.quantity,
    quantity: roundQuantity(item.quantity * factor),
  }));
};
