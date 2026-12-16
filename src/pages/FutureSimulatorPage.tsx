import { useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Compass,
  Info,
  Loader2,
  Play,
  ShieldAlert,
} from 'lucide-react';
import { ThreeWayComparisonChart } from '../components/charts/SpendingCharts';
import type { FutureSimulation, FutureSimulationInput, FxStatePayload } from '../types/finance';
import { convertAmount, SUPPORTED_CURRENCIES } from '../utils/currencies';
import { formatMoney } from '../utils/formatters';

interface FutureSimulatorPageProps {
  simulations: FutureSimulation[];
  currency: string;
  fx: FxStatePayload | null;
  defaultBalance: number;
  defaultUpcomingBills: number;
  defaultNextIncome: number;
  defaultGoalReserve: number;
  onRunSimulation: (payload: FutureSimulationInput) => Promise<FutureSimulation>;
}

const PRESET_DECISIONS_USD = [
  {
    plannedPurchaseName: 'MacBook Pro Workstation',
    usdCost: 1650,
    cheaperAlternativeName: 'Refurbished M-Series Laptop',
    usdAltCost: 850,
    notes: 'Needed for freelance projects; old laptop still works for basic tasks.',
  },
  {
    plannedPurchaseName: 'Weekend City Flight & Hotel',
    usdCost: 620,
    cheaperAlternativeName: 'Regional Road Trip & Cabin',
    usdAltCost: 240,
    notes: 'Short getaway before year-end.',
  },
  {
    plannedPurchaseName: 'Ergonomic Home Office Setup',
    usdCost: 950,
    cheaperAlternativeName: 'Mid-range Chair + Desk Upgrade',
    usdAltCost: 390,
    notes: 'Improving daily remote work comfort.',
  },
];

const FALLBACK_MULT: Record<string, number> = {
  NGN: 1360,
  USD: 1,
  GBP: 0.78,
  EUR: 0.92,
  CAD: 1.38,
  AUD: 1.52,
  GHS: 14.5,
  KES: 129,
  ZAR: 18,
  INR: 85,
};

function scaleUsdPreset(usd: number, targetCurrency: string, fx: FxStatePayload | null): number {
  const conv = fx?.available ? convertAmount(usd, 'USD', targetCurrency, fx.usdRates) : null;
  const raw = conv ? conv.converted : usd * (FALLBACK_MULT[targetCurrency] || 1);
  if (raw >= 50000) return Math.round(raw / 5000) * 5000;
  if (raw >= 1000) return Math.round(raw / 50) * 50;
  return Math.round(raw);
}

