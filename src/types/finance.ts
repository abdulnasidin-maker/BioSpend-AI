import type { CurrencyCode } from '../utils/currencies';

export type { CurrencyCode };

export type PageId =
  | 'dashboard'
  | 'assistant'
  | 'voice'
  | 'receipts'
  | 'behaviour'
  | 'simulator'
  | 'transactions'
  | 'banks'
  | 'verification'
  | 'settings';

export type IncomePattern =
  | 'monthly_salary'
  | 'biweekly_weekly'
  | 'freelance_variable'
  | 'business_owner'
  | 'student_mixed';

export interface NotificationPreferences {
  securityAlerts: boolean;
  weeklyDigest: boolean;
  unusualSpendAlerts: boolean;
  upcomingBillReminders: boolean;
}

export interface AiDataPermissions {
  shareBalances: boolean;
  shareTransactions: boolean;
  shareMemories: boolean;
}

export interface UserProfile {
  name: string;
  email: string;
  country: string;
  currency: CurrencyCode;
  incomePattern: IncomePattern;
  onboardingCompleted?: boolean;
  monthlyIncome: number;
  monthlyExpenseEstimate?: number;
  monthlySavingsGoal: number;
  startingBalance: number;
  financialFocus: string;
  autoSpeakVoice: boolean;
  aiContextConsent: boolean;
  redactSensitiveFields: boolean;
  aiPermissions?: AiDataPermissions;
  notifications?: NotificationPreferences;
  avatarUrl: string;
}

export type TransactionSource = 'manual' | 'receipt' | 'bank_import' | 'demo';

export interface Transaction {
  id: string;
  date: string; // YYYY-MM-DD
  merchant: string;
  category: string;
  amount: number; // positive number
  currency: string; // ISO 4217 code e.g. NGN, USD, GBP
  type: 'income' | 'expense';
  paymentMethod: string;
  status: 'completed' | 'upcoming';
  notes?: string;
  isDemo: boolean;
  source?: TransactionSource;
  receiptId?: string;
  bankConnectionId?: string;
  externalTxId?: string;
}

export interface ReceiptLineItem {
  name: string;
  quantity: number;
  price: number;
}

export interface ReceiptRecord {
  id: string;
  fileName: string;
  imageDataUrl: string;
  documentType?: string;
  merchant: string;
  date: string;
  currency: string;
  subtotal: number;
  tax: number;
  total: number;
  category: string;
  paymentMethod: string;
  lineItems: ReceiptLineItem[];
  aiSummary: string;
  savedToLedger: boolean;
  createdAt: string;
}

export interface ChatHighlight {
  label: string;
  value: string;
}

export interface ChatAttachment {
  type: 'image' | 'audio';
  label: string;
  previewUrl?: string;
}

export type MemoryCategory = 'goal' | 'recurring_expense' | 'preference' | 'obligation';

export interface FinancialMemoryItem {
  id: string;
  category: MemoryCategory;
  title: string;
  detail: string;
  amount?: number;
  currency?: string;
  dueDate?: string;
  approved: boolean;
  isDemo?: boolean;
  updatedAt: string;
}

export interface SuggestedMemory {
  category: MemoryCategory;
  title: string;
  detail: string;
  amount?: number;
  currency?: string;
  dueDate?: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  transcript?: string;
  intent?: string;
  timestamp: string;
  attachments?: ChatAttachment[];
  highlights?: ChatHighlight[];
  suggestedFollowUps?: string[];
  suggestedMemory?: SuggestedMemory;
}

export interface VoiceTurn {
  id: string;
  timestamp: string;
  transcript: string;
  intent?: string;
  reply: string;
  highlights: ChatHighlight[];
  audioWavBase64?: string;
}

export interface BehaviourCategorySummary {
  category: string;
  totalSpent: number;
  sharePercent: number;
  transactionCount: number;
  evidence: string;
}

export interface BehaviourPattern {
  title: string;
  category: string;
  monthlyImpact: number;
  trend: 'rising' | 'steady' | 'improving';
  confidence: 'High' | 'Moderate' | 'Low';
  explanation: string;
  uncertaintyNote: string;
  evidenceTransactions: string[];
}

export interface BehaviourRepeatedPurchase {
  merchant: string;
  occurrences: number;
  cadence: string;
  totalSpent: number;
  estimatedAnnualCost: number;
  suggestion: string;
  evidenceTransactions: string[];
}

export interface BehaviourAnomaly {
  merchant: string;
  date: string;
  amount: number;
  severity: 'medium' | 'high';
  reason: string;
  uncertaintyNote: string;
  evidence: string;
}

export interface BehaviourChange {
  title: string;
  periodComparison: string;
  direction: 'increased' | 'decreased' | 'shifted';
  explanation: string;
  evidence: string;
}

export interface BehaviourAction {
  title: string;
  estimatedMonthlySavings: number;
  difficulty: 'Easy' | 'Moderate' | 'Focused';
  steps: string;
  evidenceBasis: string;
}

