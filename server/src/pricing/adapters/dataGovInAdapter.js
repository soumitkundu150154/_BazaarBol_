import { normalizeIngredientName, normalizeUnit } from '../../utils/ingredients.js';
import { roundCurrency } from '../../utils/pricing.js';

const AGMARKNET_COMMODITY_MAP = {
  onion: 'Onion',
  tomato: 'Tomato',
  potato: 'Potato',
  rice: 'Rice',
  'basmati rice': 'Rice',
  wheat: 'Wheat',
  'wheat flour': 'Wheat',
  atta: 'Wheat',
  'tur dal': 'Arhar (Tur/Red Gram)(Whole)',
  'toor dal': 'Arhar (Tur/Red Gram)(Whole)',
  'moong dal': 'Green Gram Dal (Moong Dal)',
  'urad dal': 'Black Gram Dal (Urad Dal)',
  'masoor dal': 'Lentil (Masur)(Whole)',
  'red lentil': 'Lentil (Masur)(Whole)',
  'gram dal': 'Bengal Gram Dal (Chana Dal)',
  chickpea: 'Kabuli Chana(Chickpeas-White)',
  garlic: 'Garlic',
  ginger: 'Ginger(Green)',
  lemon: 'Lemon',
  banana: 'Banana',
  carrot: 'Carrot',
  cauliflower: 'Cauliflower',
  spinach: 'Spinach',
  'green chili': 'Green Chilli',
  'chili powder': 'Dry Chillies',
  turmeric: 'Turmeric',
  cumin: 'Cummin Seed(Jeera)',
  'ground coriander': 'Coriander(Leaves)',
  'mustard oil': 'Mustard Oil',
};

export const createDataGovInAdapter = ({
  apiKey = '',
  resourceId = '9ef84268-d588-465a-a308-a864a43d0070',
  timeoutMs = 5000,
  fetchFn = globalThis.fetch,
} = {}) => {
  return {
    providerName: 'data_gov_in',
    isConfigured() {
      return Boolean(apiKey && resourceId);
    },

    async lookupPrice({ name, normalizedName, unit = '', location = {} }) {
      if (!this.isConfigured()) {
        return { matched: false, reason: 'provider_not_configured' };
      }

      const norm = normalizedName || normalizeIngredientName(name);
      const commodity = AGMARKNET_COMMODITY_MAP[norm];
      if (!commodity) {
        return { matched: false, reason: 'no_commodity_mapping' };
      }

      // AGMARKNET reports in Rs / Quintal (mass, 100 kg), so only match mass/unitless queries
      const targetUnitInfo = normalizeUnit(unit);
      if (targetUnitInfo.canonical && targetUnitInfo.group !== 'mass') {
        return { matched: false, reason: 'incompatible_unit' };
      }

      const params = new URLSearchParams({
        'api-key': apiKey,
        format: 'json',
        limit: '25',
        'filters[commodity]': commodity,
      });

      if (location.state && String(location.state).trim()) {
        params.set('filters[state]', String(location.state).trim());
      }

      const url = `https://api.data.gov.in/resource/${encodeURIComponent(
        resourceId
      )}?${params.toString()}`;

      let response;
      try {
        response = await fetchFn(url, {
          method: 'GET',
          headers: { Accept: 'application/json' },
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
      const records = Array.isArray(payload?.records) ? payload.records : [];
      if (records.length === 0) {
        return { matched: false, reason: 'no_records_found' };
      }

      const targetCity = String(location.city || '').trim().toLowerCase();
      const scored = records
        .map((rec) => {
          const modal = Number(rec.modal_price);
          if (!Number.isFinite(modal) || modal <= 0) return null;
          const dist = String(rec.district || '').toLowerCase();
          const market = String(rec.market || '').toLowerCase();
          let score = 1;
          if (targetCity && (dist.includes(targetCity) || market.includes(targetCity))) {
            score += 10;
          }
          return { rec, modal, score };
        })
        .filter(Boolean)
        .sort((a, b) => b.score - a.score);

      if (scored.length === 0) {
        return { matched: false, reason: 'no_valid_price_records' };
      }

      const best = scored[0];
      // AGMARKNET quotes modal_price per Quintal (100 kg)
      const pricePerKg = roundCurrency(best.modal / 100);
      const locationLabel = [best.rec.market, best.rec.district, best.rec.state]
        .filter(Boolean)
        .join(', ');

      return {
        matched: true,
        entry: {
          name,
          normalizedName: norm,
          priceAmount: pricePerKg,
          basisQuantity: 1,
          basisUnit: 'kg',
          currency: 'INR',
          source: `AGMARKNET APMC (${locationLabel || 'India'})`,
          priceType: 'live_market',
          reliability: 'high',
          productName: `${best.rec.commodity || commodity}${
            best.rec.variety ? ` (${best.rec.variety})` : ''
          }`,
          retailer: `AGMARKNET Mandi${best.rec.market ? ` - ${best.rec.market}` : ''}`,
          productUrl: 'https://agmarknet.gov.in/',
          fetchedAt: new Date(),
        },
      };
    },
  };
};
