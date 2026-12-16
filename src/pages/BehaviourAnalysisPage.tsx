import { useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Compass,
  Info,
  Loader2,
  MessageSquareText,
  RefreshCw,
  Repeat,
  TrendingUp,
} from 'lucide-react';
import type { BehaviourReport, PageId } from '../types/finance';
import { formatMoney, formatShortDate } from '../utils/formatters';

interface BehaviourAnalysisPageProps {
  report: BehaviourReport | null;
  currency: string;
  transactionCount: number;
  hasDemoData: boolean;
  isAnalysing: boolean;
  onRunAudit: () => Promise<void>;
  onAskAboutInsight: (prompt: string) => void;
  onNavigate: (page: PageId) => void;
}

export function BehaviourAnalysisPage({
  report,
  currency,
  transactionCount,
  hasDemoData,
  isAnalysing,
  onRunAudit,
  onAskAboutInsight,
  onNavigate,
}: BehaviourAnalysisPageProps) {
  const [error, setError] = useState<string | null>(null);
  const reportCurrency = report?.currency || currency;

  async function handleRun() {
    setError(null);
    try {
      await onRunAudit();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to run Behaviour Analysis.');
    }
  }

  return (
    <div className="space-y-6">
      {/* Header Control Card */}
      <section className="rounded-2xl bg-[#0A0F1E] text-white p-6 sm:p-8 flex flex-col md:flex-row md:items-center justify-between gap-6">
        <div className="max-w-2xl">
          <p className="text-xs font-medium text-[#BEF264]">
            Financial Behaviour Detective · {transactionCount} transactions{' '}
            {hasDemoData ? '(includes sample dataset)' : '(live ledger)'}
          </p>
          <h2 className="font-display font-bold text-2xl sm:text-3xl mt-1.5 text-white">
            Evidence-backed spending trends, habits, and anomalies
          </h2>
          <p className="text-sm text-slate-300 mt-2 leading-relaxed">
            Gemini inspects your supplied transactions to uncover spending trends, repeated purchases, unusual spikes, behaviour shifts, major categories, and saving opportunities—citing exact transaction evidence and explaining uncertainty honestly.
          </p>
        </div>

        <button
          onClick={() => void handleRun()}
          disabled={isAnalysing || transactionCount === 0}
          className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-[#BEF264] text-[#0A0F1E] text-sm font-semibold hover:bg-[#d2f88a] disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 min-h-[46px]"
        >
          {isAnalysing ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>Auditing Transactions...</span>
            </>
          ) : (
            <>
              <RefreshCw className="w-4 h-4" />
              <span>{report ? 'Re-Run Gemini Audit' : 'Run Gemini Behaviour Audit'}</span>
            </>
          )}
        </button>
      </section>

      {error && (
        <div className="px-4 py-3 rounded-xl bg-rose-50 border border-rose-200 text-sm text-rose-700">
          {error}
        </div>
      )}

      {!report && !isAnalysing && (
        <section className="rounded-2xl bg-white border border-slate-200 p-10 text-center max-w-2xl mx-auto">
          <div className="w-12 h-12 rounded-xl bg-slate-100 text-[#0A0F1E] flex items-center justify-center mx-auto">
            <Activity className="w-6 h-6" />
          </div>
          <h3 className="font-display font-semibold text-lg text-[#0A0F1E] mt-4">
            Ready to analyze your financial behaviour
          </h3>
          <p className="text-sm text-slate-500 mt-2 leading-relaxed">
            Click “Run Gemini Behaviour Audit” above to examine your {transactionCount} transactions with transparent evidence and uncertainty notes.
          </p>
          <button
            onClick={() => void handleRun()}
            disabled={transactionCount === 0}
            className="mt-6 inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#0A0F1E] text-white text-sm font-medium hover:bg-[#111936] disabled:opacity-40"
          >
            <span>Start Audit</span>
            <ArrowRight className="w-4 h-4 text-[#BEF264]" />
          </button>
        </section>
      )}

      {report && (
        <div className="space-y-6">
          {/* Executive Summary + Data Coverage Uncertainty Disclosure */}
          <section className="rounded-2xl bg-white border border-slate-200 p-6 space-y-4">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
              <div className="space-y-1.5 max-w-3xl">
                <p className="text-xs text-slate-500">
                  Detective Summary ({reportCurrency}) · Generated {formatShortDate(report.generatedAt.slice(0, 10))}
                  {report.currency && report.currency !== currency ? (
                    <span className="ml-2 text-amber-700 font-medium">
                      · Generated in {report.currency} (re-run audit to refresh in {currency})
                    </span>
                  ) : null}
                </p>
                <p className="text-base text-[#0A0F1E] leading-relaxed font-medium">
                  {report.executiveSummary}
                </p>
              </div>
              <div className="shrink-0 md:text-right border-t md:border-t-0 md:border-l border-slate-200 pt-4 md:pt-0 md:pl-6">
                <p className="text-xs text-slate-500">Observed Savings Rate</p>
                <p className="font-display font-bold text-3xl text-[#059669] tabular-nums mt-0.5">
                  {report.savingsRatePercent}%
                </p>
              </div>
            </div>

            <div className="flex items-start gap-2.5 px-4 py-3 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-600">
              <Info className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" />
              <p>
                <span className="font-semibold text-[#0A0F1E]">Data scope & uncertainty:</span>{' '}
                {report.dataCoverageNote}
              </p>
            </div>
          </section>

          {/* Major Expense Categories */}
          {report.majorCategories && report.majorCategories.length > 0 && (
            <section className="rounded-2xl bg-white border border-slate-200 p-6">
              <h3 className="font-display font-semibold text-base text-[#0A0F1E] mb-4">
                Major Expense Categories (Deterministic Breakdown · {reportCurrency})
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {report.majorCategories.map((cat) => (
                  <div key={cat.category} className="p-4 rounded-xl bg-slate-50 border border-slate-200">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-[#0A0F1E]">{cat.category}</span>
                      <span className="text-sm font-mono font-bold tabular-nums text-[#0A0F1E]">
                        {formatMoney(cat.totalSpent, reportCurrency)}
                      </span>
                    </div>
                    <p className="text-xs text-[#059669] font-mono tabular-nums mt-1">
                      {cat.sharePercent}% of spending · {cat.transactionCount} transaction
                      {cat.transactionCount === 1 ? '' : 's'}
                    </p>
                    <p className="text-xs text-slate-500 mt-2 leading-relaxed">
                      Evidence: {cat.evidence}
                    </p>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Spending Trends + Unusual Spending Patterns */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <section className="lg:col-span-7 rounded-2xl bg-white border border-slate-200 p-6">
              <h3 className="font-display font-semibold text-base text-[#0A0F1E] mb-4">
                Spending Trends (With Evidence & Confidence)
              </h3>
              <div className="divide-y divide-slate-100">
                {report.patterns.map((p) => (
                  <div key={p.title} className="py-4 first:pt-0 last:pb-0 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-sm text-[#0A0F1E]">{p.title}</span>
                      <span className="text-xs font-mono tabular-nums text-slate-700">
                        {formatMoney(p.monthlyImpact, reportCurrency)}/mo · {p.trend} · {p.confidence} confidence
                      </span>
                    </div>
                    <p className="text-sm text-slate-700 leading-relaxed">{p.explanation}</p>
                    {p.evidenceTransactions && p.evidenceTransactions.length > 0 && (
                      <p className="text-xs text-slate-500">
                        <span className="font-medium text-slate-700">Evidence:</span>{' '}
                        {p.evidenceTransactions.join(' · ')}
                      </p>
                    )}
                    <p className="text-xs text-amber-700 bg-amber-50/70 border border-amber-200/70 rounded-lg px-3 py-1.5">
                      Uncertainty note: {p.uncertaintyNote}
                    </p>
                  </div>
                ))}
              </div>
            </section>

            <section className="lg:col-span-5 rounded-2xl bg-white border border-slate-200 p-6">
              <div className="flex items-center gap-2 mb-4">
                <AlertTriangle className="w-4 h-4 text-amber-600" />
                <h3 className="font-display font-semibold text-base text-[#0A0F1E]">
                  Unusual Spending Patterns
                </h3>
              </div>
              {report.anomalies.length === 0 ? (
                <p className="text-sm text-slate-500 py-4">No unusual spikes detected.</p>
              ) : (
                <div className="divide-y divide-slate-100">
                  {report.anomalies.map((a) => (
                    <div key={a.merchant + a.date} className="py-4 first:pt-0 last:pb-0 space-y-1.5">
                      <div className="flex items-center justify-between gap-3">
                        <span className="text-sm font-semibold text-[#0A0F1E]">{a.merchant}</span>
                        <span className="text-sm font-mono font-semibold tabular-nums text-rose-600">
                          {formatMoney(a.amount, reportCurrency)}
                        </span>
                      </div>
                      <p className="text-xs text-slate-500">
                        {a.date ? formatShortDate(a.date) : 'Observed date'} ·{' '}
                        {a.severity === 'high' ? 'High variance' : 'Notable variance'}
                      </p>
                      <p className="text-sm text-slate-700 leading-relaxed">{a.reason}</p>
                      {a.evidence && (
                        <p className="text-xs text-slate-500">Evidence: {a.evidence}</p>
                      )}
                      <p className="text-xs text-slate-500 italic">{a.uncertaintyNote}</p>
                      <button
                        onClick={() =>
                          onAskAboutInsight(
                            `Explain how the ${formatMoney(a.amount, reportCurrency)} ${reportCurrency} expense at ${a.merchant} affects my goals and what options I have.`
                          )
                        }
                        className="pt-1 inline-flex items-center gap-1.5 text-xs font-medium text-[#059669] hover:text-[#047857]"
                      >
                        <MessageSquareText className="w-3.5 h-3.5" />
                        <span>Discuss with BioSpend</span>
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>

          {/* Changes in Behaviour + Repeated Purchases */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <section className="lg:col-span-6 rounded-2xl bg-white border border-slate-200 p-6">
              <div className="flex items-center gap-2 mb-4">
                <TrendingUp className="w-4 h-4 text-[#059669]" />
                <h3 className="font-display font-semibold text-base text-[#0A0F1E]">
                  Changes in Spending Behaviour
                </h3>
              </div>
              {(!report.behaviourChanges || report.behaviourChanges.length === 0) ? (
                <p className="text-sm text-slate-500">
                  More weeks of history are needed to confirm behaviour shifts.
                </p>
              ) : (
                <div className="divide-y divide-slate-100">
                  {report.behaviourChanges.map((chg) => (
                    <div key={chg.title} className="py-3.5 first:pt-0 last:pb-0 space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-semibold text-[#0A0F1E]">{chg.title}</span>
                        <span className="text-xs font-mono text-slate-500">
                          {chg.periodComparison} · {chg.direction}
                        </span>
                      </div>
                      <p className="text-sm text-slate-700 leading-relaxed">{chg.explanation}</p>
                      <p className="text-xs text-slate-500">Evidence: {chg.evidence}</p>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className="lg:col-span-6 rounded-2xl bg-white border border-slate-200 p-6">
              <div className="flex items-center gap-2 mb-4">
                <Repeat className="w-4 h-4 text-[#0A0F1E]" />
                <h3 className="font-display font-semibold text-base text-[#0A0F1E]">
                  Repeated Purchases & Recurring Costs
                </h3>
              </div>
              {(!report.repeatedPurchases || report.repeatedPurchases.length === 0) ? (
                <p className="text-sm text-slate-500">No repeated merchants detected yet.</p>
              ) : (
                <div className="divide-y divide-slate-100">
                  {report.repeatedPurchases.map((rep) => (
                    <div key={rep.merchant} className="py-3.5 first:pt-0 last:pb-0 space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-semibold text-[#0A0F1E]">
                          {rep.merchant} ({rep.occurrences}x)
                        </span>
                        <span className="text-xs font-mono tabular-nums text-slate-700">
                          {formatMoney(rep.totalSpent, reportCurrency)} · ~{formatMoney(rep.estimatedAnnualCost, reportCurrency)}/yr
                        </span>
                      </div>
                      <p className="text-xs text-slate-600">{rep.suggestion}</p>
                      {rep.evidenceTransactions && rep.evidenceTransactions.length > 0 && (
                        <p className="text-xs text-slate-400">
                          Evidence: {rep.evidenceTransactions.join(' · ')}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>

          {/* Opportunities to Save */}
          <section className="rounded-2xl bg-white border border-slate-200 p-6">
            <div className="flex items-center justify-between gap-4 mb-4">
              <h3 className="font-display font-semibold text-base text-[#0A0F1E]">
                Potential Opportunities to Save
              </h3>
              <button
                onClick={() => onNavigate('simulator')}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-[#059669] hover:text-[#047857]"
              >
                <Compass className="w-3.5 h-3.5" />
                <span>Test trade-offs in Future Me</span>
              </button>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {report.actionPlan.map((act, idx) => (
                <div
                  key={act.title}
                  className="p-4 rounded-xl bg-slate-50 border border-slate-200 flex flex-col justify-between"
                >
                  <div>
                    <p className="text-xs text-slate-500">
                      0{idx + 1}. {act.difficulty}
                    </p>
                    <h4 className="font-display font-semibold text-sm text-[#0A0F1E] mt-1">
                      {act.title}
                    </h4>
                    <p className="text-xs text-slate-600 mt-2 leading-relaxed">{act.steps}</p>
                    {act.evidenceBasis && (
                      <p className="text-[11px] text-slate-400 mt-2">Basis: {act.evidenceBasis}</p>
                    )}
                  </div>
                  <p className="mt-4 pt-3 border-t border-slate-200 text-xs font-mono font-semibold tabular-nums text-[#059669]">
                    Est. savings ~{formatMoney(act.estimatedMonthlySavings, reportCurrency)}/mo
                  </p>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
