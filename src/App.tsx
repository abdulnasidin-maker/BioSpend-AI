import { useCallback, useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Loader2, MailWarning } from 'lucide-react';
import { AuthScreen } from './components/AuthScreen';
import { OnboardingCurrencyModal } from './components/OnboardingCurrencyModal';
import { Sidebar } from './components/Sidebar';
import { TopBar } from './components/TopBar';
import { AssistantPage } from './pages/AssistantPage';
import { BankConnectionsPage } from './pages/BankConnectionsPage';
import { BehaviourAnalysisPage } from './pages/BehaviourAnalysisPage';
import { DashboardPage } from './pages/DashboardPage';
import { FutureSimulatorPage } from './pages/FutureSimulatorPage';
import { ReceiptIntelligencePage } from './pages/ReceiptIntelligencePage';
import { SettingsPage } from './pages/SettingsPage';
import { TransactionsPage } from './pages/TransactionsPage';
import { VerificationPage } from './pages/VerificationPage';
import { VoiceAssistantPage } from './pages/VoiceAssistantPage';
import { api, setApiAuthToken, setUnauthorizedHandler } from './services/api';
import type {
  AccountSecuritySummary,
  BioSpendState,
  FinancialMemoryItem,
  FutureSimulationInput,
  FxStatePayload,
  PageId,
  ProviderCapabilities,
  Transaction,
  UserProfile,
} from './types/finance';
import { computeMetrics } from './utils/formatters';

