import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Fingerprint,
  Loader2,
  Mail,
  Shield,
  Smartphone,
} from 'lucide-react';
import { api } from '../services/api';
import type {
  AccountSecuritySummary,
  ProviderCapabilities,
  VerificationEvent,
} from '../types/finance';
import { formatShortDate, formatTime } from '../utils/formatters';

interface VerificationPageProps {
  security: AccountSecuritySummary;
  history: VerificationEvent[];
  capabilities: ProviderCapabilities | null;
  onVerificationUpdated: (payload: {
    security: AccountSecuritySummary;
    verificationHistory?: VerificationEvent[];
  }) => void;
}

export function VerificationPage({
  security,
  history,
  capabilities,
  onVerificationUpdated,
}: VerificationPageProps) {
  const [phoneInput, setPhoneInput] = useState(security.phoneNumber || '');
  const [otpInput, setOtpInput] = useState('');
  const [otpSent, setOtpSent] = useState(false);

  const [emailTokenInput, setEmailTokenInput] = useState('');
  const [kycConsent, setKycConsent] = useState(security.kycConsentGranted);

  const [busyTrack, setBusyTrack] = useState<'email' | 'phone_req' | 'phone_conf' | 'kyc' | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setPhoneInput(security.phoneNumber || '');
    setKycConsent(security.kycConsentGranted);
  }, [security.phoneNumber, security.kycConsentGranted]);

  async function handleResendEmail() {
    setError(null);
    setNotice(null);
    setBusyTrack('email');
    try {
      const res = await api.resendEmailVerification();
      setNotice(res.note);
      onVerificationUpdated({
        security: res.security,
        verificationHistory: res.verificationHistory,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to send verification email.');
    } finally {
      setBusyTrack(null);
    }
  }

  async function handleManualEmailToken(e: React.FormEvent) {
    e.preventDefault();
    if (!emailTokenInput.trim()) return;
    setError(null);
    setNotice(null);
    setBusyTrack('email');
    try {
      const res = await api.verifyEmailToken(emailTokenInput.trim());
      setEmailTokenInput('');
      setNotice(`Email ${res.email} verified successfully.`);
      const latest = await api.getVerificationStatus();
      onVerificationUpdated({
        security: latest.security,
        verificationHistory: latest.verificationHistory,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid verification token.');
    } finally {
      setBusyTrack(null);
    }
  }

  async function handleRequestOtp(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setBusyTrack('phone_req');
    try {
      const res = await api.requestPhoneOtp(phoneInput);
      setOtpSent(res.sent);
      setNotice(res.note);
      onVerificationUpdated({
        security: res.security,
        verificationHistory: res.verificationHistory,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to initiate phone OTP.');
    } finally {
      setBusyTrack(null);
    }
  }

  async function handleConfirmOtp(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setBusyTrack('phone_conf');
    try {
      const res = await api.confirmPhoneOtp(otpInput);
      setOtpInput('');
      setNotice('Phone number verified cleanly.');
      onVerificationUpdated({
        security: res.security,
        verificationHistory: res.verificationHistory,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'OTP verification failed.');
    } finally {
      setBusyTrack(null);
    }
  }

  async function handleInitiateKyc() {
    setError(null);
    setNotice(null);
    setBusyTrack('kyc');
    try {
      const res = await api.initiateKyc(kycConsent);
      setNotice(res.note);
      onVerificationUpdated({
        security: res.security,
        verificationHistory: res.verificationHistory,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to start KYC workflow.');
    } finally {
      setBusyTrack(null);
    }
  }

  return (
    <div className="max-w-5xl space-y-6">
      {/* Header & Honest Three-Track Overview */}
      <section className="rounded-2xl bg-[#0A0F1E] text-white p-6 sm:p-8">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-xs font-medium text-[#BEF264]">Trust & Compliance Center</p>
            <h2 className="font-display font-bold text-xl sm:text-2xl text-white mt-1">
              Identity & Contact Verification (Optional)
            </h2>
            <p className="text-xs sm:text-sm text-slate-300 mt-2 max-w-2xl leading-relaxed">
              These verification tracks are completely optional for using BioSpend AI and all Gemini intelligence features. We never simulate approvals or collect BVN, NIN, or passport images unless a licensed external provider is configured.
            </p>
          </div>
        </div>

        <div className="mt-6 grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
          <div className="p-4 rounded-xl bg-white/5 border border-white/10">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-2 font-semibold text-white">
                <Mail className="w-4 h-4 text-[#BEF264]" />
                1. Email Verification
              </span>
              <span
                className={`px-2 py-0.5 rounded font-medium ${
                  security.emailVerified
                    ? 'bg-emerald-500/20 text-emerald-300'
                    : capabilities?.emailDelivery.configured
                    ? 'bg-amber-500/20 text-amber-200'
                    : 'bg-slate-600/40 text-slate-300'
                }`}
              >
                {security.emailVerified
                  ? 'Verified'
                  : capabilities?.emailDelivery.configured
                  ? 'Unverified'
                  : 'Optional · Unavailable'}
              </span>
            </div>
            <p className="text-slate-300 mt-2 truncate">{security.email}</p>
          </div>

          <div className="p-4 rounded-xl bg-white/5 border border-white/10">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-2 font-semibold text-white">
                <Smartphone className="w-4 h-4 text-[#BEF264]" />
                2. Phone Verification
              </span>
              <span
                className={`px-2 py-0.5 rounded font-medium ${
                  security.phoneVerified
                    ? 'bg-emerald-500/20 text-emerald-300'
                    : capabilities?.phoneOtp.configured
                    ? 'bg-amber-500/20 text-amber-200'
                    : 'bg-slate-600/40 text-slate-300'
                }`}
              >
                {security.phoneVerified
                  ? 'Verified'
                  : capabilities?.phoneOtp.configured
                  ? 'Not Verified'
                  : 'Optional · Unavailable'}
              </span>
            </div>
            <p className="text-slate-300 mt-2">{security.phoneNumber || 'Optional — no phone linked'}</p>
          </div>

          <div className="p-4 rounded-xl bg-white/5 border border-white/10">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-2 font-semibold text-white">
                <Fingerprint className="w-4 h-4 text-[#BEF264]" />
                3. Government KYC (Optional)
              </span>
              <span
                className={`px-2 py-0.5 rounded font-medium ${
                  security.kycStatus === 'verified'
                    ? 'bg-emerald-500/20 text-emerald-300'
                    : 'bg-slate-600/40 text-slate-200'
                }`}
              >
                {security.kycStatus === 'verified'
                  ? 'Verified'
                  : security.kycStatus === 'initiated'
                  ? 'In Progress'
                  : capabilities?.kyc.configured
                  ? 'Optional · Not Started'
                  : 'Unavailable'}
              </span>
            </div>
            <p className="text-slate-300 mt-2">
              {capabilities?.kyc.configured ? capabilities.kyc.provider : 'Pending provider configuration'}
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

      {/* Track 1: Email Verification */}
      <section className="rounded-2xl bg-white border border-slate-200 p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Mail className="w-5 h-5 text-[#10B981]" />
            <div>
              <h3 className="font-display font-semibold text-base text-[#0A0F1E]">Email Verification (Optional)</h3>
              <p className="text-xs text-slate-500">
                Status: {capabilities?.emailDelivery.provider || 'Unavailable (Optional)'}
              </p>
            </div>
          </div>
          {!security.emailVerified && capabilities?.emailDelivery.configured && (
            <button
              type="button"
              onClick={() => void handleResendEmail()}
              disabled={busyTrack === 'email'}
              className="px-4 py-2 rounded-xl bg-[#0A0F1E] text-white text-xs font-semibold hover:bg-[#111936] disabled:opacity-50 inline-flex items-center gap-2"
            >
              {busyTrack === 'email' && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>Send Verification Email</span>
            </button>
          )}
        </div>

        {security.emailVerified ? (
          <p className="text-xs text-[#059669] bg-emerald-50 border border-emerald-200 rounded-xl px-4 py-3">
            Verified on {security.emailVerifiedAt ? formatShortDate(security.emailVerifiedAt) : 'record'} for {security.email}.
          </p>
        ) : capabilities?.emailDelivery.configured ? (
          <div className="space-y-3">
            <p className="text-xs text-slate-600 leading-relaxed">
              {capabilities.emailDelivery.note}
            </p>
            <form onSubmit={(e) => void handleManualEmailToken(e)} className="flex flex-wrap gap-2">
              <input
                type="text"
                value={emailTokenInput}
                onChange={(e) => setEmailTokenInput(e.target.value)}
                placeholder="Paste email verification token if received"
                className="flex-1 min-w-[220px] px-3.5 py-2 rounded-xl border border-slate-200 text-xs font-mono"
              />
              <button
                type="submit"
                disabled={busyTrack === 'email' || !emailTokenInput.trim()}
                className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-[#0A0F1E] hover:bg-slate-50 disabled:opacity-40"
              >
                Verify Token
              </button>
            </form>
          </div>
        ) : (
          <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-600">
            <span className="font-semibold text-[#0A0F1E]">Optional / Unavailable:</span> Outbound email verification is optional and activates automatically if Resend (`RESEND_API_KEY`) is configured. Your BioSpend AI account is fully usable without it.
          </div>
        )}
      </section>

      {/* Track 2: Phone OTP Verification */}
      <section className="rounded-2xl bg-white border border-slate-200 p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Smartphone className="w-5 h-5 text-[#10B981]" />
            <div>
              <h3 className="font-display font-semibold text-base text-[#0A0F1E]">Phone Number Verification (Optional)</h3>
              <p className="text-xs text-slate-500">
                Status: {capabilities?.phoneOtp.provider || 'Unavailable (Optional)'}
              </p>
            </div>
          </div>
        </div>

        {!capabilities?.phoneOtp.configured ? (
          <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-600">
            <span className="font-semibold text-[#0A0F1E]">Optional / Unavailable:</span> SMS verification activates automatically only when Twilio or Termii credentials are configured. BioSpend AI never simulates SMS OTP verification.
          </div>
        ) : (
          <>
            <form onSubmit={(e) => void handleRequestOtp(e)} className="flex flex-wrap gap-3 items-end">
              <div className="flex-1 min-w-[220px]">
                <label className="block text-xs font-medium text-slate-600 mb-1">Phone Number (E.164 international format)</label>
                <input
                  type="tel"
                  value={phoneInput}
                  onChange={(e) => setPhoneInput(e.target.value)}
                  placeholder="+2348012345678 or +447700900123"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm font-mono"
                />
              </div>
              <button
                type="submit"
                disabled={busyTrack === 'phone_req' || !phoneInput.trim()}
                className="px-4 py-2.5 rounded-xl bg-[#0A0F1E] text-white text-xs font-semibold hover:bg-[#111936] disabled:opacity-50 inline-flex items-center gap-2"
              >
                {busyTrack === 'phone_req' && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>Request SMS OTP</span>
              </button>
            </form>

            {otpSent && !security.phoneVerified && (
              <form onSubmit={(e) => void handleConfirmOtp(e)} className="flex flex-wrap gap-3 items-end pt-2 border-t border-slate-100">
                <div className="w-48">
                  <label className="block text-xs font-medium text-slate-600 mb-1">6-digit SMS Code</label>
                  <input
                    type="text"
                    value={otpInput}
                    onChange={(e) => setOtpInput(e.target.value)}
                    placeholder="123456"
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-sm font-mono"
                  />
                </div>
                <button
                  type="submit"
                  disabled={busyTrack === 'phone_conf' || !otpInput.trim()}
                  className="px-4 py-2 rounded-xl bg-[#059669] text-white text-xs font-semibold hover:bg-[#047857] disabled:opacity-50"
                >
                  Confirm Code
                </button>
              </form>
            )}
          </>
        )}
      </section>

      {/* Track 3: Optional Government Identity Verification (KYC) */}
      <section className="rounded-2xl bg-white border border-slate-200 p-6 space-y-4">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-start gap-2.5">
            <Shield className="w-5 h-5 text-[#0A0F1E] mt-0.5" />
            <div>
              <h3 className="font-display font-semibold text-base text-[#0A0F1E]">
                Government Identity Verification (KYC · Optional)
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Status: {capabilities?.kyc.provider || 'Unavailable · Pending Provider Configuration'}
              </p>
            </div>
          </div>
        </div>

        <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-700 space-y-2 leading-relaxed">
          <p className="font-semibold text-[#0A0F1E]">Data Minimization & Privacy Guarantee</p>
          <p>
            BioSpend AI does <strong>not</strong> ask for, collect, or store BVN, NIN, passport numbers, or government ID photos in our database. Sensitive KYC checks run strictly through an external licensed verification provider (Smile Identity, Dojah, or Persona) when configured.
          </p>
          {!capabilities?.kyc.configured && (
            <p className="text-slate-600">
              Current availability: <strong>Unavailable / Pending Provider Configuration</strong>. This step is optional and never blocks dashboard or Gemini AI features.
            </p>
          )}
        </div>

        {capabilities?.kyc.configured && (
          <>
            <label className="flex items-start gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={kycConsent}
                onChange={(e) => setKycConsent(e.target.checked)}
                className="w-4 h-4 mt-0.5 accent-[#0A0F1E]"
              />
              <span className="text-xs text-slate-700 leading-relaxed">
                I have read the privacy disclosure and consent to share only minimum required session metadata with {capabilities.kyc.provider}. I understand this step is optional and can be withdrawn anytime.
              </span>
            </label>

            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => void handleInitiateKyc()}
                disabled={busyTrack === 'kyc' || !kycConsent}
                className="px-4 py-2.5 rounded-xl bg-[#0A0F1E] text-white text-xs font-semibold hover:bg-[#111936] disabled:opacity-40 inline-flex items-center gap-2"
              >
                {busyTrack === 'kyc' && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>Start Hosted Verification ({capabilities.kyc.provider})</span>
              </button>
            </div>
          </>
        )}
      </section>

      {/* Verification History */}
      <section className="rounded-2xl bg-white border border-slate-200 overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-100 flex items-center gap-2">
          <Clock className="w-4 h-4 text-slate-500" />
          <h3 className="font-display font-semibold text-sm text-[#0A0F1E]">Verification History</h3>
        </div>
        {history.length === 0 ? (
          <p className="px-6 py-8 text-xs text-slate-500 text-center">
            No verification events recorded yet for your account.
          </p>
        ) : (
          <div className="divide-y divide-slate-100">
            {history.map((ev) => (
              <div key={ev.id} className="px-6 py-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
                <div>
                  <p className="font-semibold text-[#0A0F1E]">
                    {ev.track === 'email'
                      ? 'Email Verification'
                      : ev.track === 'phone'
                      ? 'Phone SMS OTP'
                      : 'Government KYC'}{' '}
                    · <span className="font-normal text-slate-600">{ev.provider}</span>
                  </p>
                  <p className="text-slate-500 mt-0.5">{ev.detail}</p>
                </div>
                <div className="text-right shrink-0">
                  <span className="inline-block px-2 py-0.5 rounded bg-slate-100 text-[#0A0F1E] font-medium">
                    {ev.status.replace(/_/g, ' ')}
                  </span>
                  <p className="text-[11px] text-slate-400 mt-0.5">
                    {formatShortDate(ev.timestamp.slice(0, 10))} {formatTime(ev.timestamp)}
                  </p>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
