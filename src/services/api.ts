import type {
  AccountSecuritySummary,
  ActivityLogEntry,
  BankConnectionRecord,
  BehaviourReport,
  BioSpendState,
  ChatMessage,
  FinancialInstitution,
  FinancialMemoryItem,
  FutureSimulation,
  FutureSimulationInput,
  FxStatePayload,
  ProviderCapabilities,
  ReceiptRecord,
  SessionInfo,
  Transaction,
  UserProfile,
  VerificationEvent,
  VoiceTurn,
} from '../types/finance';

// Session token lives strictly in JS memory (never persisted to localStorage/sessionStorage)
let inMemoryAuthToken: string | null = null;
let onUnauthorizedCallback: (() => void) | null = null;

export function setApiAuthToken(token: string | null) {
  inMemoryAuthToken = token;
}

export function getApiAuthToken(): string | null {
  return inMemoryAuthToken;
}

export function setUnauthorizedHandler(cb: (() => void) | null) {
  onUnauthorizedCallback = cb;
}

export class ApiError extends Error {
  status: number;
  data: Record<string, unknown>;
  constructor(message: string, status: number, data: Record<string, unknown>) {
    super(message);
    this.status = status;
    this.data = data;
  }
}

async function requestJson<T>(url: string, options?: RequestInit): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((options?.headers as Record<string, string>) || {}),
  };
  if (inMemoryAuthToken && !headers.Authorization) {
    headers.Authorization = `Bearer ${inMemoryAuthToken}`;
  }

  const res = await fetch(url, {
    ...options,
    headers,
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    if (res.status === 401 && inMemoryAuthToken && onUnauthorizedCallback) {
      onUnauthorizedCallback();
    }
    throw new ApiError(
      String(data?.error || `Request failed with status ${res.status}`),
      res.status,
      data
    );
  }
  return data as T;
}