export default function App() {
  const [capabilities, setCapabilities] = useState<ProviderCapabilities | null>(null);
  const [capabilitiesLoaded, setCapabilitiesLoaded] = useState(false);

  const [state, setState] = useState<BioSpendState | null>(null);
  const [fx, setFx] = useState<FxStatePayload | null>(null);
  const [activePage, setActivePage] = useState<PageId>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [pendingPrompt, setPendingPrompt] = useState<string | null>(null);
  const [isAnalysingBehaviour, setIsAnalysingBehaviour] = useState(false);
  const [emailBannerNote, setEmailBannerNote] = useState<string | null>(null);

  // Extract ?verifyToken= or ?resetToken= cleanly from SPA query params
  const params = new URLSearchParams(window.location.search);
  const initialVerifyToken = params.get('verifyToken');
  const initialResetToken = params.get('resetToken');

  const clearClientSession = useCallback(() => {
    setApiAuthToken(null);
    setState(null);
    setActivePage('dashboard');
    setEmailBannerNote(null);
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(clearClientSession);
    api
      .getAuthCapabilities()
      .then((caps) => setCapabilities(caps))
      .catch(() => {})
      .finally(() => setCapabilitiesLoaded(true));
    return () => setUnauthorizedHandler(null);
  }, [clearClientSession]);

  const refreshFx = useCallback(
    async (base?: string, force = false) => {
      try {
        const fxData = await api.getFxRates(base || state?.profile.currency || 'NGN', force);
        setFx(fxData);
      } catch {
        // Keep prior FX state gracefully
      }
    },
    [state?.profile.currency]
  );

  const handleAuthenticated = useCallback(
    (payload: {
      token: string;
      security: AccountSecuritySummary;
      workspace: BioSpendState;
      deliveryNote?: string;
    }) => {
      setApiAuthToken(payload.token);
      setState({ ...payload.workspace, security: payload.security });
      setEmailBannerNote(payload.deliveryNote || null);
      void api
        .getFxRates(payload.workspace.profile.currency)
        .then((fxData) => setFx(fxData))
        .catch(() => {});
    },
    []
  );

  const handleLogout = async () => {
    try {
      await api.logout();
    } catch {
      // Clear local session regardless
    } finally {
      clearClientSession();
    }
  };

  if (!capabilitiesLoaded) {
    return (
      <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center">
        <div className="flex items-center gap-3 text-sm font-medium text-slate-600">
          <Loader2 className="w-5 h-5 animate-spin text-[#10B981]" />
          <span>Loading BioSpend AI...</span>
        </div>
      </div>
    );
  }

  if (!state) {
    return (
      <AuthScreen
        capabilities={capabilities}
        initialVerifyToken={initialVerifyToken}
        initialResetToken={initialResetToken}
        onAuthenticated={handleAuthenticated}
      />
    );
  }

  const metrics = computeMetrics(state, fx);
  const security: AccountSecuritySummary = state.security || {
    userId: 'current',
    email: state.profile.email,
    emailVerified: false,
    emailVerifiedAt: null,
    phoneNumber: null,
    phoneVerified: false,
    phoneVerifiedAt: null,
    twoFactorEnabled: false,
    kycStatus: 'not_started',
    kycProvider: null,
    kycConsentGranted: false,
    kycConsentAt: null,
    authProvider: 'password',
    createdAt: new Date().toISOString(),
  };

  const handleQuickAsk = (prompt: string) => {
    setPendingPrompt(prompt);
    setActivePage('assistant');
  };

  const handleSendMessage = async (payload: {
    message?: string;
    audioBase64?: string;
    audioMimeType?: string;
    audioName?: string;
    imageBase64?: string;
    imageMimeType?: string;
    imageName?: string;
  }) => {
    const { userMsg, assistantMsg } = await api.sendAssistantMessage(payload);
    setState((prev) =>
      prev
        ? {
            ...prev,
            conversations: [...prev.conversations, userMsg, assistantMsg].slice(-40),
          }
        : prev
    );
  };

  const handleClearConversations = async () => {
    await api.clearConversations();
    setState((prev) => (prev ? { ...prev, conversations: [] } : prev));
  };

  const handleConverseVoice = async (payload: {
    audioBase64?: string;
    audioMimeType?: string;
    textQuery?: string;
    speakReply?: boolean;
  }) => {
    const turn = await api.converseVoice(payload);
    setState((prev) =>
      prev
        ? {
            ...prev,
            voiceHistory: [{ ...turn, audioWavBase64: undefined }, ...prev.voiceHistory].slice(0, 12),
          }
        : prev
    );
    return turn;
  };

  const handleExtractReceipt = async (payload: {
    imageBase64: string;
    imageMimeType: string;
    fileName?: string;
  }) => {
    const rec = await api.extractReceipt(payload);
    setState((prev) =>
      prev ? { ...prev, receipts: [rec, ...prev.receipts].slice(0, 15) } : prev
    );
    return rec;
  };

  const handleAddTransaction = async (
    tx: Omit<Transaction, 'id' | 'isDemo'> & { allowDuplicate?: boolean }
  ) => {
    const created = await api.addTransaction(tx);
    setState((prev) => {
      if (!prev) return prev;
      const updatedReceipts = created.receiptId
        ? prev.receipts.map((r) => (r.id === created.receiptId ? { ...r, savedToLedger: true } : r))
        : prev.receipts;
      return {
        ...prev,
        transactions: [created, ...prev.transactions],
        receipts: updatedReceipts,
      };
    });
  };

  const handleUpdateTransaction = async (id: string, updates: Partial<Transaction>) => {
    const updated = await api.updateTransaction(id, updates);
    setState((prev) =>
      prev
        ? {
            ...prev,
            transactions: prev.transactions.map((t) => (t.id === id ? updated : t)),
          }
        : prev
    );
  };

  const handleDeleteTransaction = async (id: string) => {
    await api.deleteTransaction(id);
    setState((prev) =>
      prev
        ? {
            ...prev,
            transactions: prev.transactions.filter((t) => t.id !== id),
          }
        : prev
    );
  };

  const handleRunBehaviourAudit = async () => {
    setIsAnalysingBehaviour(true);
    try {
      const report = await api.runBehaviourAnalysis();
      setState((prev) => (prev ? { ...prev, behaviourReport: report } : prev));
    } finally {
      setIsAnalysingBehaviour(false);
    }
  };

  const handleRunSimulation = async (payload: FutureSimulationInput) => {
    const sim = await api.runFutureSimulation(payload);
    setState((prev) =>
      prev ? { ...prev, simulations: [sim, ...prev.simulations].slice(0, 10) } : prev
    );
    return sim;
  };

  const handleUpdateProfile = async (
    updates: Partial<UserProfile> & { startCleanWorkspace?: boolean }
  ) => {
    await api.updateProfile(updates);
    const fullLatest = await api.getState();
    setState(fullLatest);
    if (updates.currency) {
      void refreshFx(fullLatest.profile.currency, false);
    }
  };

  const handleAddMemory = async (item: Omit<FinancialMemoryItem, 'id' | 'updatedAt'>) => {
    const created = await api.addMemory(item);
    setState((prev) => (prev ? { ...prev, memories: [created, ...prev.memories] } : prev));
  };

  const handleUpdateMemory = async (id: string, updates: Partial<FinancialMemoryItem>) => {
    const updated = await api.updateMemory(id, updates);
    setState((prev) =>
      prev
        ? {
            ...prev,
            memories: prev.memories.map((m) => (m.id === id ? updated : m)),
          }
        : prev
    );
  };

  const handleDeleteMemory = async (id: string) => {
    await api.deleteMemory(id);
    setState((prev) =>
      prev
        ? {
            ...prev,
            memories: prev.memories.filter((m) => m.id !== id),
          }
        : prev
    );
  };

  const handleClearDemoData = async () => {
    const nextState = await api.clearDemoData();
    setState(nextState);
  };

  const handleRestoreDemoData = async () => {
    const nextState = await api.restoreDemoData();
    setState(nextState);
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-[#0A0F1E] flex">
      <Sidebar
        activePage={activePage}
        onNavigate={setActivePage}
        profile={state.profile}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
        onLogout={() => void handleLogout()}
      />

      <div className="flex-1 flex flex-col min-w-0">
        <TopBar
          activePage={activePage}
          hasDemoData={metrics.hasDemoData}
          currency={state.profile.currency}
          emailVerified={security.emailVerified}
          emailDeliveryConfigured={Boolean(capabilities?.emailDelivery.configured)}
          onOpenMobileMenu={() => setMobileMenuOpen(true)}
          onNavigate={setActivePage}
        />

        <main className="flex-1 px-4 sm:px-6 lg:px-8 py-6 max-w-[1380px] w-full mx-auto space-y-5">
          {!security.emailVerified &&
            state.profile.onboardingCompleted &&
            Boolean(capabilities?.emailDelivery.configured) && (
              <div className="px-4 py-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <MailWarning className="w-4 h-4 text-amber-700 shrink-0" />
                  <span>
                    Your email ({security.email}) is currently unverified.{' '}
                    {emailBannerNote || 'Open Identity & Verification to check delivery or enter a verification token.'}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setActivePage('verification')}
                  className="font-semibold text-[#0A0F1E] underline underline-offset-4 shrink-0"
                >
                  Open Verification Center
                </button>
              </div>
            )}

          <AnimatePresence mode="wait">
            <motion.div
              key={activePage}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
            >
              {activePage === 'dashboard' && (
                <DashboardPage
                  state={state}
                  fx={fx}
                  onNavigate={setActivePage}
                  onQuickAsk={handleQuickAsk}
                  onRunBehaviourAudit={handleRunBehaviourAudit}
                  isAnalysingBehaviour={isAnalysingBehaviour}
                />
              )}

              {activePage === 'assistant' && (
                <AssistantPage
                  messages={state.conversations}
                  memories={state.memories || []}
                  currency={state.profile.currency}
                  pendingPrompt={pendingPrompt}
                  onConsumePendingPrompt={() => setPendingPrompt(null)}
                  onSendMessage={handleSendMessage}
                  onClearHistory={handleClearConversations}
                  hasDemoData={metrics.hasDemoData}
                  aiContextConsent={state.profile.aiContextConsent}
                  redactSensitiveFields={state.profile.redactSensitiveFields}
                  onToggleConsent={(val) => handleUpdateProfile({ aiContextConsent: val })}
                  onAddMemory={handleAddMemory}
                  onUpdateMemory={handleUpdateMemory}
                  onDeleteMemory={handleDeleteMemory}
                />
              )}

              {activePage === 'voice' && (
                <VoiceAssistantPage
                  history={state.voiceHistory}
                  currency={state.profile.currency}
                  autoSpeak={state.profile.autoSpeakVoice}
                  aiContextConsent={state.profile.aiContextConsent}
                  onToggleAutoSpeak={(val) => handleUpdateProfile({ autoSpeakVoice: val })}
                  onToggleConsent={(val) => handleUpdateProfile({ aiContextConsent: val })}
                  onConverseVoice={handleConverseVoice}
                />
              )}

              {activePage === 'receipts' && (
                <ReceiptIntelligencePage
                  receipts={state.receipts}
                  currency={state.profile.currency}
                  onExtractReceipt={handleExtractReceipt}
                  onSaveToLedger={handleAddTransaction}
                />
              )}

              {activePage === 'behaviour' && (
                <BehaviourAnalysisPage
                  report={state.behaviourReport}
                  currency={state.profile.currency}
                  transactionCount={state.transactions.length}
                  hasDemoData={metrics.hasDemoData}
                  isAnalysing={isAnalysingBehaviour}
                  onRunAudit={handleRunBehaviourAudit}
                  onAskAboutInsight={handleQuickAsk}
                  onNavigate={setActivePage}
                />
              )}

              {activePage === 'simulator' && (
                <FutureSimulatorPage
                  simulations={state.simulations}
                  currency={state.profile.currency}
                  fx={fx}
                  defaultBalance={metrics.availableBalance}
                  defaultUpcomingBills={metrics.upcomingExpenses}
                  defaultNextIncome={state.profile.monthlyIncome}
                  defaultGoalReserve={state.profile.monthlySavingsGoal}
                  onRunSimulation={handleRunSimulation}
                />
              )}

              {activePage === 'transactions' && (
                <TransactionsPage
                  transactions={state.transactions}
                  currency={state.profile.currency}
                  fx={fx}
                  onAddTransaction={handleAddTransaction}
                  onUpdateTransaction={handleUpdateTransaction}
                  onDeleteTransaction={handleDeleteTransaction}
                />
              )}

              {activePage === 'banks' && (
                <BankConnectionsPage
                  connections={state.bankConnections || []}
                  capabilities={capabilities}
                  onBankUpdated={(upd) =>
                    setState((prev) =>
                      prev
                        ? {
                            ...prev,
                            bankConnections: upd.bankConnections,
                            transactions: upd.transactions ?? prev.transactions,
                            activityLog: upd.activityLog ?? prev.activityLog,
                          }
                        : prev
                    )
                  }
                />
              )}

              {activePage === 'verification' && (
                <VerificationPage
                  security={security}
                  history={state.verificationHistory || []}
                  capabilities={capabilities}
                  onVerificationUpdated={(upd) =>
                    setState((prev) =>
                      prev
                        ? {
                            ...prev,
                            security: upd.security,
                            verificationHistory: upd.verificationHistory ?? prev.verificationHistory,
                          }
                        : prev
                    )
                  }
                />
              )}

              {activePage === 'settings' && (
                <SettingsPage
                  profile={state.profile}
                  security={security}
                  capabilities={capabilities}
                  memories={state.memories || []}
                  bankConnections={state.bankConnections || []}
                  activityLog={state.activityLog || []}
                  fx={fx}
                  demoCount={metrics.demoCount}
                  userCount={metrics.userCount}
                  onNavigate={setActivePage}
                  onUpdateProfile={handleUpdateProfile}
                  onSecurityUpdated={(sec, log) =>
                    setState((prev) =>
                      prev
                        ? {
                            ...prev,
                            security: sec,
                            activityLog: log ?? prev.activityLog,
                          }
                        : prev
                    )
                  }
                  onRefreshFx={() => refreshFx(state.profile.currency, true)}
                  onAddMemory={handleAddMemory}
                  onUpdateMemory={handleUpdateMemory}
                  onDeleteMemory={handleDeleteMemory}
                  onClearDemoData={handleClearDemoData}
                  onRestoreDemoData={handleRestoreDemoData}
                  onClearConversations={handleClearConversations}
                  onLogout={handleLogout}
                  onAccountDeleted={clearClientSession}
                />
              )}
            </motion.div>
          </AnimatePresence>
        </main>
      </div>

      {state.profile.onboardingCompleted === false && (
        <OnboardingCurrencyModal
          profile={state.profile}
          fx={fx}
          hasUserTransactions={metrics.userCount > 0}
          onComplete={handleUpdateProfile}
        />
      )}
    </div>
  );
}
