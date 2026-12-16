import type {
  FutureSimulationInput,
  SimulationStrategyOutcome,
  Transaction,
} from '../src/types/finance.ts';
import {
  addMoney,
  convertAmount,
  formatCurrencyAmount,
  roundMoney,
  subMoney,
} from '../src/utils/currencies.ts';

function classifyRisk(
  lowestBeforeIncome: number,
  remainingAfterGoals: number,
  tightThreshold: number
): 'Comfortable' | 'Tight' | 'Shortfall Risk' {
  if (lowestBeforeIncome < 0) return 'Shortfall Risk';
  if (remainingAfterGoals < 0 || lowestBeforeIncome < tightThreshold) return 'Tight';
  return 'Comfortable';
}

export function calculateThreeWayOutcomes(
  input: FutureSimulationInput,
  baseCurrency = 'NGN'
): {
  outcomes: SimulationStrategyOutcome[];
  assumptions: string[];
  deterministicRecommended: 'spend_now' | 'delay_purchase' | 'cheaper_alternative';
} {
  const simCurrency = (input.currency || baseCurrency || 'NGN').toUpperCase();
  const cur = roundMoney(Math.max(0, Number(input.currentBalance) || 0));
  const nextInc = roundMoney(Math.max(0, Number(input.expectedNextIncome) || 0));
  const essentials = roundMoney(Math.max(0, Number(input.essentialExpenses) || 0));
  const fullCost = roundMoney(Math.max(0, Number(input.plannedPurchaseCost) || 0));
  const altCost = roundMoney(Math.max(0, Number(input.cheaperAlternativeCost) || 0));
  const goalReserve = roundMoney(Math.max(0, Number(input.financialGoalReserve) || 0));
  const incomeDate = input.expectedIncomeDate || 'Next Payday';

  // Relative tight-cushion threshold: 15% of essential expenses or 10% of next income
  const tightThreshold = roundMoney(Math.max(essentials * 0.15, nextInc * 0.1));

  // Strategy 1: Spend Now (full cost deducted immediately before next income)
  const spendNowImmediate = subMoney(cur, fullCost);
  const spendNowLowestBeforeIncome = subMoney(spendNowImmediate, essentials);
  const spendNowAfterIncome = addMoney(spendNowLowestBeforeIncome, nextInc);
  const spendNowAfterGoals = subMoney(spendNowAfterIncome, goalReserve);

  // Strategy 2: Delay Purchase (wait until after expected income date)
  const delayImmediate = cur;
  const delayLowestBeforeIncome = subMoney(cur, essentials);
  const delayAfterIncomeBeforePurchase = addMoney(delayLowestBeforeIncome, nextInc);
  const delayAfterIncome = subMoney(delayAfterIncomeBeforePurchase, fullCost);
  const delayAfterGoals = subMoney(delayAfterIncome, goalReserve);

  // Strategy 3: Cheaper Alternative (buy lower-cost alternative now)
  const altImmediate = subMoney(cur, altCost);
  const altLowestBeforeIncome = subMoney(altImmediate, essentials);
  const altAfterIncome = addMoney(altLowestBeforeIncome, nextInc);
  const altAfterGoals = subMoney(altAfterIncome, goalReserve);
  const altSaved = roundMoney(Math.max(0, subMoney(fullCost, altCost)));

  const outcomes: SimulationStrategyOutcome[] = [
    {
      strategyKey: 'spend_now',
      strategyLabel: '1. Spend Now',
      purchaseCost: fullCost,
      immediateBalanceAfterPurchase: spendNowImmediate,
      lowestBalanceBeforeIncome: spendNowLowestBeforeIncome,
      balanceAfterNextIncome: spendNowAfterIncome,
      remainingAfterGoals: spendNowAfterGoals,
      cashSavedVsSpendNow: 0,
      cashflowRisk: classifyRisk(spendNowLowestBeforeIncome, spendNowAfterGoals, tightThreshold),
      timeline: [
        { stageLabel: 'Today', balance: cur },
        { stageLabel: 'Immediate Step', balance: spendNowImmediate },
        { stageLabel: 'Pre-Income Low', balance: spendNowLowestBeforeIncome },
        { stageLabel: `Income (${incomeDate})`, balance: spendNowAfterIncome },
        { stageLabel: 'After Goal Reserve', balance: spendNowAfterGoals },
      ],
    },
    {
      strategyKey: 'delay_purchase',
      strategyLabel: '2. Delay Purchase',
      purchaseCost: fullCost,
      immediateBalanceAfterPurchase: delayImmediate,
      lowestBalanceBeforeIncome: delayLowestBeforeIncome,
      balanceAfterNextIncome: delayAfterIncome,
      remainingAfterGoals: delayAfterGoals,
      cashSavedVsSpendNow: 0,
      cashflowRisk: classifyRisk(delayLowestBeforeIncome, delayAfterGoals, tightThreshold),
      timeline: [
        { stageLabel: 'Today', balance: cur },
        { stageLabel: 'Immediate Step', balance: delayImmediate },
        { stageLabel: 'Pre-Income Low', balance: delayLowestBeforeIncome },
        { stageLabel: `Income (${incomeDate})`, balance: delayAfterIncome },
        { stageLabel: 'After Goal Reserve', balance: delayAfterGoals },
      ],
    },
    {
      strategyKey: 'cheaper_alternative',
      strategyLabel: '3. Cheaper Alternative',
      purchaseCost: altCost,
      immediateBalanceAfterPurchase: altImmediate,
      lowestBalanceBeforeIncome: altLowestBeforeIncome,
      balanceAfterNextIncome: altAfterIncome,
      remainingAfterGoals: altAfterGoals,
      cashSavedVsSpendNow: altSaved,
      cashflowRisk: classifyRisk(altLowestBeforeIncome, altAfterGoals, tightThreshold),
      timeline: [
        { stageLabel: 'Today', balance: cur },
        { stageLabel: 'Immediate Step', balance: altImmediate },
        { stageLabel: 'Pre-Income Low', balance: altLowestBeforeIncome },
        { stageLabel: `Income (${incomeDate})`, balance: altAfterIncome },
        { stageLabel: 'After Goal Reserve', balance: altAfterGoals },
      ],
    },
  ];

  // Deterministic ranking heuristic (Gemini explains trade-offs around it)
  let deterministicRecommended: 'spend_now' | 'delay_purchase' | 'cheaper_alternative' =
    'cheaper_alternative';
  if (
    spendNowLowestBeforeIncome >= tightThreshold * 1.5 &&
    spendNowAfterGoals >= tightThreshold &&
    altSaved <= 0
  ) {
    deterministicRecommended = 'spend_now';
  } else if (
    altSaved <= 0 ||
    (spendNowLowestBeforeIncome < tightThreshold &&
      delayLowestBeforeIncome >= tightThreshold &&
      altCost >= fullCost * 0.85)
  ) {
    deterministicRecommended =
      delayLowestBeforeIncome > spendNowLowestBeforeIncome ? 'delay_purchase' : 'spend_now';
  } else if (altSaved > 0 && (spendNowAfterGoals < 0 || altAfterGoals > spendNowAfterGoals)) {
    deterministicRecommended = 'cheaper_alternative';
  }

  const fmt = (n: number) => `${formatCurrencyAmount(n, simCurrency)} ${simCurrency}`;
  const assumptions = [
    `All figures computed in ${simCurrency}: balance starts at ${fmt(cur)} and essential expenses (${fmt(essentials)}) occur before ${incomeDate}.`,
    `Expected next income of ${fmt(nextInc)} arrives on ${incomeDate} without delay or deduction variance.`,
    `Financial goal reserve (${fmt(goalReserve)} for "${input.financialGoalName || 'Savings Goal'}") is treated as ring-fenced cash.`,
    'Model uses deterministic minor-unit arithmetic only and excludes unplanned emergencies, tax changes, or FX fluctuations.',
  ];

  return { outcomes, assumptions, deterministicRecommended };
}

