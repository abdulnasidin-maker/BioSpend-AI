import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import type {
  AccountSecuritySummary,
  ActivityLogEntry,
  BankConnectionRecord,
  BioSpendState,
  VerificationEvent,
} from '../src/types/finance.ts';
import { normalizeCurrencyCode, roundMoney } from '../src/utils/currencies.ts';
import { createInitialSeedState, SAMPLE_MEMORIES } from './seedData.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DATA_DIR = path.resolve(__dirname, '../.data');
const DB_PATH = path.resolve(DATA_DIR, 'biospend-db.json');

export interface UserAccount {
  id: string;
  email: string;
  fullName: string;
  passwordHash: string | null;
  googleId: string | null;
  authProvider: 'password' | 'google' | 'both';
  emailVerified: boolean;
  emailVerifiedAt: string | null;
  phoneNumber: string | null;
  phoneVerified: boolean;
  phoneVerifiedAt: string | null;
  twoFactorEnabled: boolean;
  twoFactorSecret: string | null;
  twoFactorPendingSecret: string | null;
  twoFactorBackupHashes: string[];
  kycStatus: 'not_started' | 'pending_provider_config' | 'initiated' | 'verified' | 'rejected';
  kycProvider: string | null;
  kycConsentGranted: boolean;
  kycConsentAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SessionRecord {
  id: string;
  userId: string;
  tokenHash: string;
  createdAt: string;
  lastActiveAt: string;
  expiresAt: string;
  userAgent: string;
}

export interface VerificationTokenRecord {
  id: string;
  userId: string;
  email: string;
  purpose: 'email_verification' | 'password_reset' | 'phone_otp';
  tokenHash: string;
  targetValue?: string;
  attempts: number;
  expiresAt: string;
  createdAt: string;
  usedAt: string | null;
}

export interface TwoFactorChallengeRecord {
  id: string;
  userId: string;
  tokenHash: string;
  expiresAt: string;
}

export interface MultiUserDatabase {
  schemaVersion: 2;
  users: UserAccount[];
  sessions: SessionRecord[];
  verificationTokens: VerificationTokenRecord[];
  twoFactorChallenges: TwoFactorChallengeRecord[];
  workspaces: Record<string, BioSpendState>;
}

function normalizeWorkspace(parsed: BioSpendState, user?: UserAccount): BioSpendState {
  const profileCurrency = normalizeCurrencyCode(parsed.profile?.currency, 'NGN');
  parsed.profile = {
    ...parsed.profile,
    name: user?.fullName || parsed.profile?.name || 'BioSpend User',
    email: user?.email || parsed.profile?.email || '',
    country: parsed.profile?.country || 'Nigeria',
    currency: profileCurrency,
    incomePattern: parsed.profile?.incomePattern || 'monthly_salary',
    aiContextConsent:
      typeof parsed.profile?.aiContextConsent === 'boolean' ? parsed.profile.aiContextConsent : true,
    redactSensitiveFields:
      typeof parsed.profile?.redactSensitiveFields === 'boolean'
        ? parsed.profile.redactSensitiveFields
        : true,
    onboardingCompleted:
      typeof parsed.profile?.onboardingCompleted === 'boolean'
        ? parsed.profile.onboardingCompleted
        : false,
    aiPermissions: {
      shareBalances: parsed.profile?.aiPermissions?.shareBalances ?? true,
      shareTransactions: parsed.profile?.aiPermissions?.shareTransactions ?? true,
      shareMemories: parsed.profile?.aiPermissions?.shareMemories ?? true,
    },
    notifications: {
      securityAlerts: parsed.profile?.notifications?.securityAlerts ?? true,
      weeklyDigest: parsed.profile?.notifications?.weeklyDigest ?? false,
      unusualSpendAlerts: parsed.profile?.notifications?.unusualSpendAlerts ?? true,
      upcomingBillReminders: parsed.profile?.notifications?.upcomingBillReminders ?? true,
    },
  };

  parsed.transactions = (parsed.transactions || []).map((t) => ({
    ...t,
    amount: roundMoney(t.amount),
    currency: (t.currency || profileCurrency).trim().toUpperCase(),
    source: t.source || (t.isDemo ? 'demo' : t.receiptId ? 'receipt' : t.bankConnectionId ? 'bank_import' : 'manual'),
  }));
  parsed.memories = Array.isArray(parsed.memories)
    ? parsed.memories.map((m) => ({
        ...m,
        currency: m.currency ? m.currency.trim().toUpperCase() : profileCurrency,
      }))
    : SAMPLE_MEMORIES.map((m) => ({ ...m }));
  parsed.receipts = Array.isArray(parsed.receipts) ? parsed.receipts : [];
  parsed.conversations = Array.isArray(parsed.conversations) ? parsed.conversations : [];
  parsed.voiceHistory = Array.isArray(parsed.voiceHistory) ? parsed.voiceHistory : [];
  parsed.simulations = Array.isArray(parsed.simulations)
    ? parsed.simulations.map((s) => ({
        ...s,
        currency: (s.currency || s.input?.currency || profileCurrency).trim().toUpperCase(),
      }))
    : [];
  parsed.bankConnections = Array.isArray(parsed.bankConnections) ? parsed.bankConnections : [];
  parsed.verificationHistory = Array.isArray(parsed.verificationHistory) ? parsed.verificationHistory : [];
  parsed.activityLog = Array.isArray(parsed.activityLog) ? parsed.activityLog : [];

  return parsed;
}

export function loadDatabase(): MultiUserDatabase {
  try {
    if (fs.existsSync(DB_PATH)) {
      const raw = fs.readFileSync(DB_PATH, 'utf-8');
      const parsed = JSON.parse(raw) as Partial<MultiUserDatabase> & Partial<BioSpendState>;

      if (parsed && parsed.schemaVersion === 2 && Array.isArray(parsed.users) && parsed.workspaces) {
        const db: MultiUserDatabase = {
          schemaVersion: 2,
          users: parsed.users,
          sessions: Array.isArray(parsed.sessions) ? parsed.sessions : [],
          verificationTokens: Array.isArray(parsed.verificationTokens) ? parsed.verificationTokens : [],
          twoFactorChallenges: Array.isArray(parsed.twoFactorChallenges) ? parsed.twoFactorChallenges : [],
          workspaces: parsed.workspaces,
        };
        const now = Date.now();
        db.sessions = db.sessions.filter((s) => Date.parse(s.expiresAt) > now);
        db.twoFactorChallenges = db.twoFactorChallenges.filter((c) => Date.parse(c.expiresAt) > now);
        for (const u of db.users) {
          if (db.workspaces[u.id]) {
            db.workspaces[u.id] = normalizeWorkspace(db.workspaces[u.id], u);
          } else {
            db.workspaces[u.id] = createInitialSeedState({
              name: u.fullName,
              email: u.email,
              onboardingCompleted: false,
            });
          }
        }
        return db;
      }

      // Legacy v1 single-user DB detection: preserve into migration workspace if it contains custom user records
      if (parsed && parsed.profile && Array.isArray(parsed.transactions)) {
        const db: MultiUserDatabase = {
          schemaVersion: 2,
          users: [],
          sessions: [],
          verificationTokens: [],
          twoFactorChallenges: [],
          workspaces: {},
        };
        const hasRealEntries =
          parsed.transactions.some((t) => !t.isDemo) ||
          (parsed.receipts?.length ?? 0) > 0 ||
          (parsed.simulations?.length ?? 0) > 0;
        if (hasRealEntries) {
          db.workspaces['legacy-unclaimed'] = normalizeWorkspace(parsed as BioSpendState);
        }
        saveDatabase(db);
        return db;
      }
    }
  } catch (err) {
    console.error('Database read error, initializing clean multi-user store:', err);
  }

  const fresh: MultiUserDatabase = {
    schemaVersion: 2,
    users: [],
    sessions: [],
    verificationTokens: [],
    twoFactorChallenges: [],
    workspaces: {},
  };
  saveDatabase(fresh);
  return fresh;
}

export function saveDatabase(db: MultiUserDatabase): void {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    const tmpPath = `${DB_PATH}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(db, null, 2), 'utf-8');
    fs.renameSync(tmpPath, DB_PATH);
  } catch (err) {
    console.error('Failed to save multi-user database:', err);
  }
}

export function toAccountSecuritySummary(user: UserAccount): AccountSecuritySummary {
  return {
    userId: user.id,
    email: user.email,
    emailVerified: user.emailVerified,
    emailVerifiedAt: user.emailVerifiedAt,
    phoneNumber: user.phoneNumber,
    phoneVerified: user.phoneVerified,
    phoneVerifiedAt: user.phoneVerifiedAt,
    twoFactorEnabled: user.twoFactorEnabled,
    kycStatus: user.kycStatus,
    kycProvider: user.kycProvider,
    kycConsentGranted: user.kycConsentGranted,
    kycConsentAt: user.kycConsentAt,
    authProvider: user.authProvider,
    createdAt: user.createdAt,
  };
}

export function getIsolatedUserWorkspace(db: MultiUserDatabase, user: UserAccount): BioSpendState {
  if (!db.workspaces[user.id]) {
    db.workspaces[user.id] = createInitialSeedState({
      name: user.fullName,
      email: user.email,
      onboardingCompleted: false,
    });
  }
  const ws = normalizeWorkspace(db.workspaces[user.id], user);
  ws.security = toAccountSecuritySummary(user);
  return ws;
}

export function recordActivity(
  workspace: BioSpendState,
  category: ActivityLogEntry['category'],
  action: string,
  detail: string
): void {
  const list = workspace.activityLog || [];
  list.unshift({
    id: `act-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    timestamp: new Date().toISOString(),
    category,
    action,
    detail,
  });
  workspace.activityLog = list.slice(0, 80);
}

export function recordVerificationEvent(
  workspace: BioSpendState,
  event: Omit<VerificationEvent, 'id' | 'timestamp'>
): VerificationEvent {
  const list = workspace.verificationHistory || [];
  const item: VerificationEvent = {
    id: `ver-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    timestamp: new Date().toISOString(),
    ...event,
  };
  list.unshift(item);
  workspace.verificationHistory = list.slice(0, 40);
  return item;
}

export function stripSensitiveWorkspaceFieldsForExport(
  user: UserAccount,
  workspace: BioSpendState
) {
  // Never export password hashes, session hashes, or 2FA secrets
  return {
    exportedAt: new Date().toISOString(),
    account: toAccountSecuritySummary(user),
    profile: workspace.profile,
    memories: workspace.memories,
    transactions: workspace.transactions,
    receipts: workspace.receipts.map((r) => ({
      ...r,
      imageDataUrl: '[omitted binary image payload for lightweight export; metadata preserved]',
    })),
    behaviourReport: workspace.behaviourReport,
    simulations: workspace.simulations,
    bankConnections: (workspace.bankConnections || []).map((b: BankConnectionRecord) => ({ ...b })),
    verificationHistory: workspace.verificationHistory || [],
    activityLog: workspace.activityLog || [],
  };
}
