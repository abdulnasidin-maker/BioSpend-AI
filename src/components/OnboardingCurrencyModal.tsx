import { useState } from 'react';
import { ArrowLeft, ArrowRight, Check, Globe, Loader2, Sparkles } from 'lucide-react';
import type {
  CurrencyCode,
  FxStatePayload,
  IncomePattern,
  UserProfile,
} from '../types/finance';
import {
  convertAmount,
  formatCurrencyAmount,
  SUPPORTED_CURRENCIES,
} from '../utils/currencies';

interface OnboardingCurrencyModalProps {
  profile: UserProfile;
  fx: FxStatePayload | null;
  hasUserTransactions: boolean;
  onComplete: (updates: Partial<UserProfile> & { startCleanWorkspace?: boolean }) => Promise<void>;
}

const COUNTRIES = [
  'Nigeria',
  'United Kingdom',
  'United States',
  'Canada',
  'Ghana',
  'Kenya',
  'South Africa',
  'India',
  'Germany',
  'France',
  'Australia',
  'Other',
];

const INCOME_PATTERNS: Array<{ id: IncomePattern; label: string; hint: string }> = [
  { id: 'monthly_salary', label: 'Monthly Salary', hint: 'Consistent end-of-month or fixed monthly paycheck' },
  { id: 'biweekly_weekly', label: 'Bi-weekly / Weekly', hint: 'Paid every 1–2 weeks' },
  { id: 'freelance_variable', label: 'Freelance / Variable', hint: 'Project-based or irregular client inflows' },
  { id: 'business_owner', label: 'Business Owner', hint: 'Mixed merchant payouts and operating drawdowns' },
  { id: 'student_mixed', label: 'Student / Mixed Support', hint: 'Allowances, stipends, or part-time earnings' },
];

const GOAL_CHIPS = [
  'Build an emergency fund',
  'Reduce impulse & dining spend',
  'Track foreign-currency subscriptions',
  'Save for housing or equipment',
  'Pay down recurring obligations',
];