export interface BehaviourReport {
  generatedAt: string;
  currency?: string;
  executiveSummary: string;
  dataCoverageNote: string;
  savingsRatePercent: number;
  majorCategories: BehaviourCategorySummary[];
  patterns: BehaviourPattern[];
  repeatedPurchases: BehaviourRepeatedPurchase[];
  anomalies: BehaviourAnomaly[];
  behaviourChanges: BehaviourChange[];
  actionPlan: BehaviourAction[];
  isDemoReport?: boolean;
}

export interface SimulationStrategyOutcome {
  strategyKey: 'spend_now' | 'delay_purchase' | 'cheaper_alternative';
  strategyLabel: string;
  purchaseCost: number;
  immediateBalanceAfterPurchase: number;
  lowestBalanceBeforeIncome: number;
  balanceAfterNextIncome: number;
  remainingAfterGoals: number;
  cashSavedVsSpendNow: number;
  cashflowRisk: 'Comfortable' | 'Tight' | 'Shortfall Risk';
  timeline: Array<{
    stageLabel: string;
    balance: number;
  }>;
}

export interface FutureSimulationInput {
  currency?: string;
  currentBalance: number;
  expectedNextIncome: number;
  expectedIncomeDate: string;
  essentialExpenses: number;
  plannedPurchaseName: string;
  plannedPurchaseCost: number;
  cheaperAlternativeName: string;
  cheaperAlternativeCost: number;
  financialGoalName: string;
  financialGoalReserve: number;
  notes: string;
}

export interface FutureSimulation {
  id: string;
  createdAt: string;
  currency: string;
  input: FutureSimulationInput;
  assumptions: string[];
  outcomes: SimulationStrategyOutcome[];
  recommendedStrategy: 'spend_now' | 'delay_purchase' | 'cheaper_alternative';
  geminiInterpretation: string;
  tradeOffs: Array<{
    strategyLabel: string;
    pros: string;
    cons: string;
  }>;
  uncertaintyNotice: string;
}

export interface FxStatePayload {
  available: boolean;
  source: string;
  lastUpdated: string | null;
  fetchedAt?: string;
  base: string;
  usdRates: Record<string, number>;
  error?: string;
}

export type VerificationTrack = 'email' | 'phone' | 'government_kyc';

export type VerificationEventStatus =
  | 'unverified'
  | 'pending_provider_config'
  | 'initiated'
  | 'verified'
  | 'failed'
  | 'revoked';

export interface VerificationEvent {
  id: string;
  track: VerificationTrack;
  provider: string;
  status: VerificationEventStatus;
  detail: string;
  timestamp: string;
}

export interface AccountSecuritySummary {
  userId: string;
  email: string;
  emailVerified: boolean;
  emailVerifiedAt: string | null;
  phoneNumber: string | null;
  phoneVerified: boolean;
  phoneVerifiedAt: string | null;
  twoFactorEnabled: boolean;
  kycStatus: 'not_started' | 'pending_provider_config' | 'initiated' | 'verified' | 'rejected';
  kycProvider: string | null;
  kycConsentGranted: boolean;
  kycConsentAt: string | null;
  authProvider: 'password' | 'google' | 'both';
  createdAt: string;
}

export interface FinancialInstitution {
  id: string;
  name: string;
  country: string;
  currency: CurrencyCode;
  provider: 'mono' | 'okra' | 'plaid';
  accountTypes: string[];
}

export interface BankConnectionRecord {
  id: string;
  institutionId: string;
  institutionName: string;
  country: string;
  currency: CurrencyCode;
  provider: 'mono' | 'okra' | 'plaid' | 'demo_sandbox';
  mode: 'live' | 'demo_sandbox';
  isDemo: boolean;
  scope: 'read_only';
  status: 'connected' | 'disconnected' | 'revoked';
  accountMask: string;
  accountName: string;
  importedBalance: number;
  connectedAt: string;
  lastSyncedAt: string | null;
  revokedAt: string | null;
  consentNote: string;
}

export interface SessionInfo {
  id: string;
  createdAt: string;
  lastActiveAt: string;
  expiresAt: string;
  userAgent: string;
  isCurrent: boolean;
}

export interface ActivityLogEntry {
  id: string;
  timestamp: string;
  category: 'auth' | 'security' | 'verification' | 'bank' | 'data' | 'profile';
  action: string;
  detail: string;
}

export interface ProviderCapabilities {
  googleSignIn: {
    configured: boolean;
    provider: string;
    clientId: string | null;
    note: string;
  };
  emailDelivery: {
    configured: boolean;
    provider: string;
    note: string;
  };
  phoneOtp: {
    configured: boolean;
    provider: string;
    note: string;
  };
  kyc: {
    configured: boolean;
    provider: string;
    note: string;
  };
  openBanking: {
    configured: boolean;
    provider: string;
    note: string;
  };
  gemini: {
    configured: boolean;
  };
}

export interface BioSpendState {
  profile: UserProfile;
  transactions: Transaction[];
  receipts: ReceiptRecord[];
  conversations: ChatMessage[];
  voiceHistory: VoiceTurn[];
  memories: FinancialMemoryItem[];
  behaviourReport: BehaviourReport | null;
  simulations: FutureSimulation[];
  security?: AccountSecuritySummary;
  bankConnections?: BankConnectionRecord[];
  verificationHistory?: VerificationEvent[];
  activityLog?: ActivityLogEntry[];
}