export const api = {
  // --- AUTHENTICATION & SECURITY ---
  getAuthCapabilities: () => requestJson<ProviderCapabilities>('/api/auth/capabilities'),

  register: (payload: { fullName: string; email: string; password: string }) =>
    requestJson<{
      token: string;
      security: AccountSecuritySummary;
      workspace: BioSpendState;
      emailVerificationDelivery: { status: string; note: string };
    }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  login: (payload: { email: string; password: string }) =>
    requestJson<{
      requires2fa: boolean;
      challengeToken?: string;
      email?: string;
      token?: string;
      security?: AccountSecuritySummary;
      workspace?: BioSpendState;
    }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  verify2faLogin: (payload: { challengeToken: string; code: string }) =>
    requestJson<{
      token: string;
      security: AccountSecuritySummary;
      workspace: BioSpendState;
    }>('/api/auth/2fa/verify', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  loginWithGoogle: (idToken: string) =>
    requestJson<{
      requires2fa: boolean;
      challengeToken?: string;
      email?: string;
      token?: string;
      security?: AccountSecuritySummary;
      workspace?: BioSpendState;
    }>('/api/auth/google', {
      method: 'POST',
      body: JSON.stringify({ idToken }),
    }),

  verifyEmailToken: (token: string) =>
    requestJson<{ verified: boolean; email: string; security: AccountSecuritySummary }>(
      '/api/auth/verify-email',
      {
        method: 'POST',
        body: JSON.stringify({ token }),
      }
    ),

  resendEmailVerification: () =>
    requestJson<{
      verified: boolean;
      deliveryStatus: string;
      note: string;
      security: AccountSecuritySummary;
      verificationHistory?: VerificationEvent[];
    }>('/api/auth/resend-verification', { method: 'POST' }),

  forgotPassword: (email: string) =>
    requestJson<{ deliveryStatus: string; message: string }>('/api/auth/forgot-password', {
      method: 'POST',
      body: JSON.stringify({ email }),
    }),

  resetPassword: (payload: { token: string; newPassword: string }) =>
    requestJson<{ reset: boolean; message: string }>('/api/auth/reset-password', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  logout: () => requestJson<{ signedOut: boolean }>('/api/auth/logout', { method: 'POST' }),

  changePassword: (payload: { currentPassword?: string; newPassword: string }) =>
    requestJson<{
      updated: boolean;
      security: AccountSecuritySummary;
      activityLog?: ActivityLogEntry[];
    }>('/api/auth/change-password', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  setup2fa: () =>
    requestJson<{ secret: string; otpauthUri: string; qrDataUrl: string }>('/api/auth/2fa/setup', {
      method: 'POST',
    }),

  enable2fa: (code: string) =>
    requestJson<{
      enabled: boolean;
      backupCodes: string[];
      security: AccountSecuritySummary;
      activityLog?: ActivityLogEntry[];
    }>('/api/auth/2fa/enable', {
      method: 'POST',
      body: JSON.stringify({ code }),
    }),

  disable2fa: (payload: { password?: string; code?: string }) =>
    requestJson<{
      enabled: boolean;
      security: AccountSecuritySummary;
      activityLog?: ActivityLogEntry[];
    }>('/api/auth/2fa/disable', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getSessions: () => requestJson<{ sessions: SessionInfo[] }>('/api/auth/sessions'),

  revokeSession: (id: string) =>
    requestJson<{ revoked: string }>(`/api/auth/sessions/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  exportAccountData: () => requestJson<Record<string, unknown>>('/api/account/export'),

  deleteAccount: (payload: { confirmText: string; password?: string }) =>
    requestJson<{ deleted: boolean }>('/api/account', {
      method: 'DELETE',
      body: JSON.stringify(payload),
    }),

  // --- VERIFICATION (PHONE OTP & KYC) ---
  getVerificationStatus: () =>
    requestJson<{
      security: AccountSecuritySummary;
      verificationHistory: VerificationEvent[];
      capabilities: ProviderCapabilities;
    }>('/api/verification/status'),

  requestPhoneOtp: (phoneNumber: string) =>
    requestJson<{
      sent: boolean;
      status: string;
      provider: string;
      note: string;
      security: AccountSecuritySummary;
      verificationHistory?: VerificationEvent[];
    }>('/api/verification/phone/request', {
      method: 'POST',
      body: JSON.stringify({ phoneNumber }),
    }),

  confirmPhoneOtp: (code: string) =>
    requestJson<{
      verified: boolean;
      security: AccountSecuritySummary;
      verificationHistory?: VerificationEvent[];
    }>('/api/verification/phone/confirm', {
      method: 'POST',
      body: JSON.stringify({ code }),
    }),

  initiateKyc: (consentGranted: boolean) =>
    requestJson<{
      status: string;
      note: string;
      event: VerificationEvent;
      security: AccountSecuritySummary;
      verificationHistory?: VerificationEvent[];
    }>('/api/verification/kyc/initiate', {
      method: 'POST',
      body: JSON.stringify({ consentGranted }),
    }),

  // --- OPEN BANKING & SANDBOX BANK CONNECTIONS ---
  getBankInstitutions: () =>
    requestJson<{
      institutions: FinancialInstitution[];
      capabilities: ProviderCapabilities['openBanking'];
    }>('/api/banks/institutions'),

  getBankConnections: () =>
    requestJson<{
      connections: BankConnectionRecord[];
      capabilities: ProviderCapabilities['openBanking'];
    }>('/api/banks/connections'),

  connectBankAccount: (payload: {
    institutionId: string;
    mode: 'live' | 'demo_sandbox';
    consentReadOnly: boolean;
  }) =>
    requestJson<{
      connection: BankConnectionRecord;
      importedCount: number;
      transactions: Transaction[];
      bankConnections: BankConnectionRecord[];
      activityLog?: ActivityLogEntry[];
    }>('/api/banks/connect', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  syncBankConnection: (id: string) =>
    requestJson<{
      connection: BankConnectionRecord;
      addedCount: number;
      skippedDuplicates: number;
      transactions: Transaction[];
    }>(`/api/banks/connections/${encodeURIComponent(id)}/sync`, {
      method: 'POST',
    }),

  revokeBankConnection: (
    id: string,
    payload: { mode: 'disconnect' | 'revoke'; removeImportedTransactions: boolean }
  ) =>
    requestJson<{
      connection: BankConnectionRecord;
      bankConnections: BankConnectionRecord[];
      transactions: Transaction[];
      activityLog?: ActivityLogEntry[];
    }>(`/api/banks/connections/${encodeURIComponent(id)}/revoke`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  // --- WORKSPACE, FX, PROFILE, MEMORY, TRANSACTIONS & GEMINI ---
  getState: () => requestJson<BioSpendState>('/api/state'),

  getFxRates: (base?: string, refresh = false) => {
    const params = new URLSearchParams();
    if (base) params.set('base', base);
    if (refresh) params.set('refresh', 'true');
    const qs = params.toString();
    return requestJson<FxStatePayload>(`/api/fx${qs ? `?${qs}` : ''}`);
  },

  updateProfile: (profile: Partial<UserProfile> & { startCleanWorkspace?: boolean }) =>
    requestJson<UserProfile>('/api/profile', {
      method: 'PUT',
      body: JSON.stringify(profile),
    }),

  addMemory: (item: Omit<FinancialMemoryItem, 'id' | 'updatedAt'>) =>
    requestJson<FinancialMemoryItem>('/api/memories', {
      method: 'POST',
      body: JSON.stringify(item),
    }),

  updateMemory: (id: string, updates: Partial<FinancialMemoryItem>) =>
    requestJson<FinancialMemoryItem>(`/api/memories/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(updates),
    }),

  deleteMemory: (id: string) =>
    requestJson<{ deleted: string }>(`/api/memories/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  addTransaction: (tx: Omit<Transaction, 'id' | 'isDemo'> & { allowDuplicate?: boolean }) =>
    requestJson<Transaction>('/api/transactions', {
      method: 'POST',
      body: JSON.stringify(tx),
    }),

  updateTransaction: (id: string, updates: Partial<Transaction>) =>
    requestJson<Transaction>(`/api/transactions/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(updates),
    }),

  deleteTransaction: (id: string) =>
    requestJson<{ deleted: string }>(`/api/transactions/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  clearDemoData: () => requestJson<BioSpendState>('/api/demo/clear', { method: 'POST' }),

  restoreDemoData: () => requestJson<BioSpendState>('/api/demo/restore', { method: 'POST' }),

  clearConversations: () =>
    requestJson<{ cleared: boolean }>('/api/conversations/clear', { method: 'POST' }),

  sendAssistantMessage: (payload: {
    message?: string;
    audioBase64?: string;
    audioMimeType?: string;
    audioName?: string;
    imageBase64?: string;
    imageMimeType?: string;
    imageName?: string;
  }) =>
    requestJson<{ userMsg: ChatMessage; assistantMsg: ChatMessage }>('/api/assistant/chat', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  converseVoice: (payload: {
    audioBase64?: string;
    audioMimeType?: string;
    textQuery?: string;
    speakReply?: boolean;
  }) =>
    requestJson<VoiceTurn>('/api/voice/converse', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  extractReceipt: (payload: {
    imageBase64: string;
    imageMimeType: string;
    fileName?: string;
  }) =>
    requestJson<ReceiptRecord>('/api/receipts/extract', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  runBehaviourAnalysis: () =>
    requestJson<BehaviourReport>('/api/behaviour/analyze', {
      method: 'POST',
    }),

  runFutureSimulation: (payload: FutureSimulationInput) =>
    requestJson<FutureSimulation>('/api/simulator/project', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
};
