import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  Link2,
  Loader2,
  Lock,
  RefreshCw,
  ShieldAlert,
  Unlink,
  X,
} from 'lucide-react';
import { api } from '../services/api';
import type {
  ActivityLogEntry,
  BankConnectionRecord,
  FinancialInstitution,
  ProviderCapabilities,
  Transaction,
} from '../types/finance';
import { formatMoney, formatShortDate, formatTime } from '../utils/formatters';

interface BankConnectionsPageProps {
  connections: BankConnectionRecord[];
  capabilities: ProviderCapabilities | null;
  onBankUpdated: (payload: {
    bankConnections: BankConnectionRecord[];
    transactions?: Transaction[];
    activityLog?: ActivityLogEntry[];
  }) => void;
}

export function BankConnectionsPage({
  connections,
  capabilities,
  onBankUpdated,
}: BankConnectionsPageProps) {
  const [institutions, setInstitutions] = useState<FinancialInstitution[]>([]);
  const [countryFilter, setCountryFilter] = useState('All');
  const [search, setSearch] = useState('');

  const [selectedInst, setSelectedInst] = useState<FinancialInstitution | null>(null);
  const [consentReadOnly, setConsentReadOnly] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .getBankInstitutions()
      .then((res) => setInstitutions(res.institutions))
      .catch(() => {});
  }, []);

  const openBankingConfigured = Boolean(capabilities?.openBanking.configured);

  const countries = useMemo(() => {
    const set = new Set(institutions.map((i) => i.country));
    return ['All', ...Array.from(set)];
  }, [institutions]);

  const filteredInstitutions = useMemo(() => {
    const q = search.trim().toLowerCase();
    return institutions.filter((inst) => {
      if (countryFilter !== 'All' && inst.country !== countryFilter) return false;
      if (q && !`${inst.name} ${inst.currency} ${inst.country}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [institutions, countryFilter, search]);

  async function handleConfirmConnect() {
    if (!selectedInst || !openBankingConfigured) return;
    setError(null);
    setNotice(null);
    setBusyId(selectedInst.id);
    try {
      const res = await api.connectBankAccount({
        institutionId: selectedInst.id,
        mode: 'live',
        consentReadOnly,
      });
      onBankUpdated({
        bankConnections: res.bankConnections,
        transactions: res.transactions,
        activityLog: res.activityLog,
      });
      setNotice(`Connected ${res.connection.institutionName} (${res.connection.currency}) in read-only mode.`);
      setSelectedInst(null);
      setConsentReadOnly(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to link bank account.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleSync(id: string) {
    setError(null);
    setNotice(null);
    setBusyId(id);
    try {
      const res = await api.syncBankConnection(id);
      onBankUpdated({
        bankConnections: connections.map((c) => (c.id === id ? res.connection : c)),
        transactions: res.transactions,
      });
      setNotice(
        `Synced ${res.connection.institutionName}: ${res.addedCount} new transaction(s) imported, ${res.skippedDuplicates} duplicate(s) skipped.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sync failed.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleRevoke(conn: BankConnectionRecord, mode: 'disconnect' | 'revoke') {
    setError(null);
    setNotice(null);
    setBusyId(conn.id);
    try {
      const res = await api.revokeBankConnection(conn.id, {
        mode,
        removeImportedTransactions: mode === 'revoke',
      });
      onBankUpdated({
        bankConnections: res.bankConnections,
        transactions: res.transactions,
        activityLog: res.activityLog,
      });
      setNotice(
        mode === 'revoke'
          ? `Revoked read-only access for ${conn.institutionName} and removed its imported transactions.`
          : `Disconnected ${conn.institutionName}. Historical transactions remain in your ledger.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update connection status.');
    } finally {
      setBusyId(null);
    }
  }

  const activeConnections = connections.filter((c) => c.status === 'connected');
  const inactiveConnections = connections.filter((c) => c.status !== 'connected');

  return (
    <div className="max-w-5xl space-y-6">
      {/* Honest Open Banking Availability Disclosure */}
      <section className="rounded-2xl bg-[#0A0F1E] text-white p-6 sm:p-8 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-xs font-medium text-[#BEF264]">Open Banking Architecture (Optional)</p>
            <h2 className="font-display font-bold text-xl sm:text-2xl text-white mt-1">
              Bank Account Connections
            </h2>
            <p className="text-xs sm:text-sm text-slate-300 mt-2 max-w-2xl leading-relaxed">
              BioSpend AI supports modular read-only bank connections through licensed providers (Mono or Plaid) when configured. Bank linking is optional—all Gemini financial tools work directly with your transactions, receipts, and sample data.
            </p>
          </div>
          <span
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${
              openBankingConfigured
                ? 'bg-emerald-500/20 text-emerald-300'
                : 'bg-slate-700/70 text-slate-200'
            }`}
          >
            {capabilities?.openBanking.provider || 'Unavailable · Provider Not Configured'}
          </span>
        </div>

        <div className="p-4 rounded-xl bg-white/5 border border-white/10 text-xs text-slate-200 flex items-start gap-3">
          <Lock className="w-4 h-4 text-[#BEF264] shrink-0 mt-0.5" />
          <div>
            <p className="font-semibold text-white">
              {openBankingConfigured ? 'Zero-Credential Read-Only Access' : 'Currently Unavailable'}
            </p>
            <p className="text-slate-300 mt-0.5 leading-relaxed">
              {openBankingConfigured
                ? 'BioSpend AI never asks for your bank password, ATM PIN, OTP, or card security code. Connections operate via hosted read-only Open Banking authorization.'
                : 'Live bank connections are unavailable until a real Open Banking provider (Mono or Plaid) is configured. BioSpend AI never simulates bank connections. Use Transactions or Receipt Intelligence (Gemini Vision) to analyse your spending immediately.'}
            </p>
          </div>
        </div>
      </section>

      {notice && (
        <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-[#059669] flex items-start gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{notice}</span>
        </div>
      )}
      {error && (
        <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700 flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {/* Connected Accounts */}
      <section className="rounded-2xl bg-white border border-slate-200 p-6 space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h3 className="font-display font-semibold text-base text-[#0A0F1E]">
              Connected Accounts ({activeConnections.length})
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Authorized accounts operate strictly in Read-Only scope and can be disconnected or revoked anytime.
            </p>
          </div>
        </div>

        {activeConnections.length === 0 ? (
          <div className="py-8 text-center rounded-xl bg-slate-50 border border-dashed border-slate-200">
            <Building2 className="w-8 h-8 text-slate-400 mx-auto" />
            <p className="text-sm font-medium text-[#0A0F1E] mt-2">
              {openBankingConfigured ? 'No bank accounts connected yet' : 'Bank connections unavailable'}
            </p>
            <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto">
              {openBankingConfigured
                ? 'Select a supported financial institution below to authorize a read-only connection.'
                : 'No real Open Banking provider is configured in this environment. You can add expenses manually, scan receipts with Gemini, or use the sample dataset.'}
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {activeConnections.map((conn) => (
              <div key={conn.id} className="p-5 rounded-xl border border-slate-200 bg-slate-50/70 space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-display font-semibold text-sm text-[#0A0F1E]">{conn.institutionName}</p>
                      <span className="px-2 py-0.5 rounded text-[11px] font-semibold bg-emerald-100 text-[#059669]">
                        READ-ONLY
                      </span>
                    </div>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {conn.accountName} · {conn.accountMask}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="font-mono font-bold text-base text-[#0A0F1E]">
                      {formatMoney(conn.importedBalance, conn.currency)}
                    </p>
                    <p className="text-[11px] font-mono text-slate-500">{conn.currency}</p>
                  </div>
                </div>

                <p className="text-[11px] text-slate-500">
                  {conn.consentNote}{' '}
                  {conn.lastSyncedAt &&
                    `Last synced ${formatShortDate(conn.lastSyncedAt.slice(0, 10))} ${formatTime(conn.lastSyncedAt)}.`}
                </p>

                <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-200">
                  {openBankingConfigured && (
                    <button
                      type="button"
                      onClick={() => void handleSync(conn.id)}
                      disabled={busyId === conn.id}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0A0F1E] text-white text-xs font-medium hover:bg-[#111936] disabled:opacity-50"
                    >
                      {busyId === conn.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
                      <span>Sync Feed</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => void handleRevoke(conn, 'disconnect')}
                    disabled={busyId === conn.id}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-100"
                  >
                    <Unlink className="w-3.5 h-3.5" />
                    <span>Disconnect</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleRevoke(conn, 'revoke')}
                    disabled={busyId === conn.id}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-rose-200 bg-rose-50 text-xs font-medium text-rose-700 hover:bg-rose-100"
                  >
                    <ShieldAlert className="w-3.5 h-3.5" />
                    <span>Revoke Access & Purge</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {inactiveConnections.length > 0 && (
          <div className="pt-3 border-t border-slate-100 space-y-2">
            <p className="text-xs font-medium text-slate-500">Disconnected / Revoked History</p>
            {inactiveConnections.map((conn) => (
              <div key={conn.id} className="flex items-center justify-between text-xs text-slate-500 py-1.5">
                <span>
                  {conn.institutionName} ({conn.currency}) — {conn.status.toUpperCase()}
                </span>
                <span>{conn.revokedAt ? formatShortDate(conn.revokedAt.slice(0, 10)) : ''}</span>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Supported Institutions Directory */}
      <section className="rounded-2xl bg-white border border-slate-200 p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-display font-semibold text-base text-[#0A0F1E]">
              Supported Financial Institutions Directory
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              {openBankingConfigured
                ? 'Select an institution to launch authorized read-only Open Banking access.'
                : 'Institutions activate automatically when a compatible Open Banking provider (Mono or Plaid) is configured.'}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter banks..."
              className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs"
            />
            <select
              value={countryFilter}
              onChange={(e) => setCountryFilter(e.target.value)}
              className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs bg-white"
            >
              {countries.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {filteredInstitutions.map((inst) => (
            <div
              key={inst.id}
              className="p-4 rounded-xl border border-slate-200 flex flex-col justify-between gap-3"
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <p className="font-semibold text-sm text-[#0A0F1E]">{inst.name}</p>
                  <span className="px-2 py-0.5 rounded bg-slate-100 text-[11px] font-mono text-[#0A0F1E]">
                    {inst.currency}
                  </span>
                </div>
                <p className="text-xs text-slate-500 mt-1">
                  {inst.country} · Provider: {inst.provider.toUpperCase()}
                </p>
                <p className="text-[11px] text-slate-400 mt-0.5">{inst.accountTypes.join(', ')}</p>
              </div>
              <button
                type="button"
                disabled={!openBankingConfigured}
                onClick={() => {
                  if (!openBankingConfigured) return;
                  setSelectedInst(inst);
                  setConsentReadOnly(false);
                  setError(null);
                }}
                className={`w-full py-2 px-3 rounded-lg text-xs font-semibold transition-colors inline-flex items-center justify-center gap-1.5 ${
                  openBankingConfigured
                    ? 'bg-[#0A0F1E] text-white hover:bg-[#111936]'
                    : 'bg-slate-100 text-slate-400 cursor-not-allowed'
                }`}
              >
                <Link2 className="w-3.5 h-3.5" />
                <span>{openBankingConfigured ? 'Connect Account' : 'Unavailable · Provider Not Configured'}</span>
              </button>
            </div>
          ))}
        </div>
      </section>

      {/* Live Read-Only Provider Authorization Modal (Active only when Open Banking is configured) */}
      {selectedInst && openBankingConfigured && (
        <div className="fixed inset-0 z-50 bg-[#0A0F1E]/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-lg rounded-2xl bg-white border border-slate-200 p-6 space-y-5 shadow-xl">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-display font-bold text-lg text-[#0A0F1E]">
                  Authorize {selectedInst.name}
                </h3>
                <p className="text-xs text-slate-500">
                  {selectedInst.country} · {selectedInst.currency} · {selectedInst.provider.toUpperCase()} Read-Only Handoff
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedInst(null)}
                className="p-2 rounded-lg text-slate-400 hover:text-slate-700"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-600 space-y-1">
              <p className="font-semibold text-[#0A0F1E]">Read-Only Access Permissions</p>
              <p>• View account balance and account mask only (no money movement or transfers).</p>
              <p>• Import transaction history with automatic duplicate detection.</p>
              <p>• Zero bank passwords, PINs, or OTPs are collected inside BioSpend.</p>
            </div>

            <label className="flex items-start gap-2.5 cursor-pointer text-xs text-slate-700">
              <input
                type="checkbox"
                checked={consentReadOnly}
                onChange={(e) => setConsentReadOnly(e.target.checked)}
                className="w-4 h-4 mt-0.5 accent-[#0A0F1E]"
              />
              <span>
                I grant read-only data permission for {selectedInst.name} via {selectedInst.provider.toUpperCase()} and understand I can revoke access anytime.
              </span>
            </label>

            <div className="flex justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setSelectedInst(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-medium text-slate-700"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmConnect()}
                disabled={!consentReadOnly || busyId === selectedInst.id}
                className="px-5 py-2 rounded-xl bg-[#0A0F1E] text-white text-xs font-semibold hover:bg-[#111936] disabled:opacity-40 inline-flex items-center gap-2"
              >
                {busyId === selectedInst.id && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>Confirm Read-Only Connection</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