export function FutureSimulatorPage({
  simulations,
  currency,
  fx,
  defaultBalance,
  defaultUpcomingBills,
  defaultNextIncome,
  defaultGoalReserve,
  onRunSimulation,
}: FutureSimulatorPageProps) {
  const [simCurrency, setSimCurrency] = useState(currency);
  const [currentBalance, setCurrentBalance] = useState(String(Math.round(defaultBalance)));
  const [expectedNextIncome, setExpectedNextIncome] = useState(String(Math.round(defaultNextIncome / 2)));
  const [expectedIncomeDate, setExpectedIncomeDate] = useState('2026-12-15');
  const [essentialExpenses, setEssentialExpenses] = useState(
    String(Math.round(Math.max(defaultUpcomingBills, Math.round(defaultNextIncome * 0.15))))
  );
  const [plannedPurchaseName, setPlannedPurchaseName] = useState(
    PRESET_DECISIONS_USD[0].plannedPurchaseName
  );
  const [plannedPurchaseCost, setPlannedPurchaseCost] = useState(
    String(scaleUsdPreset(PRESET_DECISIONS_USD[0].usdCost, currency, fx))
  );
  const [cheaperAlternativeName, setCheaperAlternativeName] = useState(
    PRESET_DECISIONS_USD[0].cheaperAlternativeName
  );
  const [cheaperAlternativeCost, setCheaperAlternativeCost] = useState(
    String(scaleUsdPreset(PRESET_DECISIONS_USD[0].usdAltCost, currency, fx))
  );
  const [financialGoalName, setFinancialGoalName] = useState('Monthly Savings & Emergency Buffer');
  const [financialGoalReserve, setFinancialGoalReserve] = useState(String(Math.round(defaultGoalReserve)));
  const [notes, setNotes] = useState(PRESET_DECISIONS_USD[0].notes);

  const [activeResult, setActiveResult] = useState<FutureSimulation | null>(simulations[0] || null);
  const [isSimulating, setIsSimulating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function applyPreset(p: (typeof PRESET_DECISIONS_USD)[number], targetCur = simCurrency) {
    setPlannedPurchaseName(p.plannedPurchaseName);
    setPlannedPurchaseCost(String(scaleUsdPreset(p.usdCost, targetCur, fx)));
    setCheaperAlternativeName(p.cheaperAlternativeName);
    setCheaperAlternativeCost(String(scaleUsdPreset(p.usdAltCost, targetCur, fx)));
    setNotes(p.notes);
  }

  function handleScenarioCurrencyChange(nextCur: string) {
    const prevCur = simCurrency;
    setSimCurrency(nextCur);
    if (fx?.available && fx.usdRates && prevCur !== nextCur) {
      const convertStr = (valStr: string) => {
        const num = Number(valStr);
        if (!Number.isFinite(num) || num <= 0) return valStr;
        const conv = convertAmount(num, prevCur, nextCur, fx.usdRates);
        return conv ? String(Math.round(conv.converted)) : valStr;
      };
      setCurrentBalance(convertStr);
      setExpectedNextIncome(convertStr);
      setEssentialExpenses(convertStr);
      setPlannedPurchaseCost(convertStr);
      setCheaperAlternativeCost(convertStr);
      setFinancialGoalReserve(convertStr);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!plannedPurchaseName.trim() || isSimulating) return;
    setError(null);
    setIsSimulating(true);
    try {
      const result = await onRunSimulation({
        currency: simCurrency,
        currentBalance: Number(currentBalance) || 0,
        expectedNextIncome: Number(expectedNextIncome) || 0,
        expectedIncomeDate,
        essentialExpenses: Number(essentialExpenses) || 0,
        plannedPurchaseName: plannedPurchaseName.trim(),
        plannedPurchaseCost: Number(plannedPurchaseCost) || 0,
        cheaperAlternativeName: cheaperAlternativeName.trim(),
        cheaperAlternativeCost: Number(cheaperAlternativeCost) || 0,
        financialGoalName: financialGoalName.trim(),
        financialGoalReserve: Number(financialGoalReserve) || 0,
        notes: notes.trim(),
      });
      setActiveResult(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Simulation failed.');
    } finally {
      setIsSimulating(false);
    }
  }

  const activeCurrency = activeResult?.currency || activeResult?.input.currency || simCurrency;

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Left: Decision Inputs */}
        <section className="xl:col-span-5 rounded-2xl bg-white border border-slate-200 p-6 space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="font-display font-semibold text-base text-[#0A0F1E]">
                Future Me 3-Path Simulator
              </h2>
              <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                Deterministic cash math calculates Spend Now vs Delay vs Cheaper Alternative in {simCurrency}, then Gemini reasons about your goals and trade-offs.
              </p>
            </div>
            <select
              value={simCurrency}
              onChange={(e) => handleScenarioCurrencyChange(e.target.value)}
              aria-label="Simulation currency"
              className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-mono font-semibold text-[#0A0F1E] shrink-0"
            >
              {SUPPORTED_CURRENCIES.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.code} ({c.symbol})
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1.5">
            <p className="text-xs font-medium text-slate-500">Quick scenarios</p>
            <div className="flex flex-wrap gap-2">
              {PRESET_DECISIONS_USD.map((p) => (
                <button
                  key={p.plannedPurchaseName}
                  type="button"
                  onClick={() => applyPreset(p)}
                  className={`px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors ${
                    plannedPurchaseName === p.plannedPurchaseName
                      ? 'border-[#0A0F1E] bg-[#0A0F1E] text-white'
                      : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  {p.plannedPurchaseName}
                </button>
              ))}
            </div>
          </div>

          <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4 pt-2 border-t border-slate-100">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Current Available Balance ({simCurrency})
                </label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  required
                  value={currentBalance}
                  onChange={(e) => setCurrentBalance(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm font-mono tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Essential Expenses Before Income ({simCurrency})
                </label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  required
                  value={essentialExpenses}
                  onChange={(e) => setEssentialExpenses(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm font-mono tabular-nums"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Expected Next Income ({simCurrency})
                </label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  required
                  value={expectedNextIncome}
                  onChange={(e) => setExpectedNextIncome(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm font-mono tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Expected Income Date
                </label>
                <input
                  type="date"
                  required
                  value={expectedIncomeDate}
                  onChange={(e) => setExpectedIncomeDate(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm font-mono"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-slate-100">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Planned Purchase
                </label>
                <input
                  type="text"
                  required
                  value={plannedPurchaseName}
                  onChange={(e) => setPlannedPurchaseName(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Full Price ({simCurrency})
                </label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  required
                  value={plannedPurchaseCost}
                  onChange={(e) => setPlannedPurchaseCost(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm font-mono tabular-nums"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Cheaper Alternative
                </label>
                <input
                  type="text"
                  value={cheaperAlternativeName}
                  onChange={(e) => setCheaperAlternativeName(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Alternative Cost ({simCurrency})
                </label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={cheaperAlternativeCost}
                  onChange={(e) => setCheaperAlternativeCost(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm font-mono tabular-nums"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-slate-100">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Financial Goal Priority
                </label>
                <input
                  type="text"
                  value={financialGoalName}
                  onChange={(e) => setFinancialGoalName(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Goal Reserve Target ({simCurrency})
                </label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={financialGoalReserve}
                  onChange={(e) => setFinancialGoalReserve(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm font-mono tabular-nums"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Priority Context / Notes
              </label>
              <textarea
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm"
              />
            </div>

            {error && (
              <p className="text-xs text-rose-600 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">
                {error}
              </p>
            )}

            <button
              type="submit"
              disabled={isSimulating}
              className="w-full py-3 px-5 rounded-xl bg-[#0A0F1E] text-white text-sm font-semibold hover:bg-[#111936] disabled:opacity-50 transition-colors flex items-center justify-center gap-2 min-h-[46px]"
            >
              {isSimulating ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin text-[#BEF264]" />
                  <span>Calculating & Interpreting Trade-Offs...</span>
                </>
              ) : (
                <>
                  <Play className="w-4 h-4 text-[#BEF264]" />
                  <span>Compare All 3 Options</span>
                </>
              )}
            </button>
          </form>
        </section>

        {/* Right: Deterministic 3-Way Comparison + Gemini Trade-off Analysis */}
        <section className="xl:col-span-7 space-y-6">
          {activeResult ? (
            <div className="space-y-6">
              {/* 3 Deterministic Strategy Cards */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {activeResult.outcomes.map((o) => {
                  const isRec = activeResult.recommendedStrategy === o.strategyKey;
                  return (
                    <div
                      key={o.strategyKey}
                      className={`rounded-2xl p-5 border ${
                        isRec
                          ? 'bg-[#0A0F1E] text-white border-[#0A0F1E]'
                          : 'bg-white text-[#0A0F1E] border-slate-200'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className={`text-xs font-semibold ${isRec ? 'text-[#BEF264]' : 'text-slate-500'}`}>
                          {o.strategyLabel}
                        </span>
                        <span
                          className={`text-[11px] font-medium inline-flex items-center gap-1 ${
                            o.cashflowRisk === 'Comfortable'
                              ? isRec
                                ? 'text-[#BEF264]'
                                : 'text-[#059669]'
                              : o.cashflowRisk === 'Tight'
                                ? 'text-amber-500'
                                : 'text-rose-500'
                          }`}
                        >
                          {o.cashflowRisk === 'Comfortable' ? (
                            <CheckCircle2 className="w-3.5 h-3.5" />
                          ) : o.cashflowRisk === 'Tight' ? (
                            <AlertCircle className="w-3.5 h-3.5" />
                          ) : (
                            <ShieldAlert className="w-3.5 h-3.5" />
                          )}
                          <span>{o.cashflowRisk}</span>
                        </span>
                      </div>

                      <p className="mt-2 font-display font-bold text-2xl tabular-nums">
                        {formatMoney(o.balanceAfterNextIncome, activeCurrency)}
                      </p>
                      <p className={`text-[11px] mt-0.5 ${isRec ? 'text-slate-400' : 'text-slate-500'}`}>
                        Balance after next income ({activeCurrency})
                      </p>

                      <div
                        className={`mt-4 pt-3 border-t space-y-1.5 text-xs font-mono tabular-nums ${
                          isRec ? 'border-white/10 text-slate-300' : 'border-slate-100 text-slate-600'
                        }`}
                      >
                        <div className="flex justify-between">
                          <span>Pre-income low:</span>
                          <span className={o.lowestBalanceBeforeIncome < 0 ? 'text-rose-500 font-semibold' : ''}>
                            {formatMoney(o.lowestBalanceBeforeIncome, activeCurrency)}
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span>After goal reserve:</span>
                          <span>{formatMoney(o.remainingAfterGoals, activeCurrency)}</span>
                        </div>
                        <div className="flex justify-between">
                          <span>Cash saved:</span>
                          <span className={o.cashSavedVsSpendNow > 0 ? 'text-[#10B981] font-semibold' : ''}>
                            {formatMoney(o.cashSavedVsSpendNow, activeCurrency)}
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Trajectory Chart */}
              <div className="rounded-2xl bg-white border border-slate-200 p-6 space-y-4">
                <h3 className="font-display font-semibold text-base text-[#0A0F1E]">
                  Deterministic Cashflow Trajectory ({activeResult.input.plannedPurchaseName} · {activeCurrency})
                </h3>
                <ThreeWayComparisonChart outcomes={activeResult.outcomes} currency={activeCurrency} />
              </div>

              {/* Gemini Priority Interpretation & Trade-Offs */}
              <div className="rounded-2xl bg-white border border-slate-200 p-6 space-y-5">
                <div>
                  <p className="text-xs font-semibold text-[#059669]">
                    Gemini Priority & Trade-Off Reasoning
                  </p>
                  <p className="text-sm text-[#0A0F1E] mt-2 leading-relaxed whitespace-pre-line">
                    {activeResult.geminiInterpretation}
                  </p>
                </div>

                {activeResult.tradeOffs.length > 0 && (
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-4 border-t border-slate-100">
                    {activeResult.tradeOffs.map((t) => (
                      <div key={t.strategyLabel} className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                        <p className="text-xs font-semibold text-[#0A0F1E]">{t.strategyLabel}</p>
                        <p className="text-xs text-[#059669] leading-relaxed">
                          <span className="font-semibold">Pros:</span> {t.pros}
                        </p>
                        <p className="text-xs text-slate-600 leading-relaxed">
                          <span className="font-semibold text-[#0A0F1E]">Cons:</span> {t.cons}
                        </p>
                      </div>
                    ))}
                  </div>
                )}

                {/* Visible Assumptions & Uncertainty Notice */}
                <div className="pt-4 border-t border-slate-100 space-y-2">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-[#0A0F1E]">
                    <Info className="w-4 h-4 text-slate-500" />
                    <span>Visible Assumptions & Uncertainty</span>
                  </div>
                  <ul className="space-y-1 text-xs text-slate-600 list-disc pl-4">
                    {activeResult.assumptions.map((a, i) => (
                      <li key={i}>{a}</li>
                    ))}
                  </ul>
                  <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2 mt-2">
                    {activeResult.uncertaintyNotice}
                  </p>
                </div>
              </div>
            </div>
          ) : (
            <div className="rounded-2xl bg-white border border-slate-200 p-10 text-center">
              <div className="w-12 h-12 rounded-xl bg-slate-100 text-[#0A0F1E] flex items-center justify-center mx-auto">
                <Compass className="w-6 h-6" />
              </div>
              <h3 className="font-display font-semibold text-lg text-[#0A0F1E] mt-4">
                Compare Spending Now, Delaying, or Choosing an Alternative
              </h3>
              <p className="text-sm text-slate-500 mt-2 max-w-md mx-auto leading-relaxed">
                Enter your balance, upcoming income, essential bills, planned purchase, and goal reserve on the left to compute exact deterministic outcomes and Gemini trade-off reasoning.
              </p>
            </div>
          )}

          {simulations.length > 0 && (
            <div className="rounded-2xl bg-white border border-slate-200 p-5">
              <p className="text-xs font-semibold text-slate-500 mb-3">
                Previous Comparisons ({simulations.length})
              </p>
              <div className="flex flex-wrap gap-2">
                {simulations.map((s) => {
                  const sCur = s.currency || s.input.currency || currency;
                  return (
                    <button
                      key={s.id}
                      onClick={() => setActiveResult(s)}
                      className={`px-3 py-2 rounded-lg border text-xs font-medium transition-colors ${
                        activeResult?.id === s.id
                          ? 'border-[#0A0F1E] bg-slate-100 text-[#0A0F1E]'
                          : 'border-slate-200 hover:border-slate-300 text-slate-600'
                      }`}
                    >
                      {s.input.plannedPurchaseName} ({formatMoney(s.input.plannedPurchaseCost, sCur)} {sCur})
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
