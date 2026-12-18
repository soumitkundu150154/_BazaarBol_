import { normalizeIngredientName, normalizeUnit } from '../../utils/ingredients.js';
import { roundCurrency } from '../../utils/pricing.js';

const PACKAGE_SIZE_REGEX =
  /(\d+(?:\.\d+)?)\s*(kg|kilograms?|g|grams?|gm|l|liters?|litres?|ml|pcs|pieces?|pack|packs|dozen)\b/i;

export const parseProductPackSize = (item = {}) => {
  if (Number(item.packQuantity) > 0 && item.packUnit) {
    const unitInfo = normalizeUnit(String(item.packUnit));
    return {
      quantity: Number(item.packQuantity),
      unit: unitInfo.canonical || String(item.packUnit),
      unitInfo,
    };
  }

  const combinedText = `${item.sizeText || ''} ${item.productName || item.name || ''}`;
  const match = PACKAGE_SIZE_REGEX.exec(combinedText);
  if (match) {
    const qty = Number(match[1]);
    const unitInfo = normalizeUnit(match[2]);
    if (Number.isFinite(qty) && qty > 0) {
      return {
        quantity: qty,
        unit: unitInfo.canonical || match[2],
        unitInfo,
      };
    }
  }

  return {
    quantity: 1,
    unit: 'unit',
    unitInfo: normalizeUnit('unit'),
  };
};

export const selectBestRelevantProduct = ({
  products = [],
  normalizedName,
  preferredUnit = '',
}) => {
  const targetTokens = new Set(
    normalizedName.split(/\s+/).filter((t) => t.length > 1)
  );
  const preferredUnitInfo = normalizeUnit(preferredUnit);

  const candidates = [];
  for (const raw of products) {
    if (raw.available === false || raw.inStock === false) continue;
    const price = Number(raw.priceAmount ?? raw.price);
    if (!Number.isFinite(price) || price <= 0) continue;

    const title = String(raw.productName || raw.name || '').trim();
    if (!title) continue;

    const pack = parseProductPackSize(raw);
    if (
      preferredUnitInfo.canonical &&
      pack.unitInfo.group !== preferredUnitInfo.group
    ) {
      continue;
    }

    const titleNorm = normalizeIngredientName(title);
    const titleTokens = titleNorm.split(/\s+/).filter(Boolean);
    let overlap = 0;
    for (const token of targetTokens) {
      if (titleTokens.includes(token) || titleNorm.includes(token)) {
        overlap += 1;
      }
    }
    if (targetTokens.size > 0 && overlap === 0) continue;

    // Score relevance strongly over cheapest raw price; avoid tiny outlier samples
    let score = overlap * 20;
    if (titleNorm === normalizedName) score += 25;
    if (raw.retailer) score += 5;

    candidates.push({
      raw,
      title,
      price: roundCurrency(price),
      pack,
      score,
    });
  }

  if (candidates.length === 0) {
    return null;
  }

  candidates.sort((a, b) => b.score - a.score || a.price - b.price);
  return candidates[0];
};

export const createCustomRetailApiAdapter = ({
  apiUrl = '',
  apiKey = '',
  timeoutMs = 5000,
  fetchFn = globalThis.fetch,
} = {}) => {
  return {
    providerName: 'custom_retail_api',
    isConfigured() {
      return Boolean(apiUrl);
    },

    async lookupPrice({ name, normalizedName, unit = '', location = {} }) {
      if (!this.isConfigured()) {
        return { matched: false, reason: 'provider_not_configured' };
      }

      const norm = normalizedName || normalizeIngredientName(name);
      const url = new URL(apiUrl);
      url.searchParams.set('query', name);
      url.searchParams.set('normalizedName', norm);
      if (location.country) url.searchParams.set('country', location.country);
      if (location.state) url.searchParams.set('state', location.state);
      if (location.city) url.searchParams.set('city', location.city);
      if (location.pincode) url.searchParams.set('pincode', location.pincode);

      const headers = { Accept: 'application/json' };
      if (apiKey) {
        headers.Authorization = `Bearer ${apiKey}`;
      }

      let response;
      try {
        response = await fetchFn(url.toString(), {
          method: 'GET',
          headers,
          signal:
            typeof AbortSignal !== 'undefined' && AbortSignal.timeout
              ? AbortSignal.timeout(timeoutMs)
              : undefined,
        });
      } catch (err) {
        return {
          matched: false,
          reason: 'provider_request_failed',
          error: err.message,
        };
      }

      if (!response?.ok) {
        return {
          matched: false,
          reason: `provider_http_${response?.status || 'error'}`,
        };
      }

      const payload = await response.json();
      const products = Array.isArray(payload?.products)
        ? payload.products
        : Array.isArray(payload?.data?.products)
          ? payload.data.products
          : [];

      const best = selectBestRelevantProduct({
        products,
        normalizedName: norm,
        preferredUnit: unit,
      });

      if (!best) {
        return { matched: false, reason: 'no_matching_available_product' };
      }

      return {
        matched: true,
        entry: {
          name,
          normalizedName: norm,
          priceAmount: best.price,
          basisQuantity: best.pack.quantity,
          basisUnit: best.pack.unit,
          currency: String(best.raw.currency || 'INR').toUpperCase(),
          source: best.raw.retailer
            ? `Live Retailer (${best.raw.retailer})`
            : 'Live Retail Market API',
          priceType: 'live_market',
          reliability: 'high',
          productName: best.title,
          retailer: best.raw.retailer || '',
          productUrl: best.raw.productUrl || '',
          fetchedAt: best.raw.retrievedAt
            ? new Date(best.raw.retrievedAt)
            : new Date(),
        },
      };
    },
  };
};
