import { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  Mail,
  ShieldCheck,
  UserPlus,
} from 'lucide-react';
import { api, setApiAuthToken } from '../services/api';
import type {
  AccountSecuritySummary,
  BioSpendState,
  ProviderCapabilities,
} from '../types/finance';

interface AuthScreenProps {
  capabilities: ProviderCapabilities | null;
  initialVerifyToken?: string | null;
  initialResetToken?: string | null;
  onAuthenticated: (payload: {
    token: string;
    security: AccountSecuritySummary;
    workspace: BioSpendState;
    deliveryNote?: string;
  }) => void;
}

type AuthView = 'login' | 'register' | 'forgot' | 'reset' | '2fa';

declare global {
  interface Window {
    google?: {
      accounts?: {
        id?: {
          initialize: (cfg: {
            client_id: string;
            callback: (resp: { credential?: string }) => void;
          }) => void;
          renderButton: (
            el: HTMLElement,
            opts: Record<string, unknown>
          ) => void;
        };
      };
    };
  }
}

export function AuthScreen({
  capabilities,
  initialVerifyToken,
  initialResetToken,
  onAuthenticated,
}: AuthScreenProps) {
  const [view, setView] = useState<AuthView>(initialResetToken ? 'reset' : 'login');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPw, setShowPw] = useState(false);

  const [challengeToken, setChallengeToken] = useState('');
  const [twoFactorCode, setTwoFactorCode] = useState('');
  const [resetToken, setResetToken] = useState(initialResetToken || '');
  const [newPassword, setNewPassword] = useState('');

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Process ?verifyToken=... from verification link automatically if opened
  useEffect(() => {
    if (!initialVerifyToken) return;
    setBusy(true);
    api
      .verifyEmailToken(initialVerifyToken)
      .then((res) => {
        setNotice(`Email ${res.email} is now verified. Sign in to access your BioSpend AI account.`);
        window.history.replaceState({}, '', '/');
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : 'Unable to verify email token.');
      })
      .finally(() => setBusy(false));
  }, [initialVerifyToken]);

  // Load Google Identity Services button ONLY if GOOGLE_CLIENT_ID is actually configured
  useEffect(() => {
    if (!capabilities?.googleSignIn.configured || !capabilities.googleSignIn.clientId) return;
    if (view !== 'login' && view !== 'register') return;

    const scriptId = 'google-gsi-script';
    const renderGsi = () => {
      const container = document.getElementById('biospend-google-btn');
      if (!container || !window.google?.accounts?.id) return;
      container.innerHTML = '';
      window.google.accounts.id.initialize({
        client_id: capabilities.googleSignIn.clientId!,
        callback: async (resp) => {
          if (!resp.credential) return;
          setError(null);
          setBusy(true);
          try {
            const res = await api.loginWithGoogle(resp.credential);
            if (res.requires2fa && res.challengeToken) {
              setChallengeToken(res.challengeToken);
              setView('2fa');
            } else if (res.token && res.security && res.workspace) {
              setApiAuthToken(res.token);
              onAuthenticated({
                token: res.token,
                security: res.security,
                workspace: res.workspace,
              });
            }
          } catch (err) {
            setError(err instanceof Error ? err.message : 'Google sign-in failed.');
          } finally {
            setBusy(false);
          }
        },
      });
      window.google.accounts.id.renderButton(container, {
        theme: 'outline',
        size: 'large',
        width: 340,
      });
    };

    if (document.getElementById(scriptId)) {
      renderGsi();
      return;
    }

    const script = document.createElement('script');
    script.id = scriptId;
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    script.onload = renderGsi;
    document.head.appendChild(script);
  }, [capabilities, view, onAuthenticated]);

  async function handleLoginSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const res = await api.login({ email, password });
      if (res.requires2fa && res.challengeToken) {
        setChallengeToken(res.challengeToken);
        setView('2fa');
        return;
      }
      if (res.token && res.security && res.workspace) {
        setApiAuthToken(res.token);
        onAuthenticated({
          token: res.token,
          security: res.security,
          workspace: res.workspace,
        });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign in failed.');
    } finally {
      setBusy(false);
    }
  }

  async function handleRegisterSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const res = await api.register({ fullName, email, password });
      setApiAuthToken(res.token);
      onAuthenticated({
        token: res.token,
        security: res.security,
        workspace: res.workspace,
        deliveryNote: res.emailVerificationDelivery?.note,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Registration failed.');
    } finally {
      setBusy(false);
    }
  }

  async function handle2faSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const res = await api.verify2faLogin({ challengeToken, code: twoFactorCode });
      setApiAuthToken(res.token);
      onAuthenticated({
        token: res.token,
        security: res.security,
        workspace: res.workspace,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Two-factor verification failed.');
    } finally {
      setBusy(false);
    }
  }

  async function handleForgotSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const res = await api.forgotPassword(email);
      setNotice(res.message);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to process password reset request.');
    } finally {
      setBusy(false);
    }
  }

  async function handleResetSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const res = await api.resetPassword({ token: resetToken, newPassword });
      setNotice(res.message);
      setView('login');
      window.history.replaceState({}, '', '/');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reset password.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#0A0F1E] text-white flex flex-col lg:flex-row">
      {/* Left Brand Showcase */}
      <div className="lg:w-5/12 p-8 sm:p-12 flex flex-col justify-between bg-gradient-to-br from-[#0A0F1E] via-[#111936] to-[#0A0F1E] border-b lg:border-b-0 lg:border-r border-white/10">
        <div>
          <div className="flex items-center gap-3">
            <span className="flex items-center justify-center w-10 h-10 rounded-xl bg-[#BEF264] text-[#0A0F1E] shrink-0">
              <svg viewBox="0 0 24 24" className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2.3">
                <path d="M19 4C11 4 6 9 6 17C14 17 19 12 19 4Z" strokeLinecap="round" strokeLinejoin="round" />
                <path d="M5 19C8 15 11.5 12.5 15.5 9.5" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </span>
            <div>
              <h1 className="font-display font-bold text-xl tracking-tight text-white">BioSpend AI</h1>
              <p className="text-xs text-[#BEF264]">Understand your spending. Care for your financial future.</p>
            </div>
          </div>

          <h2 className="font-display font-bold text-3xl sm:text-4xl text-white mt-10 leading-tight">
            Private financial intelligence built around your currency and goals.
          </h2>
          <p className="text-sm text-slate-300 mt-4 leading-relaxed max-w-md">
            Every BioSpend AI account is completely isolated. Analyse receipts with Gemini Vision, ask voice or text money questions, compare spending futures, and inspect Open Banking integrations safely.
          </p>
        </div>

        <div className="mt-10 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs text-slate-300">
          <div className="p-3.5 rounded-xl bg-white/5 border border-white/10">
            <p className="font-semibold text-white flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-[#10B981]" />
              Isolated Accounts
            </p>
            <p className="mt-1 text-slate-400">
              Per-user sessions, scrypt password protection, optional authenticator 2FA, and full data export or deletion.
            </p>
          </div>
          <div className="p-3.5 rounded-xl bg-white/5 border border-white/10">
            <p className="font-semibold text-white flex items-center gap-1.5">
              <Lock className="w-4 h-4 text-[#BEF264]" />
              Minimum AI Context
            </p>
            <p className="mt-1 text-slate-400">
              Granular AI sharing permissions strip personal IDs and email addresses before calling Gemini.
            </p>
          </div>
        </div>
      </div>

      {/* Right Interactive Auth Card */}
      <div className="flex-1 bg-[#F8FAFC] text-[#0A0F1E] flex items-center justify-center p-6 sm:p-10">
        <div className="w-full max-w-md rounded-2xl bg-white border border-slate-200 p-6 sm:p-8 shadow-sm space-y-6">
          {(view === 'login' || view === 'register') && (
            <div className="grid grid-cols-2 p-1 bg-slate-100 rounded-xl">
              <button
                type="button"
                onClick={() => {
                  setView('login');
                  setError(null);
                  setNotice(null);
                }}
                className={`py-2 rounded-lg text-xs font-semibold transition-colors ${
                  view === 'login' ? 'bg-white text-[#0A0F1E] shadow-xs' : 'text-slate-600'
                }`}
              >
                Sign In
              </button>
              <button
                type="button"
                onClick={() => {
                  setView('register');
                  setError(null);
                  setNotice(null);
                }}
                className={`py-2 rounded-lg text-xs font-semibold transition-colors ${
                  view === 'register' ? 'bg-white text-[#0A0F1E] shadow-xs' : 'text-slate-600'
                }`}
              >
                Create Account
              </button>
            </div>
          )}

          {notice && (
            <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-[#059669] flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{notice}</span>
            </div>
          )}

          {error && (
            <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {view === 'login' && (
            <form onSubmit={(e) => void handleLoginSubmit(e)} className="space-y-4">
              <div>
                <h3 className="font-display font-bold text-xl text-[#0A0F1E]">Welcome back</h3>
                <p className="text-xs text-slate-500 mt-1">Sign in to access your private financial intelligence workspace.</p>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Email address</label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
                    className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-slate-200 text-sm text-[#0A0F1E]"
                  />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-medium text-slate-600">Password</label>
                  <button
                    type="button"
                    onClick={() => {
                      setView('forgot');
                      setError(null);
                      setNotice(null);
                    }}
                    className="text-xs font-medium text-[#059669] hover:underline"
                  >
                    Forgot password?
                  </button>
                </div>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type={showPw ? 'text' : 'password'}
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter your password"
                    className="w-full pl-10 pr-10 py-2.5 rounded-xl border border-slate-200 text-sm text-[#0A0F1E]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPw((v) => !v)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                    aria-label={showPw ? 'Hide password' : 'Show password'}
                  >
                    {showPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={busy}
                className="w-full py-2.5 px-4 rounded-xl bg-[#0A0F1E] text-white text-sm font-semibold hover:bg-[#111936] disabled:opacity-50 inline-flex items-center justify-center gap-2"
              >
                {busy && <Loader2 className="w-4 h-4 animate-spin text-[#BEF264]" />}
                <span>Sign In</span>
              </button>
            </form>
          )}

          {view === 'register' && (
            <form onSubmit={(e) => void handleRegisterSubmit(e)} className="space-y-4">
              <div>
                <h3 className="font-display font-bold text-xl text-[#0A0F1E]">Create your BioSpend AI account</h3>
                <p className="text-xs text-slate-500 mt-1">Your financial records stay isolated strictly to your login.</p>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Full name</label>
                <input
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="e.g. Amina Yusuf"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm text-[#0A0F1E]"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Email address</label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm text-[#0A0F1E]"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Password</label>
                <div className="relative">
                  <input
                    type={showPw ? 'text' : 'password'}
                    required
                    minLength={8}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Minimum 8 chars with letter + number"
                    className="w-full px-3.5 pr-10 py-2.5 rounded-xl border border-slate-200 text-sm text-[#0A0F1E]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPw((v) => !v)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                    aria-label={showPw ? 'Hide password' : 'Show password'}
                  >
                    {showPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
                <p className="text-[11px] text-slate-500 mt-1">Use at least 8 characters including letters and numbers.</p>
              </div>

              <button
                type="submit"
                disabled={busy}
                className="w-full py-2.5 px-4 rounded-xl bg-[#0A0F1E] text-white text-sm font-semibold hover:bg-[#111936] disabled:opacity-50 inline-flex items-center justify-center gap-2"
              >
                {busy ? <Loader2 className="w-4 h-4 animate-spin text-[#BEF264]" /> : <UserPlus className="w-4 h-4 text-[#BEF264]" />}
                <span>Create Account & Continue</span>
              </button>
            </form>
          )}

          {view === '2fa' && (
            <form onSubmit={(e) => void handle2faSubmit(e)} className="space-y-4">
              <div className="flex items-center gap-2.5">
                <KeyRound className="w-5 h-5 text-[#10B981]" />
                <h3 className="font-display font-bold text-lg text-[#0A0F1E]">Two-Factor Verification</h3>
              </div>
              <p className="text-xs text-slate-600">
                Enter the 6-digit code from your authenticator app (or one of your backup recovery codes).
              </p>
              <input
                type="text"
                required
                value={twoFactorCode}
                onChange={(e) => setTwoFactorCode(e.target.value)}
                placeholder="123456 or XXXX-XXXX"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm font-mono tracking-wider text-center text-[#0A0F1E]"
              />
              <div className="flex items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={() => {
                    setView('login');
                    setTwoFactorCode('');
                    setError(null);
                  }}
                  className="text-xs text-slate-500 hover:text-[#0A0F1E]"
                >
                  Back to Sign In
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="px-5 py-2.5 rounded-xl bg-[#0A0F1E] text-white text-xs font-semibold hover:bg-[#111936] disabled:opacity-50"
                >
                  {busy ? 'Verifying...' : 'Verify & Sign In'}
                </button>
              </div>
            </form>
          )}

          {view === 'forgot' && (
            <form onSubmit={(e) => void handleForgotSubmit(e)} className="space-y-4">
              <div>
                <h3 className="font-display font-bold text-xl text-[#0A0F1E]">Reset your password</h3>
                <p className="text-xs text-slate-500 mt-1">
                  {capabilities?.emailDelivery.configured
                    ? 'Enter your account email and we will send you a secure reset link.'
                    : 'Outbound email password reset links are currently unavailable because no email provider is configured. Signed-in users can update their password under Settings → Security.'}
                </p>
              </div>
              {capabilities?.emailDelivery.configured && (
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm text-[#0A0F1E]"
                />
              )}
              <div className="flex items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={() => {
                    setView('login');
                    setError(null);
                    setNotice(null);
                  }}
                  className="text-xs font-medium text-slate-600 hover:text-[#0A0F1E]"
                >
                  Back to Sign In
                </button>
                {capabilities?.emailDelivery.configured && (
                  <button
                    type="submit"
                    disabled={busy}
                    className="px-5 py-2.5 rounded-xl bg-[#0A0F1E] text-white text-xs font-semibold hover:bg-[#111936] disabled:opacity-50"
                  >
                    {busy ? 'Sending...' : 'Request Reset Link'}
                  </button>
                )}
              </div>
            </form>
          )}

          {view === 'reset' && (
            <form onSubmit={(e) => void handleResetSubmit(e)} className="space-y-4">
              <div>
                <h3 className="font-display font-bold text-xl text-[#0A0F1E]">Choose a new password</h3>
                <p className="text-xs text-slate-500 mt-1">Enter your new strong password to complete the reset.</p>
              </div>
              <input
                type="text"
                required
                value={resetToken}
                onChange={(e) => setResetToken(e.target.value)}
                placeholder="Reset token"
                className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-xs font-mono text-slate-600"
              />
              <input
                type="password"
                required
                minLength={8}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="New password (8+ chars, letter & number)"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm text-[#0A0F1E]"
              />
              <button
                type="submit"
                disabled={busy}
                className="w-full py-2.5 px-4 rounded-xl bg-[#0A0F1E] text-white text-sm font-semibold hover:bg-[#111936] disabled:opacity-50"
              >
                {busy ? 'Updating...' : 'Update Password'}
              </button>
            </form>
          )}

          {/* Google Sign-In Section — shown strictly when OAuth is configured */}
          {capabilities?.googleSignIn.configured && (view === 'login' || view === 'register') && (
            <div className="pt-4 border-t border-slate-100 space-y-2.5">
              <div className="flex flex-col items-center">
                <div id="biospend-google-btn" />
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