export function OnboardingCurrencyModal({
  profile,
  fx,
  hasUserTransactions,
  onComplete,
}: OnboardingCurrencyModalProps) {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [fullName, setFullName] = useState(profile.name || '');
  const [country, setCountry] = useState(profile.country || 'Nigeria');
  const [selectedCurrency, setSelectedCurrency] = useState<CurrencyCode>(profile.currency || 'NGN');
  const [scaleTargets, setScaleTargets] = useState(true);

  const [incomePattern, setIncomePattern] = useState<IncomePattern>(
    profile.incomePattern || 'monthly_salary'
  );
  const [financialFocus, setFinancialFocus] = useState(profile.financialFocus || GOAL_CHIPS[0]);
  const [monthlyIncome, setMonthlyIncome] = useState(String(profile.monthlyIncome || ''));
  const [monthlyExpenseEstimate, setMonthlyExpenseEstimate] = useState(
    String(profile.monthlyExpenseEstimate || '')
  );
  const [monthlySavingsGoal, setMonthlySavingsGoal] = useState(
    String(profile.monthlySavingsGoal || '')
  );

  const [workspaceMode, setWorkspaceMode] = useState<'sample' | 'clean'>('sample');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isSwitchingFromInitial = selectedCurrency !== profile.currency;
  const fxAvailable = Boolean(fx?.available && fx.usdRates);
  const previewConv =
    isSwitchingFromInitial && fxAvailable
      ? convertAmount(profile.startingBalance, profile.currency, selectedCurrency, fx?.usdRates)
      : null;

  function applyCurrencySelection(code: CurrencyCode) {
    const prev = selectedCurrency;
    setSelectedCurrency(code);
    if (fx?.available && fx.usdRates && prev !== code) {
      const inc = Number(monthlyIncome);
      const exp = Number(monthlyExpenseEstimate);
      const sav = Number(monthlySavingsGoal);
      if (inc > 0) {
        const c = convertAmount(inc, prev, code, fx.usdRates);
        if (c) setMonthlyIncome(String(c.converted));
      }
      if (exp > 0) {
        const c = convertAmount(exp, prev, code, fx.usdRates);
        if (c) setMonthlyExpenseEstimate(String(c.converted));
      }
      if (sav > 0) {
        const c = convertAmount(sav, prev, code, fx.usdRates);
        if (c) setMonthlySavingsGoal(String(c.converted));
      }
    }
  }

  async function handleFinish() {
    if (busy) return;
    if (!fullName.trim()) {
      setStep(1);
      setError('Enter your full name to continue.');
      return;
    }
    setError(null);
    setBusy(true);
    try {
      const updates: Partial<UserProfile> & { startCleanWorkspace?: boolean } = {
        name: fullName.trim(),
        country,
        currency: selectedCurrency,
        incomePattern,
        financialFocus: financialFocus.trim() || GOAL_CHIPS[0],
        monthlyIncome: Number(monthlyIncome) > 0 ? Number(monthlyIncome) : profile.monthlyIncome,
        monthlyExpenseEstimate:
          Number(monthlyExpenseEstimate) >= 0 ? Number(monthlyExpenseEstimate) : 0,
        monthlySavingsGoal:
          Number(monthlySavingsGoal) >= 0 ? Number(monthlySavingsGoal) : profile.monthlySavingsGoal,
        onboardingCompleted: true,
        startCleanWorkspace: workspaceMode === 'clean',
      };

      if (workspaceMode === 'clean') {
        updates.startingBalance = 0;
      } else if (
        isSwitchingFromInitial &&
        !hasUserTransactions &&
        scaleTargets &&
        fxAvailable &&
        fx?.usdRates
      ) {
        const bal = convertAmount(
          profile.startingBalance,
          profile.currency,
          selectedCurrency,
          fx.usdRates
        );
        if (bal) updates.startingBalance = bal.converted;
      }

      await onComplete(updates);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save onboarding preferences.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-[#0A0F1E]/75 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="onboarding-title"
    >
      <div className="w-full max-w-2xl rounded-2xl bg-white border border-slate-200 shadow-2xl overflow-hidden my-auto">
        <div className="bg-[#0A0F1E] text-white px-6 py-6 sm:px-8">
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <span className="flex items-center justify-center w-9 h-9 rounded-xl bg-[#BEF264] text-[#0A0F1E] shrink-0">
                <svg viewBox="0 0 24 24" className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2.2">
                  <path d="M19 4C11 4 6 9 6 17C14 17 19 12 19 4Z" strokeLinecap="round" strokeLinejoin="round" />
                  <path d="M5 19C8 15 11.5 12.5 15.5 9.5" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </span>
              <div>
                <p className="font-display font-bold text-lg tracking-tight text-white">BioSpend AI Setup</p>
                <p className="text-xs text-[#BEF264]">Step {step} of 3 · Personalize your workspace</p>
              </div>
            </div>
            <div className="flex items-center gap-1.5">
              {[1, 2, 3].map((n) => (
                <span
                  key={n}
                  className={`h-1.5 w-7 rounded-full transition-colors ${
                    n <= step ? 'bg-[#BEF264]' : 'bg-white/20'
                  }`}
                />
              ))}
            </div>
          </div>

          <h2 id="onboarding-title" className="font-display font-bold text-xl sm:text-2xl text-white mt-5">
            {step === 1 && 'Confirm your profile & preferred currency'}
            {step === 2 && 'Set your financial goals & income pattern'}
            {step === 3 && 'Choose how to initialize your ledger'}
          </h2>
        </div>

        <div className="p-6 sm:p-8 space-y-5">
          {step === 1 && (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">Full Name</label>
                  <input
                    type="text"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm text-[#0A0F1E]"
                    placeholder="Your full name"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">Country of Residence</label>
                  <select
                    value={country}
                    onChange={(e) => setCountry(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm bg-white text-[#0A0F1E]"
                  >
                    {COUNTRIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 mb-2">
                  Preferred Base Currency (editable anytime in Settings)
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-h-[240px] overflow-y-auto pr-1">
                  {SUPPORTED_CURRENCIES.map((c) => {
                    const isSelected = selectedCurrency === c.code;
                    return (
                      <button
                        key={c.code}
                        type="button"
                        onClick={() => applyCurrencySelection(c.code)}
                        className={`flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl border text-left transition-colors ${
                          isSelected
                            ? 'border-[#0A0F1E] bg-slate-50 ring-1 ring-[#0A0F1E]'
                            : 'border-slate-200 hover:border-slate-300 bg-white'
                        }`}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <span
                            className={`w-8 h-8 rounded-lg flex items-center justify-center font-mono text-xs font-bold shrink-0 ${
                              isSelected ? 'bg-[#0A0F1E] text-[#BEF264]' : 'bg-slate-100 text-[#0A0F1E]'
                            }`}
                          >
                            {c.symbol}
                          </span>
                          <div className="min-w-0">
                            <p className="text-xs font-semibold text-[#0A0F1E] truncate">
                              {c.code} — {c.name}
                            </p>
                            <p className="text-[11px] text-slate-500 truncate">{c.country}</p>
                          </div>
                        </div>
                        {isSelected && <Check className="w-4 h-4 text-[#059669] shrink-0" />}
                      </button>
                    );
                  })}
                </div>
              </div>

              {isSwitchingFromInitial && (
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-600">
                  {fxAvailable && previewConv ? (
                    <label className="flex items-start gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={scaleTargets}
                        onChange={(e) => setScaleTargets(e.target.checked)}
                        className="w-4 h-4 mt-0.5 accent-[#0A0F1E]"
                      />
                      <span>
                        Convert demo starter balances using live FX ({formatCurrencyAmount(profile.startingBalance, profile.currency)} → {formatCurrencyAmount(previewConv.converted, selectedCurrency)}).
                      </span>
                    </label>
                  ) : (
                    <p className="flex items-center gap-2">
                      <Globe className="w-4 h-4 text-slate-400 shrink-0" />
                      Live FX rates unavailable; you can adjust targets manually on the next step.
                    </p>
                  )}
                </div>
              )}
            </>
          )}

          {step === 2 && (
            <>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-2">Income Pattern</label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {INCOME_PATTERNS.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => setIncomePattern(p.id)}
                      className={`p-3 rounded-xl border text-left transition-colors ${
                        incomePattern === p.id
                          ? 'border-[#0A0F1E] bg-slate-50 ring-1 ring-[#0A0F1E]'
                          : 'border-slate-200 hover:border-slate-300'
                      }`}
                    >
                      <p className="text-xs font-semibold text-[#0A0F1E]">{p.label}</p>
                      <p className="text-[11px] text-slate-500 mt-0.5">{p.hint}</p>
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1.5">Primary Financial Goal</label>
                <div className="flex flex-wrap gap-1.5 mb-2">
                  {GOAL_CHIPS.map((chip) => (
                    <button
                      key={chip}
                      type="button"
                      onClick={() => setFinancialFocus(chip)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] border transition-colors ${
                        financialFocus === chip
                          ? 'bg-[#0A0F1E] text-white border-[#0A0F1E]'
                          : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      {chip}
                    </button>
                  ))}
                </div>
                <input
                  type="text"
                  value={financialFocus}
                  onChange={(e) => setFinancialFocus(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-sm text-[#0A0F1E]"
                  placeholder="Describe your primary goal..."
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Monthly Income Est. ({selectedCurrency}, optional)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={monthlyIncome}
                    onChange={(e) => setMonthlyIncome(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm font-mono tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Monthly Expense Est. ({selectedCurrency}, optional)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={monthlyExpenseEstimate}
                    onChange={(e) => setMonthlyExpenseEstimate(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm font-mono tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Savings Goal ({selectedCurrency}, optional)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={monthlySavingsGoal}
                    onChange={(e) => setMonthlySavingsGoal(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm font-mono tabular-nums"
                  />
                </div>
              </div>
            </>
          )}

          {step === 3 && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => setWorkspaceMode('sample')}
                  className={`p-4 rounded-xl border text-left transition-colors ${
                    workspaceMode === 'sample'
                      ? 'border-[#0A0F1E] bg-slate-50 ring-1 ring-[#0A0F1E]'
                      : 'border-slate-200 hover:border-slate-300'
                  }`}
                >
                  <div className="flex items-center gap-2 text-sm font-semibold text-[#0A0F1E]">
                    <Sparkles className="w-4 h-4 text-[#10B981]" />
                    <span>Explore with Sample Dataset</span>
                  </div>
                  <p className="text-xs text-slate-600 mt-1.5 leading-relaxed">
                    Includes clearly labelled demo transactions (NGN + foreign USD subscriptions) so you can test Gemini Behaviour Detective and Simulator immediately. Clear anytime in Settings.
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => setWorkspaceMode('clean')}
                  className={`p-4 rounded-xl border text-left transition-colors ${
                    workspaceMode === 'clean'
                      ? 'border-[#0A0F1E] bg-slate-50 ring-1 ring-[#0A0F1E]'
                      : 'border-slate-200 hover:border-slate-300'
                  }`}
                >
                  <div className="flex items-center gap-2 text-sm font-semibold text-[#0A0F1E]">
                    <Check className="w-4 h-4 text-[#059669]" />
                    <span>Start with Clean Ledger</span>
                  </div>
                  <p className="text-xs text-slate-600 mt-1.5 leading-relaxed">
                    Start at zero demo entries and log your own receipts and transactions manually.
                  </p>
                </button>
              </div>

              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-600 space-y-1">
                <p className="font-semibold text-[#0A0F1E]">Summary</p>
                <p>Profile: {fullName} · {country} · Base Currency: <span className="font-mono font-semibold">{selectedCurrency}</span></p>
                <p>Goal: {financialFocus}</p>
              </div>
            </div>
          )}

          {error && (
            <p className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">
              {error}
            </p>
          )}

          <div className="flex items-center justify-between gap-3 pt-3 border-t border-slate-100">
            {step > 1 ? (
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setStep((s) => (s === 3 ? 2 : 1));
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Back</span>
              </button>
            ) : (
              <span className="text-[11px] text-slate-500">All preferences can be edited anytime in Settings.</span>
            )}

            {step < 3 ? (
              <button
                type="button"
                onClick={() => {
                  if (step === 1 && !fullName.trim()) {
                    setError('Please enter your full name.');
                    return;
                  }
                  setError(null);
                  setStep((s) => (s === 1 ? 2 : 3));
                }}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#0A0F1E] text-white text-xs font-semibold hover:bg-[#111936]"
              >
                <span>Continue</span>
                <ArrowRight className="w-3.5 h-3.5 text-[#BEF264]" />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void handleFinish()}
                disabled={busy}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#0A0F1E] text-white text-xs font-semibold hover:bg-[#111936] disabled:opacity-50"
              >
                {busy && <Loader2 className="w-3.5 h-3.5 animate-spin text-[#BEF264]" />}
                <span>Finish Setup & Enter Dashboard</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
