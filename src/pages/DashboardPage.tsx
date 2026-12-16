import { useState } from 'react';
import {
  ArrowRight,
  ArrowUpRight,
  CalendarClock,
  Compass,
  Mic,
  ScanLine,
  Send,
  Sparkles,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import { CategoryBars, CashflowChart } from '../components/charts/SpendingCharts';
import type { BioSpendState, FxStatePayload, PageId } from '../types/finance';
import { convertAmount, getCurrencyMeta } from '../utils/currencies';
import { computeMetrics, formatMoney, formatShortDate } from '../utils/formatters';

interface DashboardPageProps {
  state: BioSpendState;
  fx: FxStatePayload | null;
  onNavigate: (page: PageId) => void;
  onQuickAsk: (prompt: string) => void;
  onRunBehaviourAudit: () => Promise<void>;
  isAnalysingBehaviour: boolean;
}

export function DashboardPage({
  state,
  fx,
  onNavigate,
  onQuickAsk,
  onRunBehaviourAudit,
  isAnalysingBehaviour,
}: DashboardPageProps) {
  const [quickPrompt, setQuickPrompt] = useState('');
  const [auditError, setAuditError] = useState<string | null>(null);
  const metrics = computeMetrics(state, fx);
  const currency = state.profile.currency;
  const currencyMeta = getCurrencyMeta(currency);

  async function handleRunAuditClick() {
    setAuditError(null);
    try {
      await onRunBehaviourAudit();
    } catch (err) {
      setAuditError(err instanceof Error ? err.message : 'Unable to run Behaviour Audit.');
    }
  }

  const recentTransactions = state.transactions
    .filter((t) => t.status === 'completed')
    .slice(0, 6);
  const upcomingExpenses = state.transactions.filter((t) => t.status === 'upcoming');

  const handleQuickSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = quickPrompt.trim();
    if (!trimmed) {
      onNavigate('assistant');
      return;
    }
    onQuickAsk(trimmed);
    setQuickPrompt('');
  };

  const report = state.behaviourReport;

  return (
    <div className="space-y-6">
      {/* Demo & multi-currency disclosure strip */}
      {(metrics.hasDemoData || metrics.hasMixedCurrencies) && (
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-xl bg-white border border-slate-200 text-xs text-slate-600">
          <p>
            {metrics.hasDemoData && (
              <>
                <span className="font-semibold text-[#0A0F1E]">Sample dataset active</span>
                <span className="mx-2 text-slate-300" aria-hidden="true">·</span>
                Showing {metrics.demoCount} demo transactions alongside {metrics.userCount} personal entries in BioSpend AI.
              </>
            )}
            {metrics.hasMixedCurrencies && (
              <>
                {metrics.hasDemoData && <span className="mx-2 text-slate-300" aria-hidden="true">·</span>}
                {fx?.available ? (
                  <span>
                    Base currency <span className="font-mono font-semibold text-[#0A0F1E]">{currency}</span>
                    {' · '}
                    {metrics.fxConvertedCount} foreign-currency record{metrics.fxConvertedCount === 1 ? '' : 's'} converted via live FX ({fx.lastUpdated ? fx.lastUpdated.replace(' +0000', ' UTC') : 'latest'})
                  </span>
                ) : (
                  <span className="text-amber-700">
                    Live FX rates unavailable — totals show {currency} records only ({metrics.unconvertedForeignCurrencies.join(', ')} excluded until rates load).
                  </span>
                )}
              </>
            )}
          </p>
          <button
            onClick={() => onNavigate('settings')}
            className="font-medium text-[#059669] hover:text-[#047857] underline underline-offset-4 whitespace-nowrap shrink-0"
          >
            Currency & data settings
          </button>
        </div>
      )}

      {/* Hero Row: Available Balance + Quick AI Assistant Access */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-stretch">
        {/* Available Balance Deep Navy Card */}
        <section className="xl:col-span-7 rounded-2xl bg-[#0A0F1E] text-white p-6 sm:p-8 flex flex-col justify-between">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <p className="text-xs font-medium text-slate-400">
                Available Balance ({currencyMeta.code}) · {metrics.hasDemoData ? 'Includes sample ledger' : 'Live ledger'}
              </p>
              <div className="mt-2 font-display font-bold text-3xl sm:text-4xl lg:text-[42px] tracking-tight tabular-nums text-white">
                {formatMoney(metrics.availableBalance, currency)}
              </div>
            </div>
            <div className="text-right">
              <p className="text-xs text-slate-400">Net Savings Rate</p>
              <p className="mt-1 font-mono text-lg font-semibold tabular-nums text-[#BEF264]">
                {metrics.savingsRate}%
              </p>
            </div>
          </div>

          {/* Quick AI Assistant Prompt Bar */}
          <form onSubmit={handleQuickSubmit} className="mt-8">
            <label htmlFor="dashboard-quick-ask" className="block text-xs font-medium text-slate-300 mb-2">
              Talk to your money · Understand your spending
            </label>
            <div className="flex items-center gap-2 p-1.5 rounded-xl bg-[#111936] border border-white/10 focus-within:border-[#BEF264]/60 transition-colors">
              <input
                id="dashboard-quick-ask"
                type="text"
                value={quickPrompt}
                onChange={(e) => setQuickPrompt(e.target.value)}
                placeholder={`Ask BioSpend: Where did I overspend in ${currency} this week?`}
                className="flex-1 bg-transparent px-3 py-2 text-sm text-white placeholder:text-slate-400 focus:outline-none min-w-0"
              />
              <button
                type="button"
                onClick={() => onNavigate('voice')}
                className="p-2.5 rounded-lg text-slate-300 hover:text-[#BEF264] hover:bg-white/5 transition-colors shrink-0"
                title="Open Voice Assistant"
                aria-label="Open Voice Assistant"
              >
                <Mic className="w-4 h-4" />
              </button>
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#BEF264] text-[#0A0F1E] text-xs font-semibold hover:bg-[#d2f88a] transition-colors whitespace-nowrap shrink-0"
              >
                <span>Ask AI</span>
                <Send className="w-3.5 h-3.5" />
              </button>
            </div>
          </form>

          {/* Quick multimodal triggers */}
          <div className="mt-4 flex flex-wrap items-center gap-4 text-xs text-slate-300">
            <button
              onClick={() => onNavigate('receipts')}
              className="inline-flex items-center gap-1.5 hover:text-[#BEF264] transition-colors whitespace-nowrap"
            >
              <ScanLine className="w-3.5 h-3.5" />
              <span>Scan receipt</span>
            </button>
            <span className="text-slate-600" aria-hidden="true">·</span>
            <button
              onClick={() => onNavigate('simulator')}
              className="inline-flex items-center gap-1.5 hover:text-[#BEF264] transition-colors whitespace-nowrap"
            >
              <Compass className="w-3.5 h-3.5" />
              <span>Simulate a decision</span>
            </button>
            <span className="text-slate-600" aria-hidden="true">·</span>
            <button
              onClick={() => onNavigate('assistant')}
              className="inline-flex items-center gap-1.5 hover:text-[#BEF264] transition-colors whitespace-nowrap"
            >
              <span>Open full assistant</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </section>

        {/* Income, Expenses & Cashflow Summary Stack */}
        <section className="xl:col-span-5 grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-1 gap-4">
          <div className="rounded-2xl bg-white border border-slate-200 p-5 flex items-center justify-between">
            <div>
              <p className="text-xs font-medium text-slate-500">Recorded Income</p>
              <p className="mt-1.5 font-display font-bold text-2xl text-[#0A0F1E] tabular-nums">
                {formatMoney(metrics.monthlyIncome, currency)}
              </p>
              <p className="mt-1 text-xs text-[#059669] font-medium">
                Goal target {formatMoney(state.profile.monthlyIncome, currency)}/mo
              </p>
            </div>
            <div className="w-10 h-10 rounded-xl bg-emerald-50 text-[#059669] flex items-center justify-center shrink-0">
              <TrendingUp className="w-5 h-5" />
            </div>
          </div>

          <div className="rounded-2xl bg-white border border-slate-200 p-5 flex items-center justify-between">
            <div>
              <p className="text-xs font-medium text-slate-500">Recorded Expenses</p>
              <p className="mt-1.5 font-display font-bold text-2xl text-[#0A0F1E] tabular-nums">
                {formatMoney(metrics.monthlyExpenses, currency)}
              </p>
              <p className="mt-1 text-xs text-slate-500 tabular-nums">
                Net cashflow{' '}
                <span className={metrics.netCashflow >= 0 ? 'text-[#059669] font-medium' : 'text-rose-600 font-medium'}>
                  {metrics.netCashflow >= 0 ? '+' : ''}
                  {formatMoney(metrics.netCashflow, currency)}
                </span>
              </p>
            </div>
            <div className="w-10 h-10 rounded-xl bg-slate-100 text-[#0A0F1E] flex items-center justify-center shrink-0">
              <TrendingDown className="w-5 h-5" />
            </div>
          </div>

          <div className="sm:col-span-2 xl:col-span-1 rounded-2xl bg-white border border-slate-200 p-5 flex items-center justify-between">
            <div>
              <p className="text-xs font-medium text-slate-500">Upcoming Scheduled Bills</p>
              <p className="mt-1.5 font-display font-bold text-2xl text-[#0A0F1E] tabular-nums">
                {formatMoney(metrics.upcomingExpenses, currency)}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                {upcomingExpenses.length} scheduled item{upcomingExpenses.length === 1 ? '' : 's'} ahead
              </p>
            </div>
            <div className="w-10 h-10 rounded-xl bg-slate-100 text-slate-700 flex items-center justify-center shrink-0">
              <CalendarClock className="w-5 h-5" />
            </div>
          </div>
        </section>
      </div>

      {/* Spending Patterns & Category Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-7 rounded-2xl bg-white border border-slate-200 p-6">
          <div className="flex items-center justify-between gap-4 mb-5">
            <div>
              <h2 className="font-display font-semibold text-base text-[#0A0F1E]">
                Income & Expense Cadence
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Hover a period to inspect inflow vs outflow totals
              </p>
            </div>
            <button
              onClick={() => onNavigate('transactions')}
              className="text-xs font-medium text-slate-600 hover:text-[#0A0F1E] inline-flex items-center gap-1 whitespace-nowrap shrink-0"
            >
              <span>Full ledger</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
          <CashflowChart transactions={state.transactions} currency={currency} fx={fx} />
        </section>

        <section className="lg:col-span-5 rounded-2xl bg-white border border-slate-200 p-6">
          <div className="flex items-center justify-between gap-4 mb-5">
            <div>
              <h2 className="font-display font-semibold text-base text-[#0A0F1E]">
                Spending Patterns
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Top categories by share of total outflow
              </p>
            </div>
            <button
              onClick={() => onNavigate('behaviour')}
              className="text-xs font-medium text-[#059669] hover:text-[#047857] inline-flex items-center gap-1 whitespace-nowrap shrink-0"
            >
              <span>Deep audit</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
          <CategoryBars categories={metrics.categoryTotals} currency={currency} />
        </section>
      </div>

      {/* Financial Insights + Recent & Upcoming Lists */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Financial Insights */}
        <section className="lg:col-span-5 rounded-2xl bg-white border border-slate-200 p-6 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between gap-3 mb-4">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-[#10B981]" />
                <h2 className="font-display font-semibold text-base text-[#0A0F1E]">
                  Financial Insights
                </h2>
              </div>
              <button
                onClick={() => void handleRunAuditClick()}
                disabled={isAnalysingBehaviour}
                className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-medium text-[#0A0F1E] hover:bg-slate-50 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
              >
                {isAnalysingBehaviour ? 'Analyzing...' : report ? 'Refresh AI Audit' : 'Run Gemini Audit'}
              </button>
            </div>

            {auditError && (
              <p className="mb-3 text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">
                {auditError}
              </p>
            )}

            {report ? (
              <div className="space-y-4">
                <p className="text-sm text-slate-700 leading-relaxed">{report.executiveSummary}</p>
                <div className="divide-y divide-slate-100 border-t border-slate-100">
                  {report.anomalies.slice(0, 2).map((anom, idx) => (
                    <div key={`${anom.merchant}-${anom.date}-${idx}`} className="py-3">
                      <div className="flex items-center justify-between text-sm font-medium text-[#0A0F1E]">
                        <span>Unusual spend · {anom.merchant}</span>
                        <span className="font-mono tabular-nums text-rose-600">
                          {formatMoney(anom.amount, report.currency || currency)}
                        </span>
                      </div>
                      <p className="text-xs text-slate-500 mt-1">{anom.reason}</p>
                    </div>
                  ))}
                  {report.actionPlan.slice(0, 1).map((act, idx) => (
                    <div key={`${act.title}-${idx}`} className="py-3">
                      <div className="flex items-center justify-between text-sm font-medium text-[#0A0F1E]">
                        <span>{act.title}</span>
                        <span className="font-mono tabular-nums text-[#059669]">
                          Save ~{formatMoney(act.estimatedMonthlySavings, report.currency || currency)}/mo
                        </span>
                      </div>
                      <p className="text-xs text-slate-500 mt-1">{act.steps}</p>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                <p className="text-sm text-slate-600 leading-relaxed">
                  Gemini scans your transaction cadence to detect category spikes, weekend spending drift, and quiet recurring subscriptions.
                </p>
                <div className="divide-y divide-slate-100 border-t border-slate-100 text-sm">
                  <div className="py-3">
                    <p className="font-medium text-[#0A0F1E]">Top expense category</p>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {metrics.categoryTotals[0]
                        ? `${metrics.categoryTotals[0].category} accounts for ${metrics.categoryTotals[0].share}% (${formatMoney(metrics.categoryTotals[0].amount, currency)}) of completed outflows.`
                        : 'Log or import expenses to see category leadership.'}
                    </p>
                  </div>
                  <div className="py-3">
                    <p className="font-medium text-[#0A0F1E]">Monthly savings goal progress</p>
                    <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                      Target {formatMoney(state.profile.monthlySavingsGoal, currency)}/mo · Current net cashflow{' '}
                      {formatMoney(metrics.netCashflow, currency)}.
                    </p>
                  </div>
                </div>
              </div>
            )}
          </div>

          <button
            onClick={() => onNavigate('behaviour')}
            className="mt-5 w-full py-2.5 px-4 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-semibold text-[#0A0F1E] transition-colors flex items-center justify-center gap-2"
          >
            <span>Open Behaviour Detective</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </section>

        {/* Recent Transactions + Upcoming Expenses */}
        <section className="lg:col-span-7 rounded-2xl bg-white border border-slate-200 p-6 space-y-6">
          <div>
            <div className="flex items-center justify-between gap-4 mb-3">
              <h2 className="font-display font-semibold text-base text-[#0A0F1E]">
                Recent Transactions
              </h2>
              <button
                onClick={() => onNavigate('transactions')}
                className="text-xs font-medium text-[#059669] hover:text-[#047857] whitespace-nowrap"
              >
                View all ({state.transactions.length})
              </button>
            </div>
            {recentTransactions.length === 0 ? (
              <p className="text-sm text-slate-500 py-6 text-center">
                No completed transactions yet. Scan a receipt or add one in Transaction History.
              </p>
            ) : (
              <div className="divide-y divide-slate-100">
                {recentTransactions.map((tx) => {
                  const txCurrency = (tx.currency || currency).toUpperCase();
                  const isForeign = txCurrency !== currency;
                  const conv = isForeign && fx?.available
                    ? convertAmount(tx.amount, txCurrency, currency, fx.usdRates)
                    : null;
                  return (
                    <div key={tx.id} className="py-3 flex items-center justify-between gap-4">
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-[#0A0F1E] truncate">{tx.merchant}</p>
                        <p className="text-xs text-slate-500 truncate mt-0.5">
                          {tx.category} · {formatShortDate(tx.date)} · {txCurrency} · {tx.isDemo ? 'Sample' : 'Added'}
                        </p>
                      </div>
                      <div className="text-right shrink-0">
                        <span
                          className={`block text-sm font-mono font-medium tabular-nums ${
                            tx.type === 'income' ? 'text-[#059669]' : 'text-[#0A0F1E]'
                          }`}
                        >
                          {tx.type === 'income' ? '+' : '-'}
                          {formatMoney(tx.amount, txCurrency)}
                        </span>
                        {isForeign && conv && (
                          <span className="block text-[11px] font-mono tabular-nums text-slate-400">
                            ≈ {formatMoney(conv.converted, currency)} {currency}
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="pt-4 border-t border-slate-200">
            <div className="flex items-center justify-between gap-4 mb-3">
              <h3 className="font-display font-semibold text-sm text-[#0A0F1E]">
                Upcoming Expenses
              </h3>
              <span className="text-xs font-mono tabular-nums text-slate-500">
                Total {formatMoney(metrics.upcomingExpenses, currency)}
              </span>
            </div>
            {upcomingExpenses.length === 0 ? (
              <p className="text-xs text-slate-500 py-2">No upcoming scheduled bills.</p>
            ) : (
              <div className="divide-y divide-slate-100">
                {upcomingExpenses.map((bill) => {
                  const billCurrency = (bill.currency || currency).toUpperCase();
                  const isForeign = billCurrency !== currency;
                  const conv = isForeign && fx?.available
                    ? convertAmount(bill.amount, billCurrency, currency, fx.usdRates)
                    : null;
                  return (
                    <div key={bill.id} className="py-2.5 flex items-center justify-between gap-4">
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-slate-800 truncate">{bill.merchant}</p>
                        <p className="text-xs text-slate-500">
                          Due {formatShortDate(bill.date)} · {bill.paymentMethod} · {billCurrency}
                        </p>
                      </div>
                      <div className="text-right shrink-0">
                        <span className="block text-sm font-mono font-medium tabular-nums text-slate-900">
                          {formatMoney(bill.amount, billCurrency)}
                        </span>
                        {isForeign && conv && (
                          <span className="block text-[11px] font-mono tabular-nums text-slate-400">
                            ≈ {formatMoney(conv.converted, currency)} {currency}
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
