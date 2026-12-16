import type { BioSpendState, CurrencyCode, FxStatePayload, Transaction } from '../types/finance';
import {
  addMoney,
  convertAmount,
  formatCurrencyAmount,
  roundMoney,
  subMoney,
} from './currencies';

export function formatMoney(
  amount: number,
  currency: CurrencyCode | string = 'NGN',
  compact = false
): string {
  return formatCurrencyAmount(amount, currency, compact);
}

export function formatShortDate(isoDate: string): string {
  const parsed = new Date(isoDate + (isoDate.length === 10 ? 'T00:00:00' : ''));
  if (Number.isNaN(parsed.getTime())) return isoDate;
  return parsed.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export function formatTime(isoTimestamp: string): string {
  const parsed = new Date(isoTimestamp);
  if (Number.isNaN(parsed.getTime())) return '';
  return parsed.toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
  });
}

export interface ComputedMetrics {
  baseCurrency: CurrencyCode;
  availableBalance: number;
  monthlyIncome: number;
  monthlyExpenses: number;
  upcomingExpenses: number;
  netCashflow: number;
  savingsRate: number;
  categoryTotals: Array<{ category: string; amount: number; share: number }>;
  hasDemoData: boolean;
  demoCount: number;
  userCount: number;
  hasMixedCurrencies: boolean;
  fxConvertedCount: number;
  unconvertedForeignCurrencies: string[];
  perCurrencyTotals: Record<string, { income: number; expenses: number; upcoming: number }>;
}

export function computeMetrics(
  state: BioSpendState,
  fx?: FxStatePayload | null
): ComputedMetrics {
  const baseCurrency = state.profile.currency || 'NGN';
  const usdRates = fx?.available ? fx.usdRates : null;

  const completed = state.transactions.filter((t) => t.status === 'completed');
  const upcoming = state.transactions.filter((t) => t.status === 'upcoming');

  let monthlyIncome = 0;
  let monthlyExpenses = 0;
  let upcomingExpenses = 0;
  let userNetDelta = 0;
  let fxConvertedCount = 0;
  const unconvertedSet = new Set<string>();
  const foreignSet = new Set<string>();
  const perCurrencyTotals: Record<string, { income: number; expenses: number; upcoming: number }> = {};

  const recordPerCurrency = (tx: Transaction) => {
    const code = (tx.currency || baseCurrency).toUpperCase();
    if (!perCurrencyTotals[code]) {
      perCurrencyTotals[code] = { income: 0, expenses: 0, upcoming: 0 };
    }
    if (tx.status === 'upcoming' && tx.type === 'expense') {
      perCurrencyTotals[code].upcoming = addMoney(perCurrencyTotals[code].upcoming, tx.amount);
    } else if (tx.status === 'completed') {
      if (tx.type === 'income') {
        perCurrencyTotals[code].income = addMoney(perCurrencyTotals[code].income, tx.amount);
      } else {
        perCurrencyTotals[code].expenses = addMoney(perCurrencyTotals[code].expenses, tx.amount);
      }
    }
    return code;
  };

  const toBaseIfPossible = (tx: Transaction): number | null => {
    const code = (tx.currency || baseCurrency).toUpperCase();
    if (code === baseCurrency) return roundMoney(tx.amount);
    foreignSet.add(code);
    const conv = convertAmount(tx.amount, code, baseCurrency, usdRates);
    if (!conv) {
      unconvertedSet.add(code);
      return null;
    }
    fxConvertedCount += 1;
    return conv.converted;
  };

  const catMap = new Map<string, number>();

  for (const tx of completed) {
    recordPerCurrency(tx);
    const baseAmt = toBaseIfPossible(tx);
    if (baseAmt === null) continue;

    if (tx.type === 'income') {
      monthlyIncome = addMoney(monthlyIncome, baseAmt);
      if (!tx.isDemo) userNetDelta = addMoney(userNetDelta, baseAmt);
    } else {
      monthlyExpenses = addMoney(monthlyExpenses, baseAmt);
      if (!tx.isDemo) userNetDelta = subMoney(userNetDelta, baseAmt);
      catMap.set(tx.category, addMoney(catMap.get(tx.category) || 0, baseAmt));
    }
  }

  for (const tx of upcoming) {
    recordPerCurrency(tx);
    if (tx.type === 'expense') {
      const baseAmt = toBaseIfPossible(tx);
      if (baseAmt !== null) {
        upcomingExpenses = addMoney(upcomingExpenses, baseAmt);
      }
    }
  }

  const hasDemoData = state.transactions.some((t) => t.isDemo);
  const availableBalance = addMoney(state.profile.startingBalance, userNetDelta);
  const netCashflow = subMoney(monthlyIncome, monthlyExpenses);
  const savingsRate =
    monthlyIncome > 0 ? Math.max(0, Math.round((netCashflow / monthlyIncome) * 100)) : 0;

  const categoryTotals = Array.from(catMap.entries())
    .map(([category, amount]) => ({
      category,
      amount: roundMoney(amount),
      share: monthlyExpenses > 0 ? Math.round((amount / monthlyExpenses) * 100) : 0,
    }))
    .sort((a, b) => b.amount - a.amount);

  return {
    baseCurrency,
    availableBalance,
    monthlyIncome,
    monthlyExpenses,
    upcomingExpenses,
    netCashflow,
    savingsRate,
    categoryTotals,
    hasDemoData,
    demoCount: state.transactions.filter((t) => t.isDemo).length,
    userCount: state.transactions.filter((t) => !t.isDemo).length,
    hasMixedCurrencies: foreignSet.size > 0,
    fxConvertedCount,
    unconvertedForeignCurrencies: Array.from(unconvertedSet),
    perCurrencyTotals,
  };
}

export function exportTransactionsCsv(transactions: Transaction[]): void {
  const headers = [
    'Date',
    'Merchant',
    'Category',
    'Type',
    'Currency',
    'Amount',
    'Payment Method',
    'Status',
    'Source',
    'Notes',
  ];
  const rows = transactions.map((t) => [
    t.date,
    `"${t.merchant.replace(/"/g, '""')}"`,
    `"${t.category.replace(/"/g, '""')}"`,
    t.type,
    (t.currency || 'NGN').toUpperCase(),
    roundMoney(t.amount).toFixed(2),
    `"${t.paymentMethod.replace(/"/g, '""')}"`,
    t.status,
    t.isDemo
      ? t.source === 'bank_import'
        ? 'Bank Import (Demo Sandbox)'
        : 'Sample Data'
      : t.source === 'receipt'
      ? 'Receipt Scan'
      : t.source === 'bank_import'
      ? 'Bank Import'
      : 'Manual Entry',
    `"${(t.notes || '').replace(/"/g, '""')}"`,
  ]);
  const csv = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `biospend-transactions-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
