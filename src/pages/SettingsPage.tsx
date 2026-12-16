import { useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Bell,
  Building2,
  CheckCircle2,
  Database,
  Download,
  Globe,
  KeyRound,
  Loader2,
  Lock,
  LogOut,
  RefreshCw,
  RotateCcw,
  Save,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { MemoryManager } from '../components/MemoryManager';
import { api } from '../services/api';
import type {
  AccountSecuritySummary,
  ActivityLogEntry,
  AiDataPermissions,
  BankConnectionRecord,
  CurrencyCode,
  FinancialMemoryItem,
  FxStatePayload,
  IncomePattern,
  NotificationPreferences,
  PageId,
  ProviderCapabilities,
  SessionInfo,
  UserProfile,
} from '../types/finance';
import { convertAmount, formatCurrencyAmount, SUPPORTED_CURRENCIES } from '../utils/currencies';
import { formatShortDate, formatTime } from '../utils/formatters';

interface SettingsPageProps {
  profile: UserProfile;
  security: AccountSecuritySummary;
  capabilities?: ProviderCapabilities | null;
  memories: FinancialMemoryItem[];
  bankConnections: BankConnectionRecord[];
  activityLog: ActivityLogEntry[];
  fx: FxStatePayload | null;
  demoCount: number;
  userCount: number;
  onNavigate: (page: PageId) => void;
  onUpdateProfile: (updates: Partial<UserProfile>) => Promise<void>;
  onSecurityUpdated: (sec: AccountSecuritySummary, activityLog?: ActivityLogEntry[]) => void;
  onRefreshFx: () => Promise<void>;
  onAddMemory: (item: Omit<FinancialMemoryItem, 'id' | 'updatedAt'>) => Promise<void>;
  onUpdateMemory: (id: string, updates: Partial<FinancialMemoryItem>) => Promise<void>;
  onDeleteMemory: (id: string) => Promise<void>;
  onClearDemoData: () => Promise<void>;
  onRestoreDemoData: () => Promise<void>;
  onClearConversations: () => Promise<void>;
  onLogout: () => Promise<void>;
  onAccountDeleted: () => void;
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

export function SettingsPage({
  profile,
  security,
  capabilities,
  memories,
  bankConnections,
  activityLog,
  fx,
  demoCount,
  userCount,
  onNavigate,
  onUpdateProfile,
  onSecurityUpdated,
  onRefreshFx,
  onAddMemory,
  onUpdateMemory,
  onDeleteMemory,
  onClearDemoData,
  onRestoreDemoData,
  onClearConversations,
  onLogout,
  onAccountDeleted,
}: SettingsPageProps) {
  const [name, setName] = useState(profile.name);
  const [country, setCountry] = useState(profile.country || 'Nigeria');
  const [incomePattern, setIncomePattern] = useState<IncomePattern>(
    profile.incomePattern || 'monthly_salary'
  );
  const [currency, setCurrency] = useState<CurrencyCode>(profile.currency);
  const [startingBalance, setStartingBalance] = useState(String(profile.startingBalance));
  const [monthlyIncome, setMonthlyIncome] = useState(String(profile.monthlyIncome));
  const [monthlyExpenseEstimate, setMonthlyExpenseEstimate] = useState(
    String(profile.monthlyExpenseEstimate ?? 0)
  );
  const [monthlySavingsGoal, setMonthlySavingsGoal] = useState(String(profile.monthlySavingsGoal));
  const [financialFocus, setFinancialFocus] = useState(profile.financialFocus);
  const [autoSpeakVoice, setAutoSpeakVoice] = useState(profile.autoSpeakVoice);
  const [aiContextConsent, setAiContextConsent] = useState(profile.aiContextConsent);
  const [redactSensitiveFields, setRedactSensitiveFields] = useState(profile.redactSensitiveFields);

  const [aiPerms, setAiPerms] = useState<AiDataPermissions>(
    profile.aiPermissions || {
      shareBalances: true,
      shareTransactions: true,
      shareMemories: true,
    }
  );
  const [notifications, setNotifications] = useState<NotificationPreferences>(
    profile.notifications || {
      securityAlerts: true,
      weeklyDigest: false,
      unusualSpendAlerts: true,
      upcomingBillReminders: true,
    }
  );

  // Security states
  const [curPw, setCurPw] = useState('');
  const [newPw, setNewPw] = useState('');
  const [pwBusy, setPwBusy] = useState(false);

  const [twoFaQr, setTwoFaQr] = useState<{ secret: string; qrDataUrl: string } | null>(null);
  const [twoFaVerifyCode, setTwoFaVerifyCode] = useState('');
  const [backupCodes, setBackupCodes] = useState<string[] | null>(null);
  const [disable2faPw, setDisable2faPw] = useState('');
  const [twoFaBusy, setTwoFaBusy] = useState(false);

  const [sessions, setSessions] = useState<SessionInfo[]>([]);
  const [sessionsBusy, setSessionsBusy] = useState(false);

  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [deletePassword, setDeletePassword] = useState('');
  const [deleteBusy, setDeleteBusy] = useState(false);

  const [isSaving, setIsSaving] = useState(false);
  const [fxRefreshing, setFxRefreshing] = useState(false);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [errorNotice, setErrorNotice] = useState<string | null>(null);
  const [dataBusy, setDataBusy] = useState(false);

  useEffect(() => {
    setName(profile.name);
    setCountry(profile.country || 'Nigeria');
    setIncomePattern(profile.incomePattern || 'monthly_salary');
    setAutoSpeakVoice(profile.autoSpeakVoice);
    setAiContextConsent(profile.aiContextConsent);
    setRedactSensitiveFields(profile.redactSensitiveFields);
    if (profile.aiPermissions) setAiPerms(profile.aiPermissions);
    if (profile.notifications) setNotifications(profile.notifications);
  }, [profile]);

  useEffect(() => {
    setCurrency(profile.currency);
    setStartingBalance(String(profile.startingBalance));
    setMonthlyIncome(String(profile.monthlyIncome));
    setMonthlyExpenseEstimate(String(profile.monthlyExpenseEstimate ?? 0));
    setMonthlySavingsGoal(String(profile.monthlySavingsGoal));
  }, [
    profile.currency,
    profile.startingBalance,
    profile.monthlyIncome,
    profile.monthlyExpenseEstimate,
    profile.monthlySavingsGoal,
  ]);

  useEffect(() => {
    api
      .getSessions()
      .then((res) => setSessions(res.sessions))
      .catch(() => {});
  }, []);

  const currencyChanged = currency !== profile.currency;
  const fxPreview =
    currencyChanged && fx?.available && fx.usdRates
      ? convertAmount(Number(startingBalance) || 0, profile.currency, currency, fx.usdRates)
      : null;

  function handleConvertTargetsAtFx() {
    if (!fx?.available || !fx.usdRates) return;
    const convBal = convertAmount(profile.startingBalance, profile.currency, currency, fx.usdRates);
    const convInc = convertAmount(profile.monthlyIncome, profile.currency, currency, fx.usdRates);
    const convExp = convertAmount(
      profile.monthlyExpenseEstimate ?? 0,
      profile.currency,
      currency,
      fx.usdRates
    );
    const convGoal = convertAmount(profile.monthlySavingsGoal, profile.currency, currency, fx.usdRates);
    if (convBal) setStartingBalance(String(convBal.converted));
    if (convInc) setMonthlyIncome(String(convInc.converted));
    if (convExp) setMonthlyExpenseEstimate(String(convExp.converted));
    if (convGoal) setMonthlySavingsGoal(String(convGoal.converted));
  }

  async function handleSaveProfile(e: React.FormEvent) {
    e.preventDefault();
    setIsSaving(true);
    setSavedNotice(null);
    setErrorNotice(null);
    try {
      await onUpdateProfile({
        name: name.trim() || profile.name,
        country,
        incomePattern,
        currency,
        onboardingCompleted: true,
        startingBalance: Number(startingBalance) || 0,
        monthlyIncome: Number(monthlyIncome) || 0,
        monthlyExpenseEstimate: Number(monthlyExpenseEstimate) || 0,
        monthlySavingsGoal: Number(monthlySavingsGoal) || 0,
        financialFocus: financialFocus.trim(),
        autoSpeakVoice,
        aiContextConsent,
        redactSensitiveFields,
        aiPermissions: aiPerms,
        notifications,
      });
      setSavedNotice('BioSpend AI profile, currency, privacy, and notification preferences updated.');
    } catch (err) {
      setErrorNotice(err instanceof Error ? err.message : 'Unable to save settings.');
    } finally {
      setIsSaving(false);
    }
  }

  async function handlePasswordUpdate(e: React.FormEvent) {
    e.preventDefault();
    setPwBusy(true);
    setSavedNotice(null);
    setErrorNotice(null);
    try {
      const res = await api.changePassword({ currentPassword: curPw, newPassword: newPw });
      setCurPw('');
      setNewPw('');
      onSecurityUpdated(res.security, res.activityLog);
      const sess = await api.getSessions();
      setSessions(sess.sessions);
      setSavedNotice('Password updated and other active sessions revoked.');
    } catch (err) {
      setErrorNotice(err instanceof Error ? err.message : 'Unable to update password.');
    } finally {
      setPwBusy(false);
    }
  }

  async function handleStart2faSetup() {
    setTwoFaBusy(true);
    setErrorNotice(null);
    try {
      const setup = await api.setup2fa();
      setTwoFaQr({ secret: setup.secret, qrDataUrl: setup.qrDataUrl });
      setBackupCodes(null);
    } catch (err) {
      setErrorNotice(err instanceof Error ? err.message : 'Unable to initialize 2FA.');
    } finally {
      setTwoFaBusy(false);
    }
  }

  async function handleEnable2fa(e: React.FormEvent) {
    e.preventDefault();
    setTwoFaBusy(true);
    setErrorNotice(null);
    try {
      const res = await api.enable2fa(twoFaVerifyCode);
      setTwoFaQr(null);
      setTwoFaVerifyCode('');
      setBackupCodes(res.backupCodes);
      onSecurityUpdated(res.security, res.activityLog);
      setSavedNotice('Two-factor authentication is now enabled. Save your backup codes safely.');
    } catch (err) {
      setErrorNotice(err instanceof Error ? err.message : 'Unable to verify 2FA code.');
    } finally {
      setTwoFaBusy(false);
    }
  }

  async function handleDisable2fa(e: React.FormEvent) {
    e.preventDefault();
    setTwoFaBusy(true);
    setErrorNotice(null);
    try {
      const res = await api.disable2fa({ password: disable2faPw, code: disable2faPw });
      setDisable2faPw('');
      setBackupCodes(null);
      onSecurityUpdated(res.security, res.activityLog);
      setSavedNotice('Two-factor authentication disabled.');
    } catch (err) {
      setErrorNotice(err instanceof Error ? err.message : 'Unable to disable 2FA.');
    } finally {
      setTwoFaBusy(false);
    }
  }

  async function handleRevokeSession(id: string) {
    setSessionsBusy(true);
    try {
      await api.revokeSession(id);
      setSessions((prev) => prev.filter((s) => s.id !== id));
    } catch (err) {
      setErrorNotice(err instanceof Error ? err.message : 'Unable to revoke session.');
    } finally {
      setSessionsBusy(false);
    }
  }

  async function handleExportMyData() {
    setDataBusy(true);
    setErrorNotice(null);
    try {
      const bundle = await api.exportAccountData();
      const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `biospend-export-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      setSavedNotice('Complete BioSpend AI personal data archive downloaded.');
    } catch (err) {
      setErrorNotice(err instanceof Error ? err.message : 'Unable to export account data.');
    } finally {
      setDataBusy(false);
    }
  }

  async function handleDeleteAccountSubmit(e: React.FormEvent) {
    e.preventDefault();
    setDeleteBusy(true);
    setErrorNotice(null);
    try {
      await api.deleteAccount({ confirmText: deleteConfirmText, password: deletePassword });
      onAccountDeleted();
    } catch (err) {
      setErrorNotice(err instanceof Error ? err.message : 'Unable to delete account.');
      setDeleteBusy(false);
    }
  }

  async function runDataAction(action: () => Promise<void>, message: string) {
    setDataBusy(true);
    setSavedNotice(null);
    setErrorNotice(null);
    try {
      await action();
      setSavedNotice(message);
    } catch (err) {
      setErrorNotice(err instanceof Error ? err.message : 'Unable to complete data operation.');
    } finally {
      setDataBusy(false);
    }
  }

  async function handleRefreshFxClick() {
    setFxRefreshing(true);
    try {
      await onRefreshFx();
    } finally {
      setFxRefreshing(false);
    }
  }

  const activeBanks = bankConnections.filter((b) => b.status === 'connected').length;

  return (
    <div className="max-w-4xl space-y-6">
      {savedNotice && (
        <div className="px-4 py-3 rounded-xl bg-emerald-50 border border-emerald-200 text-sm text-[#059669] flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{savedNotice}</span>
        </div>
      )}
      {errorNotice && (
        <div className="px-4 py-3 rounded-xl bg-rose-50 border border-rose-200 text-sm text-rose-700">
          {errorNotice}
        </div>
      )}

      {/* Verification & Connected Banks Quick Summary Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="rounded-2xl bg-white border border-slate-200 p-5 flex items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <ShieldCheck className="w-5 h-5 text-[#10B981] shrink-0 mt-0.5" />
            <div>
              <p className="font-display font-semibold text-sm text-[#0A0F1E]">Verification Status (Optional)</p>
              <p className="text-xs text-slate-500 mt-1">
                Email:{' '}
                {security.emailVerified
                  ? 'Verified'
                  : capabilities?.emailDelivery.configured
                  ? 'Unverified'
                  : 'Optional'} · Phone:{' '}
                {security.phoneVerified
                  ? 'Verified'
                  : capabilities?.phoneOtp.configured
                  ? 'Not verified'
                  : 'Optional'} · KYC:{' '}
                {capabilities?.kyc.configured ? security.kycStatus.replace(/_/g, ' ') : 'Unavailable'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('verification')}
            className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-[#0A0F1E] hover:bg-slate-50 whitespace-nowrap"
          >
            Manage
          </button>
        </div>

        <div className="rounded-2xl bg-white border border-slate-200 p-5 flex items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <Building2 className="w-5 h-5 text-[#10B981] shrink-0 mt-0.5" />
            <div>
              <p className="font-display font-semibold text-sm text-[#0A0F1E]">Connected Bank Accounts</p>
              <p className="text-xs text-slate-500 mt-1">
                {activeBanks > 0
                  ? `${activeBanks} active read-only account connection${activeBanks === 1 ? '' : 's'}`
                  : capabilities?.openBanking.configured
                  ? '0 connected accounts'
                  : 'Unavailable until an Open Banking provider is configured'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('banks')}
            className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-[#0A0F1E] hover:bg-slate-50 whitespace-nowrap"
          >
            Manage
          </button>
        </div>
      </div>

      {/* Personal Info, Country, Multi-Currency & AI/Notification Preferences */}
      <section className="rounded-2xl bg-white border border-slate-200 p-6 sm:p-8">
        <div className="flex flex-wrap items-center justify-between gap-4 pb-6 border-b border-slate-100">
          <div className="flex items-center gap-4">
            <img
              src={profile.avatarUrl}
              alt={profile.name}
              referrerPolicy="no-referrer"
              className="w-16 h-16 rounded-2xl object-cover bg-slate-100 shrink-0"
            />
            <div>
              <h2 className="font-display font-bold text-lg text-[#0A0F1E]">{profile.name}</h2>
              <p className="text-xs text-slate-500 mt-0.5">{security.email}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void onLogout()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sign Out</span>
          </button>
        </div>

        <form onSubmit={(e) => void handleSaveProfile(e)} className="mt-6 space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Full Name</label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm text-[#0A0F1E]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Country of Residence</label>
              <select
                value={country}
                onChange={(e) => setCountry(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm bg-white text-[#0A0F1E]"
              >
                {COUNTRIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Income Pattern</label>
              <select
                value={incomePattern}
                onChange={(e) => setIncomePattern(e.target.value as IncomePattern)}
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm bg-white text-[#0A0F1E]"
              >
                <option value="monthly_salary">Monthly Salary</option>
                <option value="biweekly_weekly">Bi-weekly / Weekly</option>
                <option value="freelance_variable">Freelance / Variable</option>
                <option value="business_owner">Business Owner</option>
                <option value="student_mixed">Student / Mixed</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Preferred Currency</label>
              <select
                value={currency}
                onChange={(e) => setCurrency(e.target.value as CurrencyCode)}
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm bg-white font-medium text-[#0A0F1E]"
              >
                {SUPPORTED_CURRENCIES.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.code} ({c.symbol})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Base Balance ({currency})</label>
              <input
                type="number"
                step="0.01"
                value={startingBalance}
                onChange={(e) => setStartingBalance(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm font-mono tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Income Est. ({currency})</label>
              <input
                type="number"
                step="0.01"
                value={monthlyIncome}
                onChange={(e) => setMonthlyIncome(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm font-mono tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Expense Est. ({currency})</label>
              <input
                type="number"
                step="0.01"
                value={monthlyExpenseEstimate}
                onChange={(e) => setMonthlyExpenseEstimate(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm font-mono tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Savings Goal ({currency})</label>
              <input
                type="number"
                step="0.01"
                value={monthlySavingsGoal}
                onChange={(e) => setMonthlySavingsGoal(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm font-mono tabular-nums"
              />
            </div>
          </div>

          {currencyChanged && (
            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5 text-xs text-slate-700">
              <p className="font-semibold text-[#0A0F1E]">
                Switching base currency: {profile.currency} → {currency}
              </p>
              <p className="text-slate-600 leading-relaxed">
                Existing transactions and receipts preserve their original recorded currency codes (never overwritten).
              </p>
              {fx?.available && fxPreview ? (
                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                  <span className="font-mono text-[11px] text-slate-600">
                    Live FX: 1 {profile.currency} = {fxPreview.rate} {currency} ({formatCurrencyAmount(profile.startingBalance, profile.currency)} → {formatCurrencyAmount(fxPreview.converted, currency)})
                  </span>
                  <button
                    type="button"
                    onClick={handleConvertTargetsAtFx}
                    className="px-3 py-1.5 rounded-lg bg-[#0A0F1E] text-white text-xs font-medium hover:bg-[#111936]"
                  >
                    Convert Balance & Targets at Live Rate
                  </button>
                </div>
              ) : (
                <p className="text-amber-700">
                  Live FX rates are unavailable — adjust targets manually in {currency} before saving.
                </p>
              )}
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">Primary Financial Goal</label>
            <input
              type="text"
              value={financialFocus}
              onChange={(e) => setFinancialFocus(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm text-[#0A0F1E]"
            />
          </div>

          {/* Granular Privacy Controls & AI Data Permissions */}
          <div className="pt-3 space-y-3 border-t border-slate-100">
            <p className="text-xs font-semibold text-slate-500">AI Data Permissions & Privacy Minimization</p>
            <label className="flex items-start gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={aiContextConsent}
                onChange={(e) => setAiContextConsent(e.target.checked)}
                className="w-4 h-4 mt-0.5 accent-[#0A0F1E]"
              />
              <span className="text-sm text-slate-700">
                Allow BioSpend AI to access permitted financial context when answering questions
              </span>
            </label>
            <div className="pl-7 grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
              <label className="flex items-center gap-2 cursor-pointer text-slate-600">
                <input
                  type="checkbox"
                  disabled={!aiContextConsent}
                  checked={aiPerms.shareBalances}
                  onChange={(e) => setAiPerms((p) => ({ ...p, shareBalances: e.target.checked }))}
                  className="w-4 h-4 accent-[#0A0F1E]"
                />
                <span>Share summary balances</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer text-slate-600">
                <input
                  type="checkbox"
                  disabled={!aiContextConsent}
                  checked={aiPerms.shareTransactions}
                  onChange={(e) => setAiPerms((p) => ({ ...p, shareTransactions: e.target.checked }))}
                  className="w-4 h-4 accent-[#0A0F1E]"
                />
                <span>Share sanitized ledger</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer text-slate-600">
                <input
                  type="checkbox"
                  disabled={!aiContextConsent}
                  checked={aiPerms.shareMemories}
                  onChange={(e) => setAiPerms((p) => ({ ...p, shareMemories: e.target.checked }))}
                  className="w-4 h-4 accent-[#0A0F1E]"
                />
                <span>Share approved memories</span>
              </label>
            </div>
            <label className="flex items-start gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={redactSensitiveFields}
                onChange={(e) => setRedactSensitiveFields(e.target.checked)}
                className="w-4 h-4 mt-0.5 accent-[#0A0F1E]"
              />
              <span className="text-sm text-slate-700">
                Redact card digits & personal identifiers (email, phone, KYC status are never sent to Gemini)
              </span>
            </label>
            <label className="flex items-start gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={autoSpeakVoice}
                onChange={(e) => setAutoSpeakVoice(e.target.checked)}
                className="w-4 h-4 mt-0.5 accent-[#0A0F1E]"
              />
              <span className="text-sm text-slate-700">
                Automatically play spoken Gemini audio replies in Voice Assistant
              </span>
            </label>
          </div>

          {/* Notification Preferences */}
          <div className="pt-3 space-y-2.5 border-t border-slate-100">
            <p className="text-xs font-semibold text-slate-500 flex items-center gap-1.5">
              <Bell className="w-3.5 h-3.5" />
              <span>Notification Preferences</span>
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs text-slate-700">
              <label className="flex items-center gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={notifications.securityAlerts}
                  onChange={(e) => setNotifications((n) => ({ ...n, securityAlerts: e.target.checked }))}
                  className="w-4 h-4 accent-[#0A0F1E]"
                />
                <span>Account sign-in & security alerts</span>
              </label>
              <label className="flex items-center gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={notifications.unusualSpendAlerts}
                  onChange={(e) => setNotifications((n) => ({ ...n, unusualSpendAlerts: e.target.checked }))}
                  className="w-4 h-4 accent-[#0A0F1E]"
                />
                <span>Unusual spend anomaly notifications</span>
              </label>
              <label className="flex items-center gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={notifications.upcomingBillReminders}
                  onChange={(e) =>
                    setNotifications((n) => ({ ...n, upcomingBillReminders: e.target.checked }))
                  }
                  className="w-4 h-4 accent-[#0A0F1E]"
                />
                <span>Upcoming scheduled bill reminders</span>
              </label>
              <label className="flex items-center gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={notifications.weeklyDigest}
                  onChange={(e) => setNotifications((n) => ({ ...n, weeklyDigest: e.target.checked }))}
                  className="w-4 h-4 accent-[#0A0F1E]"
                />
                <span>Weekly spending intelligence digest</span>
              </label>
            </div>
          </div>

          <div className="pt-2 flex justify-end">
            <button
              type="submit"
              disabled={isSaving}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#0A0F1E] text-white text-sm font-semibold hover:bg-[#111936] disabled:opacity-50"
            >
              {isSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4 text-[#BEF264]" />}
              <span>Save All Preferences</span>
            </button>
          </div>
        </form>
      </section>

      {/* Security Settings: Password, 2FA, Sessions */}
      <section className="rounded-2xl bg-white border border-slate-200 p-6 sm:p-8 space-y-6">
        <div className="flex items-center gap-2.5">
          <Lock className="w-5 h-5 text-[#10B981]" />
          <div>
            <h3 className="font-display font-semibold text-base text-[#0A0F1E]">
              Security, Two-Factor Auth & Sessions
            </h3>
            <p className="text-xs text-slate-500">
              Manage password protection, authenticator app 2FA, and active sign-in sessions.
            </p>
          </div>
        </div>

        {/* Password Change */}
        <form onSubmit={(e) => void handlePasswordUpdate(e)} className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
          <p className="text-xs font-semibold text-[#0A0F1E]">Change Account Password</p>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {security.authProvider !== 'google' && (
              <input
                type="password"
                required
                value={curPw}
                onChange={(e) => setCurPw(e.target.value)}
                placeholder="Current password"
                className="px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs"
              />
            )}
            <input
              type="password"
              required
              minLength={8}
              value={newPw}
              onChange={(e) => setNewPw(e.target.value)}
              placeholder="New strong password (8+ chars)"
              className="px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs"
            />
            <button
              type="submit"
              disabled={pwBusy}
              className="px-4 py-2 rounded-xl bg-[#0A0F1E] text-white text-xs font-semibold hover:bg-[#111936] disabled:opacity-50"
            >
              {pwBusy ? 'Updating...' : 'Update Password'}
            </button>
          </div>
        </form>

        {/* Two-Factor Authentication */}
        <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-[#0A0F1E]" />
              <div>
                <p className="text-xs font-semibold text-[#0A0F1E]">
                  Two-Factor Authentication (Authenticator App · TOTP)
                </p>
                <p className="text-[11px] text-slate-500">
                  Status: {security.twoFactorEnabled ? 'Enabled & protecting login' : 'Not enabled (optional)'}
                </p>
              </div>
            </div>
            {!security.twoFactorEnabled && !twoFaQr && (
              <button
                type="button"
                onClick={() => void handleStart2faSetup()}
                disabled={twoFaBusy}
                className="px-3.5 py-2 rounded-xl bg-[#0A0F1E] text-white text-xs font-semibold hover:bg-[#111936]"
              >
                Enable 2FA
              </button>
            )}
          </div>

          {twoFaQr && (
            <form onSubmit={(e) => void handleEnable2fa(e)} className="flex flex-wrap items-center gap-5 pt-2 border-t border-slate-200">
              <img src={twoFaQr.qrDataUrl} alt="2FA QR Code" className="w-36 h-36 rounded-xl border border-slate-200 bg-white p-1" />
              <div className="flex-1 min-w-[220px] space-y-2.5">
                <p className="text-xs text-slate-700">
                  Scan this QR code with Google Authenticator, Authy, or 1Password, or enter secret:{' '}
                  <code className="font-mono bg-white px-1.5 py-0.5 rounded border border-slate-200">
                    {twoFaQr.secret}
                  </code>
                </p>
                <div className="flex gap-2">
                  <input
                    type="text"
                    required
                    value={twoFaVerifyCode}
                    onChange={(e) => setTwoFaVerifyCode(e.target.value)}
                    placeholder="6-digit code"
                    className="w-36 px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-mono"
                  />
                  <button
                    type="submit"
                    disabled={twoFaBusy}
                    className="px-4 py-2 rounded-xl bg-[#059669] text-white text-xs font-semibold"
                  >
                    Verify & Activate
                  </button>
                </div>
              </div>
            </form>
          )}

          {backupCodes && (
            <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 space-y-1.5">
              <p className="font-semibold">Save your single-use 2FA backup recovery codes now (shown once):</p>
              <div className="flex flex-wrap gap-2 font-mono text-[11px]">
                {backupCodes.map((c) => (
                  <span key={c} className="px-2 py-1 rounded bg-white border border-amber-200">
                    {c}
                  </span>
                ))}
              </div>
            </div>
          )}

          {security.twoFactorEnabled && (
            <form onSubmit={(e) => void handleDisable2fa(e)} className="flex flex-wrap gap-2 pt-2 border-t border-slate-200">
              <input
                type="password"
                required
                value={disable2faPw}
                onChange={(e) => setDisable2faPw(e.target.value)}
                placeholder={security.authProvider === 'google' ? 'Enter 6-digit TOTP code' : 'Confirm password to disable 2FA'}
                className="flex-1 min-w-[200px] px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs"
              />
              <button
                type="submit"
                disabled={twoFaBusy}
                className="px-4 py-2 rounded-xl border border-rose-200 bg-rose-50 text-rose-700 text-xs font-semibold"
              >
                Disable 2FA
              </button>
            </form>
          )}
        </div>

        {/* Active Sessions */}
        <div className="space-y-2.5">
          <p className="text-xs font-semibold text-[#0A0F1E]">Active Sign-In Sessions ({sessions.length})</p>
          <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
            {sessions.map((s) => (
              <div key={s.id} className="px-4 py-3 flex items-center justify-between gap-3 text-xs bg-white">
                <div className="min-w-0">
                  <p className="font-medium text-[#0A0F1E] truncate">
                    {s.userAgent}{' '}
                    {s.isCurrent && (
                      <span className="ml-1.5 px-2 py-0.5 rounded bg-emerald-50 text-[#059669] text-[10px] font-semibold">
                        Current Session
                      </span>
                    )}
                  </p>
                  <p className="text-slate-500 mt-0.5">
                    Last active {formatShortDate(s.lastActiveAt.slice(0, 10))} {formatTime(s.lastActiveAt)}
                  </p>
                </div>
                {!s.isCurrent && (
                  <button
                    type="button"
                    disabled={sessionsBusy}
                    onClick={() => void handleRevokeSession(s.id)}
                    className="px-3 py-1 rounded-lg border border-slate-200 text-xs font-medium text-rose-600 hover:bg-rose-50 shrink-0"
                  >
                    Revoke
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Live Exchange Rates Snapshot */}
      <section className="rounded-2xl bg-white border border-slate-200 p-6 sm:p-8 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Globe className="w-4 h-4 text-[#10B981]" />
            <div>
              <h3 className="font-display font-semibold text-base text-[#0A0F1E]">
                Global Exchange Rates (Base: {profile.currency})
              </h3>
              <p className="text-xs text-slate-500">
                {fx?.available
                  ? `Source: ${fx.source} · Last updated: ${fx.lastUpdated || 'Live snapshot'}`
                  : 'Exchange rate feed unavailable — conversions paused cleanly.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void handleRefreshFxClick()}
            disabled={fxRefreshing}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-medium text-[#0A0F1E] hover:bg-slate-50 disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${fxRefreshing ? 'animate-spin' : ''}`} />
            <span>Refresh Rates</span>
          </button>
        </div>

        {fx?.available && fx.usdRates && (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-3">
            {SUPPORTED_CURRENCIES.filter((c) => c.code !== profile.currency).map((c) => {
              const conv = convertAmount(1, profile.currency, c.code, fx.usdRates);
              const rev = convertAmount(1, c.code, profile.currency, fx.usdRates);
              return (
                <div key={c.code} className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <p className="text-xs font-semibold text-[#0A0F1E]">
                    {c.code} ({c.symbol})
                  </p>
                  <p className="text-xs font-mono tabular-nums text-[#059669] mt-1">
                    1 {c.code} = {rev ? rev.rate : '—'} {profile.currency}
                  </p>
                  <p className="text-[11px] font-mono tabular-nums text-slate-400 mt-0.5">
                    1 {profile.currency} = {conv ? conv.rate : '—'} {c.code}
                  </p>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Personal Financial Memory */}
      <section className="rounded-2xl bg-white border border-slate-200 p-6 sm:p-8 space-y-3">
        <div>
          <h3 className="font-display font-semibold text-base text-[#0A0F1E]">
            Personal Financial Memory
          </h3>
          <p className="text-xs text-slate-500 mt-1 leading-relaxed">
            Review, edit, pause, or delete goals, recurring expenses, preferences, and upcoming obligations shared with Gemini.
          </p>
        </div>
        <MemoryManager
          memories={memories}
          currency={profile.currency}
          onAddMemory={onAddMemory}
          onUpdateMemory={onUpdateMemory}
          onDeleteMemory={onDeleteMemory}
        />
      </section>

      {/* Account Activity History */}
      <section className="rounded-2xl bg-white border border-slate-200 p-6 sm:p-8 space-y-3">
        <div className="flex items-center gap-2">
          <Activity className="w-4 h-4 text-[#10B981]" />
          <h3 className="font-display font-semibold text-base text-[#0A0F1E]">
            Account Activity History
          </h3>
        </div>
        {activityLog.length === 0 ? (
          <p className="text-xs text-slate-500">No recorded account events yet.</p>
        ) : (
          <div className="divide-y divide-slate-100 max-h-60 overflow-y-auto">
            {activityLog.slice(0, 20).map((entry) => (
              <div key={entry.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                <div>
                  <span className="font-semibold text-[#0A0F1E]">{entry.action}</span>
                  <p className="text-slate-500 mt-0.5">{entry.detail}</p>
                </div>
                <span className="text-[11px] text-slate-400 whitespace-nowrap shrink-0">
                  {formatShortDate(entry.timestamp.slice(0, 10))} {formatTime(entry.timestamp)}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Sample Data, Data Export & Account Deletion */}
      <section className="rounded-2xl bg-white border border-slate-200 p-6 sm:p-8 space-y-5">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-slate-100 text-[#0A0F1E] flex items-center justify-center shrink-0">
            <Database className="w-5 h-5" />
          </div>
          <div>
            <h3 className="font-display font-semibold text-base text-[#0A0F1E]">
              Data Controls, Export & Account Deletion
            </h3>
            <p className="text-xs text-slate-500 mt-1 leading-relaxed">
              Tracking <span className="font-semibold text-[#0A0F1E]">{demoCount} sample entries</span> and{' '}
              <span className="font-semibold text-[#059669]">{userCount} personal entries</span>.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap gap-3">
          <button
            onClick={() => void handleExportMyData()}
            disabled={dataBusy}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#0A0F1E] text-white text-xs font-semibold hover:bg-[#111936] disabled:opacity-40"
          >
            <Download className="w-3.5 h-3.5 text-[#BEF264]" />
            <span>Export My Data (JSON)</span>
          </button>

          <button
            onClick={() => void runDataAction(onClearDemoData, 'Sample transactions and sample memories cleared.')}
            disabled={dataBusy || demoCount === 0}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-slate-200 text-xs font-semibold text-[#0A0F1E] hover:bg-slate-50 disabled:opacity-40"
          >
            <Trash2 className="w-3.5 h-3.5 text-rose-600" />
            <span>Clear Sample Data</span>
          </button>

          <button
            onClick={() => void runDataAction(onRestoreDemoData, 'Sample dataset restored alongside your personal entries.')}
            disabled={dataBusy}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-slate-200 text-xs font-semibold text-[#0A0F1E] hover:bg-slate-50 disabled:opacity-40"
          >
            <RotateCcw className="w-3.5 h-3.5 text-[#059669]" />
            <span>Restore Sample Dataset</span>
          </button>

          <button
            onClick={() => void runDataAction(onClearConversations, 'AI Money Assistant conversation history cleared.')}
            disabled={dataBusy}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-40"
          >
            <span>Clear AI Chat History</span>
          </button>
        </div>

        <div className="pt-4 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-xs font-semibold text-rose-700">Delete Account Permanently</p>
            <p className="text-[11px] text-slate-500">
              Removes your login, active sessions, bank links, receipts, simulations, and transactions permanently.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowDeleteModal(true)}
            className="px-4 py-2 rounded-xl border border-rose-200 bg-rose-50 text-xs font-semibold text-rose-700 hover:bg-rose-100"
          >
            Delete My Account
          </button>
        </div>
      </section>

      {showDeleteModal && (
        <div className="fixed inset-0 z-50 bg-[#0A0F1E]/60 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={(e) => void handleDeleteAccountSubmit(e)}
            className="w-full max-w-md rounded-2xl bg-white border border-slate-200 p-6 space-y-4 shadow-xl"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-rose-700">
                <AlertTriangle className="w-5 h-5" />
                <h3 className="font-display font-bold text-base">Delete BioSpend AI Account</h3>
              </div>
              <button type="button" onClick={() => setShowDeleteModal(false)} className="text-slate-400">
                <X className="w-5 h-5" />
              </button>
            </div>

            <p className="text-xs text-slate-600 leading-relaxed">
              This permanently erases your isolated BioSpend AI account and cannot be undone. Export your data first if you want a backup.
            </p>

            {security.authProvider !== 'google' && (
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Current Password</label>
                <input
                  type="password"
                  required
                  value={deletePassword}
                  onChange={(e) => setDeletePassword(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm"
                />
              </div>
            )}

            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Type <code className="font-mono font-bold">DELETE</code> to confirm
              </label>
              <input
                type="text"
                required
                value={deleteConfirmText}
                onChange={(e) => setDeleteConfirmText(e.target.value)}
                placeholder="DELETE"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm font-mono"
              />
            </div>

            <div className="flex justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setShowDeleteModal(false)}
                className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-medium text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={deleteBusy || deleteConfirmText !== 'DELETE'}
                className="px-4 py-2 rounded-xl bg-rose-600 text-white text-xs font-semibold hover:bg-rose-700 disabled:opacity-40"
              >
                {deleteBusy ? 'Deleting...' : 'Permanently Delete Account'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