export function computeBehaviourFacts(
  transactions: Transaction[],
  baseCurrency = 'NGN',
  usdRates?: Record<string, number> | null
) {
  const completedExpenses = transactions.filter(
    (t) => t.status === 'completed' && t.type === 'expense'
  );
  const completedIncome = transactions.filter(
    (t) => t.status === 'completed' && t.type === 'income'
  );

  const foreignCurrenciesPresent = new Set<string>();
  const unconvertedCurrencies = new Set<string>();
  let fxConversionsApplied = 0;

  const toBase = (t: Transaction): number | null => {
    const code = (t.currency || baseCurrency).toUpperCase();
    if (code === baseCurrency.toUpperCase()) return roundMoney(t.amount);
    foreignCurrenciesPresent.add(code);
    const conv = convertAmount(t.amount, code, baseCurrency, usdRates);
    if (!conv) {
      unconvertedCurrencies.add(code);
      return null;
    }
    fxConversionsApplied += 1;
    return conv.converted;
  };

  let totalSpent = 0;
  let totalIncome = 0;

  for (const t of completedIncome) {
    const val = toBase(t);
    if (val !== null) totalIncome = addMoney(totalIncome, val);
  }

  const byCategory = new Map<string, { total: number; count: number; examples: string[] }>();
  for (const t of completedExpenses) {
    const txCode = (t.currency || baseCurrency).toUpperCase();
    const baseVal = toBase(t);
    if (baseVal === null) continue;
    totalSpent = addMoney(totalSpent, baseVal);
    const entry = byCategory.get(t.category) || { total: 0, count: 0, examples: [] };
    entry.total = addMoney(entry.total, baseVal);
    entry.count += 1;
    const origStr = formatCurrencyAmount(t.amount, txCode);
    const note =
      txCode !== baseCurrency.toUpperCase()
        ? `${t.date} ${t.merchant} (${origStr} ${txCode} ≈ ${formatCurrencyAmount(baseVal, baseCurrency)})`
        : `${t.date} ${t.merchant} (${origStr})`;
    entry.examples.push(note);
    byCategory.set(t.category, entry);
  }

  const majorCategories = Array.from(byCategory.entries())
    .map(([category, info]) => ({
      category,
      totalSpent: roundMoney(info.total),
      sharePercent: totalSpent > 0 ? Math.round((info.total / totalSpent) * 100) : 0,
      transactionCount: info.count,
      evidence: info.examples.slice(0, 3).join('; '),
    }))
    .sort((a, b) => b.totalSpent - a.totalSpent);

  const byMerchantGroup = new Map<string, Transaction[]>();
  for (const t of completedExpenses) {
    const normalized = t.merchant
      .replace(/\b(Weekend|Late Night|Morning|Online)\b/gi, '')
      .trim();
    const list = byMerchantGroup.get(normalized) || [];
    list.push(t);
    byMerchantGroup.set(normalized, list);
  }

  const repeatedCandidates = Array.from(byMerchantGroup.entries())
    .filter(([, list]) => list.length >= 2)
    .map(([merchant, list]) => {
      let baseSum = 0;
      for (const item of list) {
        const val = toBase(item);
        if (val !== null) baseSum = addMoney(baseSum, val);
      }
      return {
        merchant,
        occurrences: list.length,
        totalSpentInBase: roundMoney(baseSum),
        evidenceTransactions: list.map(
          (t) => `${t.date}: ${t.merchant} (${formatCurrencyAmount(t.amount, t.currency || baseCurrency)} ${t.currency || baseCurrency})`
        ),
      };
    });

  const dates = transactions.map((t) => t.date).sort();
  const dateRange = dates.length ? `${dates[0]} to ${dates[dates.length - 1]}` : 'No dates';

  return {
    baseCurrency: baseCurrency.toUpperCase(),
    transactionCount: transactions.length,
    completedExpenseCount: completedExpenses.length,
    dateRange,
    totalIncome: roundMoney(totalIncome),
    totalSpent: roundMoney(totalSpent),
    savingsRatePercent:
      totalIncome > 0 ? Math.max(0, Math.round((subMoney(totalIncome, totalSpent) / totalIncome) * 100)) : 0,
    fxConversionsApplied,
    foreignCurrenciesPresent: Array.from(foreignCurrenciesPresent),
    unconvertedCurrencies: Array.from(unconvertedCurrencies),
    majorCategories,
    repeatedCandidates,
  };
}
