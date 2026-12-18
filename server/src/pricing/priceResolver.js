import { getMarketPricingConfig } from '../config/env.js';
import {
  REGIONAL_DATASET_UPDATED_AT,
  seedRegionalPricesIfNeeded,
} from '../data/indianRegionalPrices.js';
import IngredientPrice from '../models/IngredientPrice.js';
import RegionalPrice from '../models/RegionalPrice.js';
import { normalizeIngredientName, normalizeUnit } from '../utils/ingredients.js';
import { createCustomRetailApiAdapter } from './adapters/customRetailApiAdapter.js';
import { createDataGovInAdapter } from './adapters/dataGovInAdapter.js';

export const buildLocationKey = (location = {}) => {
  const country = String(location.country || 'India').trim().toLowerCase();
  const state = String(location.state || '').trim().toLowerCase();
  const city = String(location.city || '').trim().toLowerCase();
  const pincode = String(location.pincode || '').trim().toLowerCase();
  return `${country}|${state}|${city}|${pincode}`;
};

export const formatLocationLabel = (location = {}) => {
  const parts = [location.city, location.state, location.pincode, location.country]
    .map((v) => String(v || '').trim())
    .filter(Boolean);
  return parts.length > 0 ? parts.join(', ') : 'India';
};

export const selectBestRegionalCandidate = ({
  candidates = [],
  unitGroup = 'unitless',
  location = {},
}) => {
  if (!Array.isArray(candidates) || candidates.length === 0) return null;

  const targetCity = String(location.city || '').trim().toLowerCase();
  const targetState = String(location.state || '').trim().toLowerCase();
  const targetCountry = String(location.country || 'India').trim().toLowerCase();

  const compatible = candidates.filter((c) => {
    const candidateGroup = c.unitGroup || normalizeUnit(c.basisUnit || '').group;
    return candidateGroup === unitGroup;
  });

  const pool = compatible.length > 0 ? compatible : candidates;

  const scored = pool.map((c) => {
    const cCountry = String(c.country || 'India').trim().toLowerCase();
    const cState = String(c.state || '').trim().toLowerCase();
    const cCity = String(c.city || 'All-India').trim().toLowerCase();

    let score = 0;
    if (cCountry === targetCountry) score += 2;
    if (targetCity && cCity === targetCity) score += 50;
    else if (targetState && cState === targetState) score += 20;
    else if (cCity === 'all-india' || cCity === '') score += 5;

    if (compatible.length > 0) score += 100;
    if (c.confidence === 'high') score += 3;
    else if (c.confidence === 'medium') score += 2;

    return { entry: c, score };
  });

  scored.sort((a, b) => b.score - a.score);
  return scored[0]?.entry || null;
};

export const createLiveProviderAdapter = ({
  getConfig = getMarketPricingConfig,
  fetchFn = globalThis.fetch,
} = {}) => {
  const config = getConfig();
  if (config.provider === 'data_gov_in') {
    return createDataGovInAdapter({
      apiKey: config.dataGovInApiKey,
      resourceId: config.dataGovInResourceId,
      timeoutMs: config.timeoutMs,
      fetchFn,
    });
  }
  if (config.provider === 'custom_retail_api') {
    return createCustomRetailApiAdapter({
      apiUrl: config.customRetailApiUrl,
      apiKey: config.customRetailApiKey,
      timeoutMs: config.timeoutMs,
      fetchFn,
    });
  }
  return {
    providerName: 'none',
    isConfigured: () => false,
    lookupPrice: async () => ({ matched: false, reason: 'provider_not_configured' }),
  };
};

