import { SUPPORTED_CURRENCIES } from '../src/utils/currencies.ts';

export interface FxRateSnapshot {
  available: boolean;
  source: string;
  lastUpdated: string | null;
  fetchedAt: string;
  base: 'USD';
  usdRates: Record<string, number>;
  error?: string;
}

const CACHE_TTL_MS = 30 * 60 * 1000; // 30 minutes
const FX_FEED_URL = 'https://open.er-api.com/v6/latest/USD';

let cachedSnapshot: FxRateSnapshot | null = null;
let cachedAtMs = 0;

export async function getLiveFxRates(forceRefresh = false): Promise<FxRateSnapshot> {
  const now = Date.now();
  if (!forceRefresh && cachedSnapshot && cachedSnapshot.available && now - cachedAtMs < CACHE_TTL_MS) {
    return cachedSnapshot;
  }

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 5000);
    const res = await fetch(FX_FEED_URL, { signal: controller.signal });
    clearTimeout(timeout);

    if (!res.ok) {
      throw new Error(`FX feed responded with HTTP ${res.status}`);
    }

    const payload = (await res.json()) as {
      result?: string;
      time_last_update_utc?: string;
      rates?: Record<string, number>;
    };

    if (payload.result !== 'success' || !payload.rates) {
      throw new Error('FX feed returned unexpected format');
    }

    const usdRates: Record<string, number> = {};
    for (const meta of SUPPORTED_CURRENCIES) {
      const rate = Number(payload.rates[meta.code]);
      if (Number.isFinite(rate) && rate > 0) {
        usdRates[meta.code] = rate;
      }
    }

    const snapshot: FxRateSnapshot = {
      available: Object.keys(usdRates).length > 0,
      source: 'ExchangeRate-API (open.er-api.com)',
      lastUpdated: payload.time_last_update_utc || new Date().toISOString(),
      fetchedAt: new Date().toISOString(),
      base: 'USD',
      usdRates,
    };

    cachedSnapshot = snapshot;
    cachedAtMs = now;
    return snapshot;
  } catch (err) {
    if (cachedSnapshot && cachedSnapshot.available) {
      return cachedSnapshot;
    }
    return {
      available: false,
      source: 'ExchangeRate-API (unavailable)',
      lastUpdated: null,
      fetchedAt: new Date().toISOString(),
      base: 'USD',
      usdRates: {},
      error: err instanceof Error ? err.message : 'Unable to fetch live exchange rates.',
    };
  }
}

export function buildPairRatesForBase(
  baseCurrency: string,
  snapshot: FxRateSnapshot
): Record<string, number> {
  if (!snapshot.available) return {};
  const baseUpper = baseCurrency.trim().toUpperCase();
  const basePerUsd = baseUpper === 'USD' ? 1 : snapshot.usdRates[baseUpper];
  if (!basePerUsd || basePerUsd <= 0) return {};

  const out: Record<string, number> = {};
  for (const [code, ratePerUsd] of Object.entries(snapshot.usdRates)) {
    out[code] = Number((ratePerUsd / basePerUsd).toFixed(6));
  }
  return out;
}
