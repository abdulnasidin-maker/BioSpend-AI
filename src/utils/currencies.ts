export type CurrencyCode =
  | 'NGN'
  | 'USD'
  | 'GBP'
  | 'EUR'
  | 'CAD'
  | 'AUD'
  | 'GHS'
  | 'KES'
  | 'ZAR'
  | 'INR';

export interface CurrencyMeta {
  code: CurrencyCode;
  name: string;
  symbol: string;
  country: string;
  decimals: number;
}

export const SUPPORTED_CURRENCIES: CurrencyMeta[] = [
  { code: 'NGN', name: 'Nigerian Naira', symbol: '₦', country: 'Nigeria', decimals: 2 },
  { code: 'USD', name: 'US Dollar', symbol: '$', country: 'United States', decimals: 2 },
  { code: 'GBP', name: 'British Pound', symbol: '£', country: 'United Kingdom', decimals: 2 },
  { code: 'EUR', name: 'Euro', symbol: '€', country: 'Eurozone', decimals: 2 },
  { code: 'CAD', name: 'Canadian Dollar', symbol: 'C$', country: 'Canada', decimals: 2 },
  { code: 'AUD', name: 'Australian Dollar', symbol: 'A$', country: 'Australia', decimals: 2 },
  { code: 'GHS', name: 'Ghanaian Cedi', symbol: 'GH₵', country: 'Ghana', decimals: 2 },
  { code: 'KES', name: 'Kenyan Shilling', symbol: 'KSh', country: 'Kenya', decimals: 2 },
  { code: 'ZAR', name: 'South African Rand', symbol: 'R', country: 'South Africa', decimals: 2 },
  { code: 'INR', name: 'Indian Rupee', symbol: '₹', country: 'India', decimals: 2 },
];

export const CURRENCY_MAP: Record<string, CurrencyMeta> = Object.fromEntries(
  SUPPORTED_CURRENCIES.map((c) => [c.code, c])
);

export const VALID_CURRENCY_CODES = new Set<string>(SUPPORTED_CURRENCIES.map((c) => c.code));

export function normalizeCurrencyCode(code?: string | null, fallback: CurrencyCode = 'NGN'): CurrencyCode {
  if (!code) return fallback;
  const upper = code.trim().toUpperCase();
  if (VALID_CURRENCY_CODES.has(upper)) {
    return upper as CurrencyCode;
  }
  return fallback;
}

export function getCurrencyMeta(code?: string | null): CurrencyMeta {
  const normalized = (code || 'NGN').trim().toUpperCase();
  return (
    CURRENCY_MAP[normalized] || {
      code: (normalized || 'NGN') as CurrencyCode,
      name: normalized || 'Currency',
      symbol: normalized ? `${normalized} ` : '₦',
      country: 'Global',
      decimals: 2,
    }
  );
}

/** Integer minor-unit (kobo/cent) rounding to avoid IEEE-754 floating-point drift. */
export function roundMoney(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function toMinorUnits(amount: number): number {
  if (!Number.isFinite(amount)) return 0;
  return Math.round((amount + Number.EPSILON) * 100);
}

export function fromMinorUnits(minorUnits: number): number {
  if (!Number.isFinite(minorUnits)) return 0;
  return minorUnits / 100;
}

export function addMoney(a: number, b: number): number {
  return fromMinorUnits(toMinorUnits(a) + toMinorUnits(b));
}

export function subMoney(a: number, b: number): number {
  return fromMinorUnits(toMinorUnits(a) - toMinorUnits(b));
}

export function sumMoney(amounts: number[]): number {
  const totalMinor = amounts.reduce((sum, n) => sum + toMinorUnits(n), 0);
  return fromMinorUnits(totalMinor);
}

/**
 * Converts an amount from `fromCurrency` to `toCurrency` using a USD-anchored rate table
 * (or base-anchored rate table). Uses integer minor units after rate multiplication.
 */
export function convertAmount(
  amount: number,
  fromCurrency: string,
  toCurrency: string,
  usdRates?: Record<string, number> | null
): { converted: number; rate: number } | null {
  const from = fromCurrency.trim().toUpperCase();
  const to = toCurrency.trim().toUpperCase();
  if (from === to) {
    return { converted: roundMoney(amount), rate: 1 };
  }
  if (!usdRates) return null;
  const fromPerUsd = from === 'USD' ? 1 : usdRates[from];
  const toPerUsd = to === 'USD' ? 1 : usdRates[to];
  if (!fromPerUsd || !toPerUsd || fromPerUsd <= 0 || toPerUsd <= 0) {
    return null;
  }
  const rate = toPerUsd / fromPerUsd;
  const minor = Math.round((amount * rate + Number.EPSILON) * 100);
  return {
    converted: fromMinorUnits(minor),
    rate: Number(rate.toFixed(6)),
  };
}

export function formatCurrencyAmount(
  amount: number,
  currency: string = 'NGN',
  compact = false
): string {
  const safe = roundMoney(amount);
  const meta = getCurrencyMeta(currency);
  const abs = Math.abs(safe);
  const sign = safe < 0 ? '-' : '';

  if (compact && abs >= 1_000_000) {
    const m = abs / 1_000_000;
    const formatted = m % 1 === 0 ? m.toFixed(0) : m.toFixed(1);
    return `${sign}${meta.symbol}${formatted}M`;
  }
  if (compact && abs >= 10_000) {
    const k = abs / 1_000;
    const formatted = k % 1 === 0 ? k.toFixed(0) : k.toFixed(1);
    return `${sign}${meta.symbol}${formatted}K`;
  }

  const minDigits = abs % 1 === 0 && compact ? 0 : 2;
  const numStr = new Intl.NumberFormat('en-US', {
    minimumFractionDigits: minDigits,
    maximumFractionDigits: 2,
  }).format(abs);

  return `${sign}${meta.symbol}${numStr}`;
}