export const createPriceResolver = ({
  getConfig = getMarketPricingConfig,
  fetchFn = globalThis.fetch,
} = {}) => {
  return {
    async resolveHouseholdPriceEntries({
      household = null,
      userId = null,
      ingredientInputs = [],
      forceRefresh = false,
      allowLiveFetch = true,
      persistAutoEntries = false,
    } = {}) {
      const config = getConfig();
      const location = {
        country: household?.pricingLocation?.country || 'India',
        state: household?.pricingLocation?.state || '',
        city: household?.pricingLocation?.city || '',
        pincode: household?.pricingLocation?.pincode || '',
        currency: household?.pricingLocation?.currency || 'INR',
      };
      const locationKey = buildLocationKey(location);
      const locationLabel = formatLocationLabel(location);

      const storedEntries = household?._id
        ? await IngredientPrice.find({ household: household._id })
        : [];

      // Collect unique normalized targets we need to inspect
      const requestedTargets = [];
      const seenKeys = new Set();
      for (const raw of ingredientInputs) {
        const name = String(raw?.name || '').trim();
        const normName = raw?.normalizedName || normalizeIngredientName(name);
        const unitInfo = normalizeUnit(raw?.unit || raw?.basisUnit || '');
        if (!normName) continue;
        const bucketKey = `${normName}__${unitInfo.group}`;
        if (!seenKeys.has(bucketKey)) {
          seenKeys.add(bucketKey);
          requestedTargets.push({
            name: name || normName,
            normalizedName: normName,
            unit: unitInfo.canonical || raw?.unit || '',
            unitGroup: unitInfo.group,
          });
        }
      }

      const normNamesToQuery = [
        ...new Set(requestedTargets.map((t) => t.normalizedName)),
      ];

      let regionalDocs = [];
      if (normNamesToQuery.length > 0 && typeof RegionalPrice.find === 'function') {
        if (typeof RegionalPrice.countDocuments === 'function') {
          await seedRegionalPricesIfNeeded().catch(() => {});
        }
        regionalDocs = await RegionalPrice.find({
          normalizedName: { $in: normNamesToQuery },
        });
      }

      const regionalByNorm = new Map();
      for (const doc of regionalDocs) {
        const key = doc.normalizedName || normalizeIngredientName(doc.name);
        if (!regionalByNorm.has(key)) {
          regionalByNorm.set(key, []);
        }
        regionalByNorm.get(key).push(doc);
      }

      const storedByBucket = new Map();
      for (const doc of storedEntries) {
        const key = doc.normalizedName || normalizeIngredientName(doc.name);
        const ug = doc.unitGroup || normalizeUnit(doc.basisUnit || '').group;
        storedByBucket.set(`${key}__${ug}`, doc);
      }

      const adapter = createLiveProviderAdapter({ getConfig, fetchFn });
      const now = new Date();
      const resolvedEntries = [...storedEntries];

      for (const target of requestedTargets) {
        const bucketKey = `${target.normalizedName}__${target.unitGroup}`;
        const existingDoc = storedByBucket.get(bucketKey);

        // Rule 1: Never overwrite a user's manual correction during automatic refresh
        if (
          existingDoc &&
          (existingDoc.isManualOverride === true ||
            existingDoc.priceType === 'manual_override' ||
            existingDoc.priceType === undefined)
        ) {
          continue;
        }

        const isCachedLive = existingDoc && existingDoc.priceType === 'live_market';
        const cacheFresh =
          isCachedLive &&
          existingDoc.expiresAt &&
          new Date(existingDoc.expiresAt) > now &&
          existingDoc.locationKey === locationKey &&
          !forceRefresh;

        if (cacheFresh) {
          continue;
        }

        // Rule 2: Try live market provider if allowed & configured
        if (allowLiveFetch && adapter.isConfigured()) {
          const liveResult = await adapter.lookupPrice({
            name: target.name,
            normalizedName: target.normalizedName,
            unit: target.unit,
            location,
          });

          if (liveResult.matched && liveResult.entry) {
            const fetchedAt = liveResult.entry.fetchedAt || now;
            const expiresAt = new Date(fetchedAt.getTime() + config.cacheTtlMs);
            const nextLivePayload = {
              household: household?._id,
              name: liveResult.entry.name,
              normalizedName: target.normalizedName,
              priceAmount: liveResult.entry.priceAmount,
              basisQuantity: liveResult.entry.basisQuantity,
              basisUnit: liveResult.entry.basisUnit,
              currency: liveResult.entry.currency,
              source: liveResult.entry.source,
              priceType: 'live_market',
              isManualOverride: false,
              reliability: liveResult.entry.reliability || 'high',
              productName: liveResult.entry.productName || '',
              retailer: liveResult.entry.retailer || '',
              productUrl: liveResult.entry.productUrl || '',
              locationKey,
              fetchedAt,
              expiresAt,
              ...(userId ? { createdBy: userId, updatedBy: userId } : {}),
            };

            if (
              persistAutoEntries &&
              household?._id &&
              typeof IngredientPrice.findOneAndUpdate === 'function'
            ) {
              const savedLive = await IngredientPrice.findOneAndUpdate(
                {
                  household: household._id,
                  normalizedName: target.normalizedName,
                  unitGroup: normalizeUnit(liveResult.entry.basisUnit).group,
                },
                { $set: nextLivePayload },
                { new: true, upsert: true, runValidators: true }
              );
              replaceOrPushEntry(resolvedEntries, savedLive);
            } else {
              replaceOrPushEntry(resolvedEntries, {
                _id: existingDoc?._id || `live_${bucketKey}`,
                ...nextLivePayload,
                unitGroup: normalizeUnit(liveResult.entry.basisUnit).group,
                updatedAt: fetchedAt,
              });
            }
            continue;
          }

          // Provider failed / missed, keep cached live entry marked stale cleanly
          if (isCachedLive) {
            replaceOrPushEntry(resolvedEntries, {
              ...(typeof existingDoc.toObject === 'function'
                ? existingDoc.toObject()
                : existingDoc),
              isStale: true,
              staleReason: liveResult.reason || 'live_provider_unavailable',
            });
            continue;
          }
        } else if (isCachedLive) {
          // Live provider currently disabled or not called, preserve cached live price honestly with stale flag if expired
          const expiredOrLocationChanged =
            !existingDoc.expiresAt ||
            new Date(existingDoc.expiresAt) <= now ||
            existingDoc.locationKey !== locationKey;
          if (expiredOrLocationChanged) {
            replaceOrPushEntry(resolvedEntries, {
              ...(typeof existingDoc.toObject === 'function'
                ? existingDoc.toObject()
                : existingDoc),
              isStale: true,
              staleReason: 'cache_expired',
            });
          }
          continue;
        }

        // Rule 3: Regional fallback estimate (from seeded RegionalPrice collection)
        const regionalCandidates = regionalByNorm.get(target.normalizedName) || [];
        const bestRegional = selectBestRegionalCandidate({
          candidates: regionalCandidates,
          unitGroup: target.unitGroup,
          location,
        });

        if (bestRegional) {
          const regionLabel =
            bestRegional.city && bestRegional.city !== 'All-India'
              ? `${bestRegional.city}, ${bestRegional.state || location.country}`
              : `${location.country} Average`;

          const regionalEntry = {
            _id: existingDoc?._id || `regional_${bucketKey}`,
            household: household?._id || null,
            name: bestRegional.name || target.name,
            normalizedName: target.normalizedName,
            priceAmount: bestRegional.priceAmount,
            basisQuantity: bestRegional.basisQuantity,
            basisUnit: bestRegional.basisUnit,
            unitGroup:
              bestRegional.unitGroup || normalizeUnit(bestRegional.basisUnit).group,
            currency: bestRegional.currency || 'INR',
            source: bestRegional.dataSource,
            priceType: 'regional_estimate',
            isManualOverride: false,
            isEstimate: true,
            reliability: bestRegional.confidence || 'medium',
            locationLabel: regionLabel,
            locationKey,
            fetchedAt: null,
            updatedAt: bestRegional.lastUpdated || REGIONAL_DATASET_UPDATED_AT,
          };

          replaceOrPushEntry(resolvedEntries, regionalEntry);
        }
      }

      return {
        entries: resolvedEntries,
        location,
        locationLabel,
        liveProviderConfigured: adapter.isConfigured(),
        liveProviderName: adapter.providerName,
      };
    },
  };
};

const replaceOrPushEntry = (list, nextEntry) => {
  const norm = nextEntry.normalizedName || normalizeIngredientName(nextEntry.name);
  const ug = nextEntry.unitGroup || normalizeUnit(nextEntry.basisUnit || '').group;
  const idx = list.findIndex((item) => {
    const iNorm = item.normalizedName || normalizeIngredientName(item.name);
    const iUg = item.unitGroup || normalizeUnit(item.basisUnit || '').group;
    return iNorm === norm && iUg === ug;
  });
  if (idx !== -1) {
    list[idx] = nextEntry;
  } else {
    list.push(nextEntry);
  }
};

const defaultPriceResolver = createPriceResolver();

export default defaultPriceResolver;
