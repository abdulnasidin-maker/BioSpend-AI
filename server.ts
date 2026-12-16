import 'dotenv/config';
import express from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import { createServer as createViteServer } from 'vite';
import {
  buildPairRatesForBase,
  getLiveFxRates,
  type FxRateSnapshot,
} from './server/fxService.ts';
import { findDuplicateTransaction } from './server/providers/providerAbstractions.ts';
import {
  authenticateSession,
  registerAuthRoutes,
  type AuthenticatedRequest,
} from './server/routes/authRoutes.ts';
import { registerBankingAndVerificationRoutes } from './server/routes/bankingVerificationRoutes.ts';
import {
  SAMPLE_MEMORIES,
  SAMPLE_TRANSACTIONS,
} from './server/seedData.ts';
import {
  calculateThreeWayOutcomes,
  computeBehaviourFacts,
} from './server/simulationEngine.ts';
import {
  getIsolatedUserWorkspace,
  loadDatabase,
  recordActivity,
  saveDatabase,
} from './server/store.ts';
import {
  addMoney,
  convertAmount,
  getCurrencyMeta,
  normalizeCurrencyCode,
  roundMoney,
  subMoney,
  VALID_CURRENCY_CODES,
} from './src/utils/currencies.ts';
import type {
  BehaviourReport,
  BioSpendState,
  ChatHighlight,
  ChatMessage,
  FinancialMemoryItem,
  FutureSimulation,
  FutureSimulationInput,
  IncomePattern,
  MemoryCategory,
  ReceiptRecord,
  SuggestedMemory,
  Transaction,
  UserProfile,
  VoiceTurn,
} from './src/types/finance.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const SUPPORTED_IMAGE_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
  'image/heic',
  'image/heif',
]);

const SUPPORTED_AUDIO_MIMES = new Set([
  'audio/wav',
  'audio/wave',
  'audio/x-wav',
  'audio/mp3',
  'audio/mpeg',
  'audio/webm',
  'audio/ogg',
  'audio/flac',
  'audio/aac',
  'audio/mp4',
  'audio/x-m4a',
  'audio/aiff',
]);

const VALID_MEMORY_CATEGORIES = new Set<MemoryCategory>([
  'goal',
  'recurring_expense',
  'preference',
  'obligation',
]);

function normalizeAudioMime(mime: string): string {
  const base = mime.split(';')[0].trim().toLowerCase();
  if (base === 'audio/x-m4a') return 'audio/mp4';
  if (base === 'audio/wave' || base === 'audio/x-wav') return 'audio/wav';
  if (base === 'audio/mpeg') return 'audio/mp3';
  return base;
}

function normalizeImageMime(mime: string): string {
  const base = mime.split(';')[0].trim().toLowerCase();
  if (base === 'image/jpg') return 'image/jpeg';
  return base;
}

function validateMediaInput(
  kind: 'image' | 'audio',
  base64?: string,
  mimeType?: string
): { valid: boolean; normalizedMime: string; error?: string } {
  if (!base64 || !mimeType) {
    return { valid: false, normalizedMime: '', error: `Missing ${kind} data or MIME type.` };
  }
  const cleanBase64 = base64.trim();
  if (cleanBase64.length < 16) {
    return { valid: false, normalizedMime: '', error: `Uploaded ${kind} file appears empty or corrupted.` };
  }
  if (cleanBase64.length > 16_000_000) {
    return { valid: false, normalizedMime: '', error: `Uploaded ${kind} exceeds the 12MB size limit.` };
  }
  const rawBaseMime = mimeType.split(';')[0].trim().toLowerCase();
  if (kind === 'image') {
    if (!SUPPORTED_IMAGE_MIMES.has(rawBaseMime)) {
      return {
        valid: false,
        normalizedMime: '',
        error: `Unsupported image format (${rawBaseMime}). Please upload PNG, JPEG, WEBP, or HEIC.`,
      };
    }
    return { valid: true, normalizedMime: normalizeImageMime(rawBaseMime) };
  }
  if (!SUPPORTED_AUDIO_MIMES.has(rawBaseMime)) {
    return {
      valid: false,
      normalizedMime: '',
      error: `Unsupported audio format (${rawBaseMime}). Supported formats: WAV, MP3, WEBM, OGG, AAC, FLAC, M4A.`,
    };
  }
  return { valid: true, normalizedMime: normalizeAudioMime(rawBaseMime) };
}

function getAiClient() {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured in environment secrets.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function getTtsClient() {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured in environment secrets.');
  }
  return new GoogleGenAI({
    apiKey,
    apiVersion: 'v1beta',
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function loadUserStore(req: AuthenticatedRequest) {
  const db = loadDatabase();
  const user = db.users.find((u) => u.id === req.authUser!.id);
  if (!user) {
    throw new Error('Authenticated user record not found.');
  }
  const state = getIsolatedUserWorkspace(db, user);
  return { db, user, state };
}

function persistUserStore(
  db: ReturnType<typeof loadDatabase>,
  userId: string,
  state: BioSpendState
) {
  db.workspaces[userId] = state;
  saveDatabase(db);
}

function computeFinancialSummary(state: BioSpendState, fx?: FxRateSnapshot | null) {
  const baseCurrency = state.profile.currency || 'NGN';
  const usdRates = fx?.available ? fx.usdRates : null;

  const completed = state.transactions.filter((t) => t.status === 'completed');
  const upcoming = state.transactions.filter((t) => t.status === 'upcoming');

  let totalIncome = 0;
  let totalExpenses = 0;
  let upcomingTotal = 0;
  let userNetDelta = 0;
  let fxConvertedCount = 0;
  const unconvertedForeignCurrencies = new Set<string>();
  const perCurrencyTotals: Record<string, { income: number; expenses: number; upcoming: number }> = {};
  const byCategory: Record<string, number> = {};

  const recordPerCurrency = (tx: Transaction) => {
    const code = (tx.currency || baseCurrency).toUpperCase();
    if (!perCurrencyTotals[code]) {
      perCurrencyTotals[code] = { income: 0, expenses: 0, upcoming: 0 };
    }
    if (tx.status === 'upcoming' && tx.type === 'expense') {
      perCurrencyTotals[code].upcoming = addMoney(perCurrencyTotals[code].upcoming, tx.amount);
    } else if (tx.status === 'completed') {
      if (tx.type === 'income') {
        perCurrencyTotals[code].income = addMoney(perCurrencyTotals[code].income, tx.amount);
      } else {
        perCurrencyTotals[code].expenses = addMoney(perCurrencyTotals[code].expenses, tx.amount);
      }
    }
  };

  const toBaseIfPossible = (tx: Transaction): number | null => {
    const code = (tx.currency || baseCurrency).toUpperCase();
    if (code === baseCurrency) return roundMoney(tx.amount);
    const conv = convertAmount(tx.amount, code, baseCurrency, usdRates);
    if (!conv) {
      unconvertedForeignCurrencies.add(code);
      return null;
    }
    fxConvertedCount += 1;
    return conv.converted;
  };

  for (const tx of completed) {
    recordPerCurrency(tx);
    const baseAmt = toBaseIfPossible(tx);
    if (baseAmt === null) continue;
    if (tx.type === 'income') {
      totalIncome = addMoney(totalIncome, baseAmt);
      if (!tx.isDemo) userNetDelta = addMoney(userNetDelta, baseAmt);
    } else {
      totalExpenses = addMoney(totalExpenses, baseAmt);
      if (!tx.isDemo) userNetDelta = subMoney(userNetDelta, baseAmt);
      byCategory[tx.category] = addMoney(byCategory[tx.category] || 0, baseAmt);
    }
  }

  for (const tx of upcoming) {
    recordPerCurrency(tx);
    if (tx.type === 'expense') {
      const baseAmt = toBaseIfPossible(tx);
      if (baseAmt !== null) {
        upcomingTotal = addMoney(upcomingTotal, baseAmt);
      }
    }
  }

  const availableBalance = addMoney(state.profile.startingBalance, userNetDelta);

  return {
    baseCurrency,
    availableBalance,
    totalIncome,
    totalExpenses,
    upcomingTotal,
    netCashflow: subMoney(totalIncome, totalExpenses),
    byCategory,
    upcomingBills: upcoming,
    perCurrencyTotals,
    fxConvertedCount,
    unconvertedForeignCurrencies: Array.from(unconvertedForeignCurrencies),
  };
}

function sanitizePaymentLabel(raw: string, redact: boolean): string {
  if (!redact) return raw;
  return raw.replace(/\*{2,}\s*\d{4}/g, '[redacted]').replace(/\d{4,}/g, '[redacted]');
}

function buildContextPrompt(state: BioSpendState, fx?: FxRateSnapshot | null): string {
  const baseCurrency = state.profile.currency || 'NGN';
  const currencyMeta = getCurrencyMeta(baseCurrency);
  const fxBlock =
    fx && fx.available
      ? {
          available: true,
          source: fx.source,
          lastUpdated: fx.lastUpdated,
          baseCurrency,
          ratesFromBaseCurrency: buildPairRatesForBase(baseCurrency, fx),
          usdAnchorRates: fx.usdRates,
          note: 'Always cite exact rate and lastUpdated timestamp when converting currencies.',
        }
      : {
          available: false,
          source: fx?.source || 'Unavailable',
          lastUpdated: null,
          notice:
            'Live exchange rates are currently unavailable. NEVER invent exchange rates or assume different currencies have 1:1 parity.',
        };

  if (!state.profile.aiContextConsent) {
    return JSON.stringify(
      {
        contextShared: false,
        baseCurrency: currencyMeta,
        exchangeRates: fxBlock,
        notice:
          'User has paused personal ledger and memory sharing in Privacy Settings. Provide general financial reasoning in the user base currency and do NOT invent any balances or transactions.',
      },
      null,
      2
    );
  }

  // Strictly minimize data sent to Gemini: NEVER send email, phone, country, KYC status, bank IDs, or account numbers.
  const perms = state.profile.aiPermissions || {
    shareBalances: true,
    shareTransactions: true,
    shareMemories: true,
  };
  const redact = state.profile.redactSensitiveFields;
  const summary = computeFinancialSummary(state, fx);
  const hasDemo = state.transactions.some((t) => t.isDemo);
  const approvedMemories = perms.shareMemories
    ? state.memories
        .filter((m) => m.approved)
        .map((m) => ({
          category: m.category,
          title: m.title,
          detail: m.detail,
          amount: m.amount ?? null,
          currency: m.currency || baseCurrency,
          dueDate: m.dueDate ?? null,
        }))
    : [];

  return JSON.stringify(
    {
      contextShared: true,
      privacyMode: redact ? 'pii_stripped_minimum_necessary' : 'minimum_necessary',
      baseCurrency: currencyMeta,
      exchangeRates: fxBlock,
      userTargets: {
        currency: baseCurrency,
        incomePattern: state.profile.incomePattern,
        monthlyIncomeTarget: state.profile.monthlyIncome,
        monthlySavingsGoal: state.profile.monthlySavingsGoal,
        financialFocus: state.profile.financialFocus,
        includesDemoSampleTransactions: hasDemo,
      },
      approvedPersonalFinancialMemory: approvedMemories,
      metricsInBaseCurrency: perms.shareBalances
        ? {
            currency: baseCurrency,
            availableBalance: summary.availableBalance,
            recordedIncome: summary.totalIncome,
            recordedExpenses: summary.totalExpenses,
            netCashflow: summary.netCashflow,
            upcomingBillsTotal: summary.upcomingTotal,
            fxConvertedTransactionsIncluded: summary.fxConvertedCount,
            unconvertedForeignCurrencies: summary.unconvertedForeignCurrencies,
            totalTransactionCount: state.transactions.length,
            spendingByCategory: summary.byCategory,
          }
        : { pausedByUser: true, currency: baseCurrency },
      perCurrencyTotals: perms.shareBalances ? summary.perCurrencyTotals : undefined,
      upcomingBills: perms.shareTransactions
        ? summary.upcomingBills.map((b) => ({
            date: b.date,
            merchant: b.merchant,
            category: b.category,
            amount: b.amount,
            currency: b.currency || baseCurrency,
            paymentMethod: sanitizePaymentLabel(b.paymentMethod, redact),
            origin: b.isDemo ? 'sample_demo' : 'user_entry',
          }))
        : [],
      recentTransactions: perms.shareTransactions
        ? [...state.transactions]
            .filter((t) => t.status === 'completed')
            .sort((a, b) => b.date.localeCompare(a.date))
            .slice(0, 35)
            .map((t) => ({
              date: t.date,
              merchant: t.merchant,
              category: t.category,
              amount: t.amount,
              currency: t.currency || baseCurrency,
              type: t.type,
              status: t.status,
              origin: t.isDemo ? 'sample_demo' : 'user_entry',
            }))
        : [],
    },
    null,
    2
  );
}

// --- STRICT AI RESPONSE VALIDATORS ---
function parseAndValidateJson(rawText: string | undefined): Record<string, unknown> {
  const cleaned = (rawText || '').trim();
  if (!cleaned) {
    throw new Error('Gemini returned an empty response.');
  }
  const parsed: unknown = JSON.parse(cleaned);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Gemini returned an invalid JSON structure.');
  }
  return parsed as Record<string, unknown>;
}

function validateHighlights(val: unknown): ChatHighlight[] {
  if (!Array.isArray(val)) return [];
  return val
    .filter(
      (item): item is { label: string; value: string } =>
        Boolean(
          item &&
            typeof item === 'object' &&
            typeof (item as { label?: unknown }).label === 'string' &&
            typeof (item as { value?: unknown }).value === 'string'
        )
    )
    .slice(0, 4)
    .map((item) => ({
      label: item.label.trim().slice(0, 60),
      value: item.value.trim().slice(0, 40),
    }));
}

function validateSuggestedMemory(val: unknown): SuggestedMemory | undefined {
  if (!val || typeof val !== 'object' || Array.isArray(val)) return undefined;
  const obj = val as Record<string, unknown>;
  const category = String(obj.category || '').trim() as MemoryCategory;
  const title = typeof obj.title === 'string' ? obj.title.trim() : '';
  const detail = typeof obj.detail === 'string' ? obj.detail.trim() : '';
  if (!VALID_MEMORY_CATEGORIES.has(category) || !title || !detail) {
    return undefined;
  }
  const amount =
    obj.amount !== undefined && obj.amount !== null && Number.isFinite(Number(obj.amount)) && Number(obj.amount) > 0
      ? roundMoney(Number(obj.amount))
      : undefined;
  const currency =
    typeof obj.currency === 'string' && obj.currency.trim()
      ? obj.currency.trim().toUpperCase().slice(0, 6)
      : undefined;
  const dueDate =
    typeof obj.dueDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(obj.dueDate.trim())
      ? obj.dueDate.trim()
      : undefined;
  return {
    category,
    title: title.slice(0, 100),
    detail: detail.slice(0, 260),
    amount,
    currency,
    dueDate,
  };
}

function validateAssistantPayload(rawText: string | undefined) {
  const obj = parseAndValidateJson(rawText);
  if (typeof obj.reply !== 'string' || !obj.reply.trim()) {
    throw new Error('AI response validation failed: missing reply text.');
  }
  const transcript = typeof obj.transcript === 'string' && obj.transcript.trim() ? obj.transcript.trim() : undefined;
  const intent = typeof obj.intent === 'string' ? obj.intent.trim().slice(0, 120) : undefined;
  const highlights = validateHighlights(obj.highlights);
  const suggestedFollowUps = Array.isArray(obj.suggestedFollowUps)
    ? obj.suggestedFollowUps
        .filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
        .slice(0, 3)
    : [];
  const suggestedMemory = validateSuggestedMemory(obj.suggestedMemory);
  return {
    transcript,
    reply: obj.reply.trim(),
    intent,
    highlights,
    suggestedFollowUps,
    suggestedMemory,
  };
}

function validateVoicePayload(rawText: string | undefined) {
  const obj = parseAndValidateJson(rawText);
  if (typeof obj.reply !== 'string' || !obj.reply.trim()) {
    throw new Error('AI voice response validation failed: missing reply.');
  }
  return {
    transcript: typeof obj.transcript === 'string' && obj.transcript.trim() ? obj.transcript.trim() : undefined,
    intent: typeof obj.intent === 'string' ? obj.intent.trim().slice(0, 120) : 'Financial inquiry',
    reply: obj.reply.trim(),
    highlights: validateHighlights(obj.highlights),
  };
}

function validateReceiptPayload(rawText: string | undefined, fallbackCurrency: string) {
  const obj = parseAndValidateJson(rawText);
  if (typeof obj.merchant !== 'string' || !obj.merchant.trim()) {
    throw new Error('Receipt extraction validation failed: could not identify merchant or document issuer.');
  }
  const total = Number(obj.total);
  if (!Number.isFinite(total) || total < 0) {
    throw new Error('Receipt extraction validation failed: invalid total amount.');
  }
  const subtotal = Number.isFinite(Number(obj.subtotal)) ? Math.max(0, Number(obj.subtotal)) : total;
  const tax = Number.isFinite(Number(obj.tax)) ? Math.max(0, Number(obj.tax)) : 0;

  const lineItems = Array.isArray(obj.lineItems)
    ? obj.lineItems
        .filter((it): it is Record<string, unknown> => Boolean(it && typeof it === 'object'))
        .map((it) => ({
          name: typeof it.name === 'string' ? it.name.trim().slice(0, 120) : 'Item',
          quantity: Number.isFinite(Number(it.quantity)) && Number(it.quantity) > 0 ? Number(it.quantity) : 1,
          price: Number.isFinite(Number(it.price)) && Number(it.price) >= 0 ? Number(it.price) : 0,
        }))
    : [];

  return {
    documentType:
      typeof obj.documentType === 'string' && obj.documentType.trim()
        ? obj.documentType.trim().slice(0, 60)
        : 'Shopping Receipt',
    merchant: obj.merchant.trim().slice(0, 120),
    date:
      typeof obj.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(obj.date.trim())
        ? obj.date.trim()
        : new Date().toISOString().slice(0, 10),
    currency:
      typeof obj.currency === 'string' && obj.currency.trim()
        ? obj.currency.trim().slice(0, 6).toUpperCase()
        : fallbackCurrency,
    subtotal: Number(subtotal.toFixed(2)),
    tax: Number(tax.toFixed(2)),
    total: Number(total.toFixed(2)),
    category:
      typeof obj.category === 'string' && obj.category.trim()
        ? obj.category.trim().slice(0, 60)
        : 'Shopping',
    paymentMethod:
      typeof obj.paymentMethod === 'string' && obj.paymentMethod.trim()
        ? obj.paymentMethod.trim().slice(0, 60)
        : 'Card',
    lineItems,
    aiSummary:
      typeof obj.aiSummary === 'string' && obj.aiSummary.trim()
        ? obj.aiSummary.trim()
        : 'Document parsed and validated by Gemini.',
  };
}

function validateBehaviourPayload(
  rawText: string | undefined,
  facts: ReturnType<typeof computeBehaviourFacts>
): Omit<BehaviourReport, 'generatedAt' | 'isDemoReport'> {
  const obj = parseAndValidateJson(rawText);
  if (typeof obj.executiveSummary !== 'string' || !obj.executiveSummary.trim()) {
    throw new Error('Behaviour analysis validation failed: missing executiveSummary.');
  }

  const patterns = Array.isArray(obj.patterns)
    ? obj.patterns
        .filter((p): p is Record<string, unknown> => Boolean(p && typeof p === 'object'))
        .map((p) => ({
          title: String(p.title || 'Spending trend').slice(0, 100),
          category: String(p.category || 'General').slice(0, 60),
          monthlyImpact: Number.isFinite(Number(p.monthlyImpact)) ? Math.max(0, Number(p.monthlyImpact)) : 0,
          trend: (p.trend === 'rising' || p.trend === 'improving' ? p.trend : 'steady') as
            | 'rising'
            | 'steady'
            | 'improving',
          confidence: (p.confidence === 'High' || p.confidence === 'Low' ? p.confidence : 'Moderate') as
            | 'High'
            | 'Moderate'
            | 'Low',
          explanation: String(p.explanation || '').slice(0, 420),
          uncertaintyNote: String(
            p.uncertaintyNote || 'Derived strictly from available ledger dates; longer history could shift baseline.'
          ).slice(0, 260),
          evidenceTransactions: Array.isArray(p.evidenceTransactions)
            ? p.evidenceTransactions.filter((s): s is string => typeof s === 'string').slice(0, 4)
            : [],
        }))
    : [];

  const repeatedPurchases = Array.isArray(obj.repeatedPurchases)
    ? obj.repeatedPurchases
        .filter((r): r is Record<string, unknown> => Boolean(r && typeof r === 'object'))
        .map((r) => ({
          merchant: String(r.merchant || 'Merchant').slice(0, 100),
          occurrences: Number.isFinite(Number(r.occurrences)) ? Math.max(1, Math.round(Number(r.occurrences))) : 2,
          cadence: String(r.cadence || 'Recurring').slice(0, 40),
          totalSpent: Number.isFinite(Number(r.totalSpent)) ? Math.max(0, Number(r.totalSpent)) : 0,
          estimatedAnnualCost: Number.isFinite(Number(r.estimatedAnnualCost))
            ? Math.max(0, Number(r.estimatedAnnualCost))
            : 0,
          suggestion: String(r.suggestion || '').slice(0, 280),
          evidenceTransactions: Array.isArray(r.evidenceTransactions)
            ? r.evidenceTransactions.filter((s): s is string => typeof s === 'string').slice(0, 4)
            : [],
        }))
    : [];

  const anomalies = Array.isArray(obj.anomalies)
    ? obj.anomalies
        .filter((a): a is Record<string, unknown> => Boolean(a && typeof a === 'object'))
        .map((a) => ({
          merchant: String(a.merchant || 'Merchant').slice(0, 100),
          date: String(a.date || '').slice(0, 20),
          amount: Number.isFinite(Number(a.amount)) ? Math.max(0, Number(a.amount)) : 0,
          severity: (a.severity === 'high' ? 'high' : 'medium') as 'medium' | 'high',
          reason: String(a.reason || '').slice(0, 300),
          uncertaintyNote: String(
            a.uncertaintyNote || 'Could be an intentional one-time necessity; verify context before adjusting.'
          ).slice(0, 240),
          evidence: String(a.evidence || '').slice(0, 220),
        }))
    : [];

  const behaviourChanges = Array.isArray(obj.behaviourChanges)
    ? obj.behaviourChanges
        .filter((c): c is Record<string, unknown> => Boolean(c && typeof c === 'object'))
        .map((c) => ({
          title: String(c.title || 'Behaviour shift').slice(0, 100),
          periodComparison: String(c.periodComparison || facts.dateRange).slice(0, 80),
          direction: (c.direction === 'increased' || c.direction === 'decreased' ? c.direction : 'shifted') as
            | 'increased'
            | 'decreased'
            | 'shifted',
          explanation: String(c.explanation || '').slice(0, 320),
          evidence: String(c.evidence || '').slice(0, 240),
        }))
    : [];

  const actionPlan = Array.isArray(obj.actionPlan)
    ? obj.actionPlan
        .filter((a): a is Record<string, unknown> => Boolean(a && typeof a === 'object'))
        .map((a) => ({
          title: String(a.title || 'Action step').slice(0, 100),
          estimatedMonthlySavings: Number.isFinite(Number(a.estimatedMonthlySavings))
            ? Math.max(0, Number(a.estimatedMonthlySavings))
            : 0,
          difficulty: (a.difficulty === 'Easy' || a.difficulty === 'Focused' ? a.difficulty : 'Moderate') as
            | 'Easy'
            | 'Moderate'
            | 'Focused',
          steps: String(a.steps || '').slice(0, 300),
          evidenceBasis: String(a.evidenceBasis || '').slice(0, 200),
        }))
    : [];

  return {
    executiveSummary: obj.executiveSummary.trim(),
    dataCoverageNote:
      typeof obj.dataCoverageNote === 'string' && obj.dataCoverageNote.trim()
        ? obj.dataCoverageNote.trim()
        : `Analysed ${facts.transactionCount} transactions (${facts.dateRange}). Short observation windows carry moderate trend uncertainty.`,
    savingsRatePercent: facts.savingsRatePercent,
    majorCategories: facts.majorCategories.slice(0, 6),
    patterns,
    repeatedPurchases,
    anomalies,
    behaviourChanges,
    actionPlan,
  };
}

function validateSimulatorReasoning(
  rawText: string | undefined,
  fallbackRec: 'spend_now' | 'delay_purchase' | 'cheaper_alternative'
) {
  const obj = parseAndValidateJson(rawText);
  if (typeof obj.geminiInterpretation !== 'string' || !obj.geminiInterpretation.trim()) {
    throw new Error('Simulator reasoning validation failed: missing interpretation.');
  }
  const rec =
    obj.recommendedStrategy === 'spend_now' ||
    obj.recommendedStrategy === 'delay_purchase' ||
    obj.recommendedStrategy === 'cheaper_alternative'
      ? obj.recommendedStrategy
      : fallbackRec;

  const tradeOffs = Array.isArray(obj.tradeOffs)
    ? obj.tradeOffs
        .filter((t): t is Record<string, unknown> => Boolean(t && typeof t === 'object'))
        .map((t) => ({
          strategyLabel: String(t.strategyLabel || '').slice(0, 60),
          pros: String(t.pros || '').slice(0, 260),
          cons: String(t.cons || '').slice(0, 260),
        }))
    : [];

  return {
    recommendedStrategy: rec as 'spend_now' | 'delay_purchase' | 'cheaper_alternative',
    geminiInterpretation: obj.geminiInterpretation.trim(),
    tradeOffs,
    uncertaintyNotice:
      typeof obj.uncertaintyNotice === 'string' && obj.uncertaintyNotice.trim()
        ? obj.uncertaintyNotice.trim()
        : 'All figures are deterministic projections based strictly on your stated assumptions and do not guarantee future cashflow.',
  };
}

async function withRetry<T>(fn: () => Promise<T>, retries = 1, delayMs = 1500): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (
      retries > 0 &&
      (msg.includes('429') ||
        msg.includes('RESOURCE_EXHAUSTED') ||
        msg.includes('503') ||
        msg.includes('UNAVAILABLE'))
    ) {
      await new Promise((r) => setTimeout(r, delayMs));
      return withRetry(fn, retries - 1, delayMs * 2);
    }
    throw err;
  }
}

function formatGeminiError(err: unknown): { status: number; message: string } {
  const rawMsg = err instanceof Error ? err.message : String(err);
  let extractedMsg = rawMsg;
  if (rawMsg.trim().startsWith('{')) {
    try {
      const parsed = JSON.parse(rawMsg) as { error?: { message?: string } };
      if (parsed?.error?.message) {
        extractedMsg = parsed.error.message;
      }
    } catch {
      // Keep rawMsg
    }
  }
  if (rawMsg.includes('GEMINI_API_KEY')) {
    return { status: 400, message: 'Gemini API key is missing. Please configure GEMINI_API_KEY in Settings > Secrets.' };
  }
  if (rawMsg.includes('API_KEY_INVALID') || rawMsg.includes('PERMISSION_DENIED') || rawMsg.includes('403')) {
    return { status: 403, message: 'Gemini API key was rejected. Please verify GEMINI_API_KEY in Settings > Secrets.' };
  }
  if (rawMsg.includes('RESOURCE_EXHAUSTED') || rawMsg.includes('429')) {
    return { status: 429, message: 'Gemini API quota reached. Please wait a moment and try again.' };
  }
  if (rawMsg.includes('503') || rawMsg.includes('UNAVAILABLE')) {
    return { status: 503, message: 'Gemini AI is temporarily experiencing high demand. Please retry in a few seconds.' };
  }
  if (rawMsg.includes('validation failed')) {
    return { status: 502, message: extractedMsg };
  }
  return { status: 500, message: extractedMsg || 'Unexpected error communicating with Gemini API.' };
}

async function startServer() {
  const app = express();
  const httpServer = http.createServer(app);
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });
  app.use(express.json({ limit: '20mb' }));

  // Register authentication, 2FA, security, bank connection & KYC verification routes
  registerAuthRoutes(app);
  registerBankingAndVerificationRoutes(app);

  // --- STATE, FX, PROFILE & MEMORY ENDPOINTS ---
  app.get('/api/state', authenticateSession, (req: AuthenticatedRequest, res) => {
    const { state } = loadUserStore(req);
    res.json(state);
  });

  app.get('/api/fx', async (req, res) => {
    const base = normalizeCurrencyCode(
      typeof req.query.base === 'string' ? req.query.base : 'NGN',
      'NGN'
    );
    const refresh = req.query.refresh === 'true';
    const snapshot = await getLiveFxRates(refresh);
    res.json({
      ...snapshot,
      requestedBase: base,
      pairRates: buildPairRatesForBase(base, snapshot),
    });
  });

  app.put('/api/profile', authenticateSession, (req: AuthenticatedRequest, res) => {
    const { db, user, state } = loadUserStore(req);
    const updates = (req.body || {}) as Partial<UserProfile> & { startCleanWorkspace?: boolean };
    const nextCurrency =
      typeof updates.currency === 'string' && VALID_CURRENCY_CODES.has(updates.currency.toUpperCase())
        ? normalizeCurrencyCode(updates.currency, state.profile.currency)
        : state.profile.currency;

    const parseFiniteNum = (val: unknown, fallback: number, minVal = 0) => {
      if (val === undefined || val === null) return fallback;
      const num = Number(val);
      return Number.isFinite(num) && num >= minVal ? roundMoney(num) : fallback;
    };

    const validPatterns = new Set<IncomePattern>([
      'monthly_salary',
      'biweekly_weekly',
      'freelance_variable',
      'business_owner',
      'student_mixed',
    ]);

    const nextName =
      typeof updates.name === 'string' && updates.name.trim()
        ? updates.name.trim().slice(0, 80)
        : state.profile.name;
    user.fullName = nextName;
    user.updatedAt = new Date().toISOString();

    state.profile = {
      ...state.profile,
      name: nextName,
      email: user.email,
      country:
        typeof updates.country === 'string' && updates.country.trim()
          ? updates.country.trim().slice(0, 80)
          : state.profile.country,
      currency: nextCurrency,
      incomePattern:
        updates.incomePattern && validPatterns.has(updates.incomePattern)
          ? updates.incomePattern
          : state.profile.incomePattern,
      onboardingCompleted:
        typeof updates.onboardingCompleted === 'boolean'
          ? updates.onboardingCompleted
          : state.profile.onboardingCompleted,
      financialFocus:
        typeof updates.financialFocus === 'string'
          ? updates.financialFocus.trim().slice(0, 240)
          : state.profile.financialFocus,
      monthlyIncome: parseFiniteNum(updates.monthlyIncome, state.profile.monthlyIncome, 0),
      monthlyExpenseEstimate: parseFiniteNum(
        updates.monthlyExpenseEstimate,
        state.profile.monthlyExpenseEstimate ?? 0,
        0
      ),
      monthlySavingsGoal: parseFiniteNum(updates.monthlySavingsGoal, state.profile.monthlySavingsGoal, 0),
      startingBalance: parseFiniteNum(updates.startingBalance, state.profile.startingBalance, -1_000_000_000),
      autoSpeakVoice:
        typeof updates.autoSpeakVoice === 'boolean'
          ? updates.autoSpeakVoice
          : state.profile.autoSpeakVoice,
      aiContextConsent:
        typeof updates.aiContextConsent === 'boolean'
          ? updates.aiContextConsent
          : state.profile.aiContextConsent,
      redactSensitiveFields:
        typeof updates.redactSensitiveFields === 'boolean'
          ? updates.redactSensitiveFields
          : state.profile.redactSensitiveFields,
      aiPermissions: updates.aiPermissions
        ? {
            shareBalances: Boolean(updates.aiPermissions.shareBalances),
            shareTransactions: Boolean(updates.aiPermissions.shareTransactions),
            shareMemories: Boolean(updates.aiPermissions.shareMemories),
          }
        : state.profile.aiPermissions,
      notifications: updates.notifications
        ? {
            securityAlerts: Boolean(updates.notifications.securityAlerts),
            weeklyDigest: Boolean(updates.notifications.weeklyDigest),
            unusualSpendAlerts: Boolean(updates.notifications.unusualSpendAlerts),
            upcomingBillReminders: Boolean(updates.notifications.upcomingBillReminders),
          }
        : state.profile.notifications,
    };

    if (updates.startCleanWorkspace) {
      state.transactions = state.transactions.filter((t) => !t.isDemo);
      state.memories = state.memories.filter((m) => !m.isDemo);
      state.behaviourReport = null;
    }

    recordActivity(state, 'profile', 'Profile Updated', `Updated profile preferences (${nextCurrency}).`);
    persistUserStore(db, user.id, state);
    res.json(state.profile);
  });

  app.post('/api/memories', authenticateSession, (req: AuthenticatedRequest, res) => {
    const { db, user, state } = loadUserStore(req);
    const body = (req.body || {}) as Partial<FinancialMemoryItem>;
    const category = String(body.category || '') as MemoryCategory;
    if (!VALID_MEMORY_CATEGORIES.has(category) || !body.title?.trim() || !body.detail?.trim()) {
      res.status(400).json({ error: 'Valid category, title, and detail are required.' });
      return;
    }
    const parsedAmount =
      body.amount !== undefined && body.amount !== null && String(body.amount).trim() !== ''
        ? Number(body.amount)
        : undefined;
    if (parsedAmount !== undefined && (!Number.isFinite(parsedAmount) || parsedAmount < 0)) {
      res.status(400).json({ error: 'Memory amount must be a valid non-negative number.' });
      return;
    }
    const cleanDue =
      body.dueDate && /^\d{4}-\d{2}-\d{2}$/.test(String(body.dueDate).trim())
        ? String(body.dueDate).trim()
        : undefined;
    const itemCurrency =
      typeof body.currency === 'string' && body.currency.trim()
        ? body.currency.trim().toUpperCase().slice(0, 6)
        : state.profile.currency;

    const item: FinancialMemoryItem = {
      id: `mem-${Date.now()}`,
      category,
      title: body.title.trim().slice(0, 100),
      detail: body.detail.trim().slice(0, 280),
      amount: parsedAmount !== undefined ? roundMoney(parsedAmount) : undefined,
      currency: itemCurrency,
      dueDate: cleanDue,
      approved: body.approved !== false,
      isDemo: false,
      updatedAt: new Date().toISOString(),
    };
    state.memories.unshift(item);
    persistUserStore(db, user.id, state);
    res.status(201).json(item);
  });

  app.put('/api/memories/:id', authenticateSession, (req: AuthenticatedRequest, res) => {
    const { db, user, state } = loadUserStore(req);
    const idx = state.memories.findIndex((m) => m.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Memory item not found.' });
      return;
    }
    const updates = (req.body || {}) as Partial<FinancialMemoryItem>;
    const current = state.memories[idx];
    const nextCat = updates.category && VALID_MEMORY_CATEGORIES.has(updates.category)
      ? updates.category
      : current.category;

    let nextAmount = current.amount;
    if (updates.amount !== undefined) {
      if (updates.amount === null || String(updates.amount).trim() === '') {
        nextAmount = undefined;
      } else {
        const parsed = Number(updates.amount);
        if (!Number.isFinite(parsed) || parsed < 0) {
          res.status(400).json({ error: 'Memory amount must be a valid non-negative number.' });
          return;
        }
        nextAmount = Number(parsed.toFixed(2));
      }
    }

    const nextDue =
      updates.dueDate !== undefined
        ? updates.dueDate && /^\d{4}-\d{2}-\d{2}$/.test(String(updates.dueDate).trim())
          ? String(updates.dueDate).trim()
          : undefined
        : current.dueDate;

    state.memories[idx] = {
      ...current,
      category: nextCat,
      title: typeof updates.title === 'string' && updates.title.trim() ? updates.title.trim().slice(0, 100) : current.title,
      detail: typeof updates.detail === 'string' && updates.detail.trim() ? updates.detail.trim().slice(0, 280) : current.detail,
      amount: nextAmount !== undefined ? roundMoney(nextAmount) : undefined,
      currency:
        typeof updates.currency === 'string' && updates.currency.trim()
          ? updates.currency.trim().toUpperCase().slice(0, 6)
          : current.currency || state.profile.currency,
      dueDate: nextDue,
      approved: typeof updates.approved === 'boolean' ? updates.approved : current.approved,
      isDemo: false,
      updatedAt: new Date().toISOString(),
    };
    persistUserStore(db, user.id, state);
    res.json(state.memories[idx]);
  });

  app.delete('/api/memories/:id', authenticateSession, (req: AuthenticatedRequest, res) => {
    const { db, user, state } = loadUserStore(req);
    state.memories = state.memories.filter((m) => m.id !== req.params.id);
    persistUserStore(db, user.id, state);
    res.json({ deleted: req.params.id });
  });

  app.get('/api/transactions', authenticateSession, (req: AuthenticatedRequest, res) => {
    const { state } = loadUserStore(req);
    res.json({ transactions: state.transactions });
  });

  app.post('/api/transactions', authenticateSession, (req: AuthenticatedRequest, res) => {
    const { db, user, state } = loadUserStore(req);
    const body = (req.body || {}) as Partial<Omit<Transaction, 'id' | 'isDemo'>> & {
      allowDuplicate?: boolean;
    };
    const numericAmount = Number(body.amount);
    const cleanDate = typeof body.date === 'string' ? body.date.trim().slice(0, 10) : '';
    if (
      !body.merchant ||
      !String(body.merchant).trim() ||
      !Number.isFinite(numericAmount) ||
      numericAmount <= 0 ||
      !/^\d{4}-\d{2}-\d{2}$/.test(cleanDate)
    ) {
      res.status(400).json({ error: 'Valid merchant, YYYY-MM-DD date, and positive amount are required.' });
      return;
    }
    const txCurrency =
      typeof body.currency === 'string' && body.currency.trim()
        ? body.currency.trim().toUpperCase().slice(0, 6)
        : state.profile.currency;

    const candidateType: 'income' | 'expense' = body.type === 'income' ? 'income' : 'expense';
    const duplicate = findDuplicateTransaction(state.transactions, {
      date: cleanDate,
      merchant: String(body.merchant),
      amount: roundMoney(numericAmount),
      currency: txCurrency,
      type: candidateType,
    });
    if (duplicate && !body.allowDuplicate) {
      res.status(409).json({
        error: `Possible duplicate entry detected: "${duplicate.merchant}" for ${duplicate.amount} ${duplicate.currency} on ${duplicate.date}. Confirm to save anyway.`,
        duplicateOf: duplicate,
      });
      return;
    }

    const tx: Transaction = {
      id: `user-tx-${Date.now()}`,
      date: cleanDate,
      merchant: String(body.merchant).trim().slice(0, 120),
      category: String(body.category || 'Other').trim().slice(0, 60) || 'Other',
      amount: roundMoney(numericAmount),
      currency: txCurrency,
      type: candidateType,
      paymentMethod: String(body.paymentMethod || 'Card').trim().slice(0, 60) || 'Card',
      status: body.status === 'upcoming' ? 'upcoming' : 'completed',
      notes: body.notes ? String(body.notes).trim().slice(0, 240) : '',
      isDemo: false,
      source: body.receiptId ? 'receipt' : body.source || 'manual',
      receiptId: typeof body.receiptId === 'string' ? body.receiptId.slice(0, 80) : undefined,
    };
    state.transactions.unshift(tx);
    if (tx.receiptId) {
      const rec = state.receipts.find((r) => r.id === tx.receiptId);
      if (rec) rec.savedToLedger = true;
    }
    persistUserStore(db, user.id, state);
    res.status(201).json(tx);
  });

  app.put('/api/transactions/:id', authenticateSession, (req: AuthenticatedRequest, res) => {
    const { db, user, state } = loadUserStore(req);
    const idx = state.transactions.findIndex((t) => t.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Transaction not found.' });
      return;
    }
    const current = state.transactions[idx];
    const body = (req.body || {}) as Partial<Transaction>;

    const nextAmount =
      body.amount !== undefined ? Number(body.amount) : current.amount;
    if (!Number.isFinite(nextAmount) || nextAmount <= 0) {
      res.status(400).json({ error: 'Transaction amount must be a positive number.' });
      return;
    }

    const nextDate =
      typeof body.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.date.trim())
        ? body.date.trim()
        : current.date;

    const nextCurrency =
      typeof body.currency === 'string' && body.currency.trim()
        ? body.currency.trim().toUpperCase().slice(0, 6)
        : current.currency;

    state.transactions[idx] = {
      ...current,
      date: nextDate,
      merchant:
        typeof body.merchant === 'string' && body.merchant.trim()
          ? body.merchant.trim().slice(0, 120)
          : current.merchant,
      category:
        typeof body.category === 'string' && body.category.trim()
          ? body.category.trim().slice(0, 60)
          : current.category,
      amount: roundMoney(nextAmount),
      currency: nextCurrency,
      type: body.type === 'income' ? 'income' : body.type === 'expense' ? 'expense' : current.type,
      paymentMethod:
        typeof body.paymentMethod === 'string' && body.paymentMethod.trim()
          ? body.paymentMethod.trim().slice(0, 60)
          : current.paymentMethod,
      status: body.status === 'upcoming' ? 'upcoming' : body.status === 'completed' ? 'completed' : current.status,
      notes: body.notes !== undefined ? String(body.notes).trim().slice(0, 240) : current.notes,
      isDemo: false,
    };

    recordActivity(state, 'data', 'Transaction Edited', `Updated ${state.transactions[idx].merchant} (${state.transactions[idx].currency}).`);
    persistUserStore(db, user.id, state);
    res.json(state.transactions[idx]);
  });

  app.delete('/api/transactions/:id', authenticateSession, (req: AuthenticatedRequest, res) => {
    const { db, user, state } = loadUserStore(req);
    const exists = state.transactions.some((t) => t.id === req.params.id);
    if (!exists) {
      res.status(404).json({ error: 'Transaction not found.' });
      return;
    }
    state.transactions = state.transactions.filter((t) => t.id !== req.params.id);
    persistUserStore(db, user.id, state);
    res.json({ deleted: req.params.id });
  });

  app.post('/api/demo/clear', authenticateSession, (req: AuthenticatedRequest, res) => {
    const { db, user, state } = loadUserStore(req);
    state.transactions = state.transactions.filter((t) => !t.isDemo);
    state.memories = state.memories.filter((m) => !m.isDemo);
    state.bankConnections = (state.bankConnections || []).filter((b) => !b.isDemo);
    state.behaviourReport = null;
    recordActivity(state, 'data', 'Sample Data Cleared', 'Removed sample demo transactions and memories.');
    persistUserStore(db, user.id, state);
    res.json(state);
  });

  app.post('/api/demo/restore', authenticateSession, (req: AuthenticatedRequest, res) => {
    const { db, user, state } = loadUserStore(req);
    const userOnlyTx = state.transactions.filter((t) => !t.isDemo);
    const userOnlyMem = state.memories.filter((m) => !m.isDemo);
    state.transactions = [...userOnlyTx, ...SAMPLE_TRANSACTIONS.map((t) => ({ ...t }))];
    state.memories = [...userOnlyMem, ...SAMPLE_MEMORIES.map((m) => ({ ...m }))];
    state.behaviourReport = null;
    recordActivity(state, 'data', 'Sample Data Restored', 'Restored BioSpend sample dataset alongside personal entries.');
    persistUserStore(db, user.id, state);
    res.json(state);
  });

  app.post('/api/conversations/clear', authenticateSession, (req: AuthenticatedRequest, res) => {
    const { db, user, state } = loadUserStore(req);
    state.conversations = [];
    persistUserStore(db, user.id, state);
    res.json({ cleared: true });
  });

  // --- 1. AI MONEY ASSISTANT (TEXT + AUDIO + IMAGE + MEMORY AWARE) ---
  app.post('/api/assistant/chat', authenticateSession, async (req: AuthenticatedRequest, res) => {
    try {
      const ai = getAiClient();
      const { db, user, state } = loadUserStore(req);
      const {
        message = '',
        audioBase64,
        audioMimeType,
        audioName,
        imageBase64,
        imageMimeType,
        imageName,
      } = req.body as {
        message?: string;
        audioBase64?: string;
        audioMimeType?: string;
        audioName?: string;
        imageBase64?: string;
        imageMimeType?: string;
        imageName?: string;
      };

      if (!message.trim() && !audioBase64 && !imageBase64) {
        res.status(400).json({ error: 'Provide a text question, audio input, or image.' });
        return;
      }

      let validAudioMime = '';
      if (audioBase64 || audioMimeType) {
        const audioCheck = validateMediaInput('audio', audioBase64, audioMimeType);
        if (!audioCheck.valid) {
          res.status(400).json({ error: audioCheck.error });
          return;
        }
        validAudioMime = audioCheck.normalizedMime;
      }

      let validImageMime = '';
      if (imageBase64 || imageMimeType) {
        const imgCheck = validateMediaInput('image', imageBase64, imageMimeType);
        if (!imgCheck.valid) {
          res.status(400).json({ error: imgCheck.error });
          return;
        }
        validImageMime = imgCheck.normalizedMime;
      }

      const recentHistory = state.conversations
        .slice(-8)
        .map((m) => `${m.role === 'user' ? 'User' : 'BioSpend'}: ${m.text}`)
        .join('\n');

      const fx = await getLiveFxRates();
      const baseMeta = getCurrencyMeta(state.profile.currency);
      const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];

      if (imageBase64 && validImageMime) {
        parts.push({
          inlineData: {
            mimeType: validImageMime,
            data: imageBase64,
          },
        });
      }

      const hasAudio = Boolean(audioBase64 && validAudioMime);
      if (hasAudio) {
        parts.push({
          inlineData: {
            mimeType: validAudioMime,
            data: audioBase64!,
          },
        });
      }

      const userPromptText =
        message.trim() ||
        (hasAudio
          ? 'Transcribe the attached audio verbatim in transcript, identify the user financial intent, and answer using the user financial context.'
          : 'Analyze this uploaded financial document, receipt, or screenshot in the context of my finances.');

      parts.push({
        text: `USER FINANCIAL CONTEXT (Includes only user-approved Personal Financial Memory when contextShared=true):\n${buildContextPrompt(state, fx)}\n\nRECENT CONVERSATION:\n${recentHistory || 'None'}\n\nCURRENT REQUEST:\n${userPromptText}`,
      });

      const response = await withRetry(() =>
        ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: { parts },
          config: {
            systemInstruction:
              `You are BioSpend AI ("Understand your spending. Care for your financial future."). User base currency is ${baseMeta.code} (${baseMeta.symbol}, ${baseMeta.name}). Strict rules: (1) NEVER invent balances, transactions, or financial history—cite only facts present in USER FINANCIAL CONTEXT. (2) Do NOT guarantee future financial outcomes; state assumptions explicitly. (3) CURRENCY INTELLIGENCE: Format monetary values cleanly with symbol and currency code (e.g. ${baseMeta.symbol}50,000 ${baseMeta.code}). Distinguish base currency amounts from foreign-currency entries (e.g. USD transactions), never assume 1:1 parity across currencies, and when converting currencies use ONLY the rates in exchangeRates while explicitly stating the rate and lastUpdated timestamp (noting live rates are market snapshots). If exchangeRates.available is false, say live exchange rates are currently unavailable and never invent a rate. (4) If audio is attached, transcribe it verbatim in transcript. (5) Respect approvedPersonalFinancialMemory when contextShared is true. (6) Only populate suggestedMemory if the user explicitly stated a NEW goal, recurring expense, spending preference, or upcoming obligation worth remembering for future conversations (include currency code). Return valid JSON matching the schema.`,
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                transcript: { type: Type.STRING },
                intent: { type: Type.STRING },
                reply: { type: Type.STRING },
                highlights: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      label: { type: Type.STRING },
                      value: { type: Type.STRING },
                    },
                    required: ['label', 'value'],
                  },
                },
                suggestedFollowUps: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                },
                suggestedMemory: {
                  type: Type.OBJECT,
                  properties: {
                    category: {
                      type: Type.STRING,
                      description: 'goal, recurring_expense, preference, or obligation',
                    },
                    title: { type: Type.STRING },
                    detail: { type: Type.STRING },
                    amount: { type: Type.NUMBER },
                    currency: { type: Type.STRING },
                    dueDate: { type: Type.STRING },
                  },
                },
              },
              required: ['intent', 'reply', 'highlights', 'suggestedFollowUps'],
            },
          },
        })
      );

      const validated = validateAssistantPayload(response.text);
      const userEffectiveText = message.trim() || validated.transcript || userPromptText;

      const userAttachments: ChatMessage['attachments'] = [];
      if (audioBase64) {
        userAttachments.push({ type: 'audio', label: audioName || 'Audio Recording' });
      }
      if (imageBase64 && validImageMime) {
        userAttachments.push({
          type: 'image',
          label: imageName || 'Uploaded Image',
          previewUrl: `data:${validImageMime};base64,${imageBase64}`,
        });
      }

      const now = new Date().toISOString();
      const userMsg: ChatMessage = {
        id: `msg-u-${Date.now()}`,
        role: 'user',
        text: userEffectiveText,
        transcript: hasAudio ? validated.transcript : undefined,
        timestamp: now,
        attachments: userAttachments.length ? userAttachments : undefined,
      };

      const assistantMsg: ChatMessage = {
        id: `msg-a-${Date.now() + 1}`,
        role: 'assistant',
        text: validated.reply,
        intent: validated.intent,
        timestamp: new Date().toISOString(),
        highlights: validated.highlights,
        suggestedFollowUps: validated.suggestedFollowUps,
        suggestedMemory: validated.suggestedMemory,
      };

      state.conversations.push(userMsg, assistantMsg);
      if (state.conversations.length > 40) {
        state.conversations = state.conversations.slice(-40);
      }
      persistUserStore(db, user.id, state);

      res.json({ userMsg, assistantMsg });
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // --- 2. VOICE ASSISTANT ---
  app.post('/api/voice/converse', authenticateSession, async (req: AuthenticatedRequest, res) => {
    try {
      const ai = getAiClient();
      const { db, user, state } = loadUserStore(req);
      const { audioBase64, audioMimeType, textQuery, speakReply } = req.body as {
        audioBase64?: string;
        audioMimeType?: string;
        textQuery?: string;
        speakReply?: boolean;
      };

      const hasAudio = Boolean(audioBase64 || audioMimeType);
      let validAudioMime = '';

      if (hasAudio) {
        const audioCheck = validateMediaInput('audio', audioBase64, audioMimeType);
        if (!audioCheck.valid) {
          res.status(400).json({ error: audioCheck.error });
          return;
        }
        validAudioMime = audioCheck.normalizedMime;
      }

      const cleanTextQuery = (textQuery || '').trim();
      if (!cleanTextQuery && !audioBase64) {
        res.status(400).json({ error: 'Please record audio, upload an audio file, or enter a question.' });
        return;
      }

      const fx = await getLiveFxRates();
      const baseMeta = getCurrencyMeta(state.profile.currency);
      const voiceParts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];
      if (audioBase64 && validAudioMime) {
        voiceParts.push({
          inlineData: {
            mimeType: validAudioMime,
            data: audioBase64,
          },
        });
      }
      voiceParts.push({
        text: `USER FINANCIAL CONTEXT:\n${buildContextPrompt(state, fx)}\n\n${
          cleanTextQuery
            ? `SPOKEN QUESTION:\n"${cleanTextQuery}"`
            : 'Listen to the attached audio carefully. Produce an exact readable transcript of what the user said, identify their financial intent, and respond conversationally using their financial context.'
        }`,
      });

      const answerResponse = await withRetry(() =>
        ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: { parts: voiceParts },
          config: {
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            systemInstruction:
              `You are BioSpend AI Voice Advisor ("Understand your spending. Care for your financial future."). User base currency is ${baseMeta.code} (${baseMeta.symbol}, ${baseMeta.name}). Always return a readable transcript, identify the financial intent, and answer in clear, natural spoken English referencing only real facts from USER FINANCIAL CONTEXT without inventing balances, guaranteeing future outcomes, or inventing exchange rates. Clearly distinguish base currency (${baseMeta.code}) vs foreign currencies and cite the exchange rate + lastUpdated timestamp if converting. Return valid JSON matching the schema.`,
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                transcript: { type: Type.STRING },
                intent: { type: Type.STRING },
                reply: { type: Type.STRING },
                highlights: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      label: { type: Type.STRING },
                      value: { type: Type.STRING },
                    },
                    required: ['label', 'value'],
                  },
                },
              },
              required: ['transcript', 'intent', 'reply', 'highlights'],
            },
          },
        })
      );

      const validated = validateVoicePayload(answerResponse.text);
      const finalTranscript = cleanTextQuery || validated.transcript || 'Audio question processed';

      let audioWavBase64: string | undefined;
      if (speakReply !== false) {
        try {
          const ttsAi = getTtsClient();
          const ttsResponse = await ttsAi.models.generateContent({
            model: 'gemini-3.8-flash-lite-tts',
            contents: [
              {
                role: 'user',
                parts: [
                  {
                    text: validated.reply,
                    speechMetadata: {
                      style: 'Warm, confident, articulate financial intelligence advisor',
                    },
                  },
                ],
              },
            ],
            config: {
              responseModalities: ['AUDIO'],
              speechConfig: {
                voiceConfig: {
                  prebuiltVoiceConfig: { voiceName: 'Kore' },
                },
              },
            },
          });
          audioWavBase64 = ttsResponse.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
        } catch (ttsErr) {
          console.warn('TTS generation skipped:', ttsErr);
        }
      }

      const turn: VoiceTurn = {
        id: `voice-${Date.now()}`,
        timestamp: new Date().toISOString(),
        transcript: finalTranscript,
        intent: validated.intent,
        reply: validated.reply,
        highlights: validated.highlights,
        audioWavBase64,
      };

      state.voiceHistory.unshift({ ...turn, audioWavBase64: undefined });
      if (state.voiceHistory.length > 12) {
        state.voiceHistory = state.voiceHistory.slice(0, 12);
      }
      persistUserStore(db, user.id, state);

      res.json(turn);
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // --- 3. RECEIPT & FINANCIAL DOCUMENT INTELLIGENCE ---
  app.post('/api/receipts/extract', authenticateSession, async (req: AuthenticatedRequest, res) => {
    try {
      const ai = getAiClient();
      const { db, user, state } = loadUserStore(req);
      const { imageBase64, imageMimeType, fileName } = req.body as {
        imageBase64?: string;
        imageMimeType?: string;
        fileName?: string;
      };

      const imgCheck = validateMediaInput('image', imageBase64, imageMimeType);
      if (!imgCheck.valid) {
        res.status(400).json({ error: imgCheck.error });
        return;
      }

      const response = await withRetry(() =>
        ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: {
            parts: [
              {
                inlineData: {
                  mimeType: imgCheck.normalizedMime,
                  data: imageBase64!,
                },
              },
              {
                text: `Interpret this financial image (shopping receipt, invoice, expense screenshot, or financial document). Classify documentType, extract merchant/issuer, ISO date, 3-letter ISO currency code (recognize symbols such as ₦/NGN, $/USD, £/GBP, €/EUR, C$/CAD, A$/AUD, GH₵/GHS, KSh/KES, R/ZAR, ₹/INR accurately; only use fallback ${state.profile.currency} if no currency indicator appears anywhere on the document), subtotal, tax, total, category, payment method (redact full card numbers to last 4 digits only), all visible line items, and a concise 1-2 sentence spending intelligence note. Do not invent illegible items.`,
              },
            ],
          },
          config: {
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                documentType: { type: Type.STRING },
                merchant: { type: Type.STRING },
                date: { type: Type.STRING },
                currency: { type: Type.STRING },
                subtotal: { type: Type.NUMBER },
                tax: { type: Type.NUMBER },
                total: { type: Type.NUMBER },
                category: { type: Type.STRING },
                paymentMethod: { type: Type.STRING },
                lineItems: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      name: { type: Type.STRING },
                      quantity: { type: Type.NUMBER },
                      price: { type: Type.NUMBER },
                    },
                    required: ['name', 'quantity', 'price'],
                  },
                },
                aiSummary: { type: Type.STRING },
              },
              required: [
                'documentType',
                'merchant',
                'date',
                'currency',
                'subtotal',
                'tax',
                'total',
                'category',
                'paymentMethod',
                'lineItems',
                'aiSummary',
              ],
            },
          },
        })
      );

      const validated = validateReceiptPayload(response.text, state.profile.currency);

      const receipt: ReceiptRecord = {
        id: `rcpt-${Date.now()}`,
        fileName: fileName || 'document-upload.jpg',
        imageDataUrl: `data:${imgCheck.normalizedMime};base64,${imageBase64}`,
        ...validated,
        savedToLedger: false,
        createdAt: new Date().toISOString(),
      };

      state.receipts.unshift(receipt);
      if (state.receipts.length > 15) {
        state.receipts = state.receipts.slice(0, 15);
      }
      persistUserStore(db, user.id, state);

      res.json(receipt);
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // --- 4. FINANCIAL BEHAVIOUR DETECTIVE (EVIDENCE-BACKED & UNCERTAINTY-AWARE) ---
  app.post('/api/behaviour/analyze', authenticateSession, async (req: AuthenticatedRequest, res) => {
    try {
      const ai = getAiClient();
      const { db, user, state } = loadUserStore(req);

      if (!state.profile.aiContextConsent) {
        res.status(403).json({
          error: 'Financial context sharing is currently turned off in User Settings. Enable AI context consent to run Behaviour Analysis.',
        });
        return;
      }

      if (state.transactions.length === 0) {
        res.status(400).json({ error: 'Add at least one transaction or restore sample data to run Behaviour Analysis.' });
        return;
      }

      const fx = await getLiveFxRates();
      const baseCurrency = state.profile.currency || 'NGN';
      const baseMeta = getCurrencyMeta(baseCurrency);
      const facts = computeBehaviourFacts(
        state.transactions,
        baseCurrency,
        fx.available ? fx.usdRates : null
      );

      const response = await withRetry(() =>
        ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: `DETERMINISTIC LEDGER SUMMARY:\n${JSON.stringify(facts, null, 2)}\n\nUSER FINANCIAL CONTEXT:\n${buildContextPrompt(state, fx)}`,
          config: {
            systemInstruction:
              `You are BioSpend AI’s Financial Behaviour Detective. User base currency is ${baseMeta.code} (${baseMeta.symbol}, ${baseMeta.name}). Analyse the supplied transactions to identify: (1) spending trends, (2) repeated purchases, (3) unusual spending patterns, (4) changes in spending behaviour across dates/periods, (5) major expense categories, and (6) practical opportunities to save. CRITICAL RULES: Explain findings in simple, clear language using ${baseMeta.symbol} (${baseMeta.code}) for numeric totals while noting any original foreign currency (e.g. USD) when transactions are in another currency. NEVER invent transactions, never invent FX rates, and never treat hypotheses as confirmed facts. For every pattern and anomaly, include explicit evidenceTransactions / evidence strings citing exact dates, merchants, and amounts with currency from the supplied data, plus an honest uncertaintyNote explaining what cannot be known from this history alone. Return valid JSON matching the schema.`,
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                executiveSummary: { type: Type.STRING },
                dataCoverageNote: { type: Type.STRING },
                patterns: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      title: { type: Type.STRING },
                      category: { type: Type.STRING },
                      monthlyImpact: { type: Type.NUMBER },
                      trend: { type: Type.STRING },
                      confidence: { type: Type.STRING, description: 'High, Moderate, or Low' },
                      explanation: { type: Type.STRING },
                      uncertaintyNote: { type: Type.STRING },
                      evidenceTransactions: {
                        type: Type.ARRAY,
                        items: { type: Type.STRING },
                      },
                    },
                    required: [
                      'title',
                      'category',
                      'monthlyImpact',
                      'trend',
                      'confidence',
                      'explanation',
                      'uncertaintyNote',
                      'evidenceTransactions',
                    ],
                  },
                },
                repeatedPurchases: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      merchant: { type: Type.STRING },
                      occurrences: { type: Type.NUMBER },
                      cadence: { type: Type.STRING },
                      totalSpent: { type: Type.NUMBER },
                      estimatedAnnualCost: { type: Type.NUMBER },
                      suggestion: { type: Type.STRING },
                      evidenceTransactions: {
                        type: Type.ARRAY,
                        items: { type: Type.STRING },
                      },
                    },
                    required: [
                      'merchant',
                      'occurrences',
                      'cadence',
                      'totalSpent',
                      'estimatedAnnualCost',
                      'suggestion',
                      'evidenceTransactions',
                    ],
                  },
                },
                anomalies: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      merchant: { type: Type.STRING },
                      date: { type: Type.STRING },
                      amount: { type: Type.NUMBER },
                      severity: { type: Type.STRING },
                      reason: { type: Type.STRING },
                      uncertaintyNote: { type: Type.STRING },
                      evidence: { type: Type.STRING },
                    },
                    required: ['merchant', 'date', 'amount', 'severity', 'reason', 'uncertaintyNote', 'evidence'],
                  },
                },
                behaviourChanges: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      title: { type: Type.STRING },
                      periodComparison: { type: Type.STRING },
                      direction: { type: Type.STRING, description: 'increased, decreased, or shifted' },
                      explanation: { type: Type.STRING },
                      evidence: { type: Type.STRING },
                    },
                    required: ['title', 'periodComparison', 'direction', 'explanation', 'evidence'],
                  },
                },
                actionPlan: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      title: { type: Type.STRING },
                      estimatedMonthlySavings: { type: Type.NUMBER },
                      difficulty: { type: Type.STRING },
                      steps: { type: Type.STRING },
                      evidenceBasis: { type: Type.STRING },
                    },
                    required: ['title', 'estimatedMonthlySavings', 'difficulty', 'steps', 'evidenceBasis'],
                  },
                },
              },
              required: [
                'executiveSummary',
                'dataCoverageNote',
                'patterns',
                'repeatedPurchases',
                'anomalies',
                'behaviourChanges',
                'actionPlan',
              ],
            },
          },
        })
      );

      const validated = validateBehaviourPayload(response.text, facts);
      const report: BehaviourReport = {
        ...validated,
        currency: baseCurrency,
        generatedAt: new Date().toISOString(),
        isDemoReport: state.transactions.some((t) => t.isDemo),
      };

      state.behaviourReport = report;
      persistUserStore(db, user.id, state);
      res.json(report);
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // --- 5. FUTURE ME SIMULATOR (DETERMINISTIC MATH + GEMINI PRIORITY REASONING) ---
  app.post('/api/simulator/project', authenticateSession, async (req: AuthenticatedRequest, res) => {
    try {
      const ai = getAiClient();
      const { db, user, state } = loadUserStore(req);
      const body = req.body as Partial<FutureSimulationInput>;

      if (!body.plannedPurchaseName || !body.plannedPurchaseName.trim()) {
        res.status(400).json({ error: 'Planned purchase name is required.' });
        return;
      }

      const numFields = [
        body.currentBalance,
        body.expectedNextIncome,
        body.essentialExpenses,
        body.plannedPurchaseCost,
        body.cheaperAlternativeCost,
        body.financialGoalReserve,
      ];
      if (numFields.some((v) => v !== undefined && (!Number.isFinite(Number(v)) || Number(v) < 0))) {
        res.status(400).json({ error: 'All simulator currency inputs must be valid non-negative numbers.' });
        return;
      }

      const simCurrency = normalizeCurrencyCode(body.currency, state.profile.currency);
      const simCurrencyMeta = getCurrencyMeta(simCurrency);
      const simInput: FutureSimulationInput = {
        currency: simCurrency,
        currentBalance: roundMoney(Number(body.currentBalance) || 0),
        expectedNextIncome: roundMoney(Number(body.expectedNextIncome) || 0),
        expectedIncomeDate:
          typeof body.expectedIncomeDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.expectedIncomeDate.trim())
            ? body.expectedIncomeDate.trim()
            : '2026-12-15',
        essentialExpenses: roundMoney(Number(body.essentialExpenses) || 0),
        plannedPurchaseName: body.plannedPurchaseName.trim().slice(0, 120),
        plannedPurchaseCost: roundMoney(Number(body.plannedPurchaseCost) || 0),
        cheaperAlternativeName:
          (body.cheaperAlternativeName || '').trim().slice(0, 120) ||
          `Lower-cost alternative to ${body.plannedPurchaseName.trim()}`,
        cheaperAlternativeCost: roundMoney(Number(body.cheaperAlternativeCost) || 0),
        financialGoalName: (body.financialGoalName || 'Emergency & Savings Reserve').trim().slice(0, 120),
        financialGoalReserve: roundMoney(Number(body.financialGoalReserve) || 0),
        notes: (body.notes || '').trim().slice(0, 300),
      };

      // Step A: Deterministic financial calculation in application code
      const { outcomes, assumptions, deterministicRecommended } = calculateThreeWayOutcomes(
        simInput,
        simCurrency
      );

      // Step B: Gemini reasons about user priorities, approved memories, and explains trade-offs
      const approvedMemories = state.profile.aiContextConsent
        ? state.memories
            .filter((m) => m.approved)
            .map((m) => `${m.category}: ${m.title} (${m.detail}${m.currency ? ` [${m.currency}]` : ''})`)
        : [];

      const response = await withRetry(() =>
        ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: `SCENARIO CURRENCY: ${simCurrencyMeta.code} (${simCurrencyMeta.symbol}, ${simCurrencyMeta.name})\n\nUSER SCENARIO INPUT:\n${JSON.stringify(simInput, null, 2)}\n\nDETERMINISTICALLY CALCULATED OUTCOMES IN ${simCurrencyMeta.code} (Do not alter these numbers):\n${JSON.stringify(outcomes, null, 2)}\n\nEXPLICIT ASSUMPTIONS:\n${JSON.stringify(assumptions, null, 2)}\n\nUSER APPROVED PERSONAL FINANCIAL MEMORIES:\n${JSON.stringify(approvedMemories, null, 2)}`,
          config: {
            systemInstruction:
              `You are BioSpend AI’s Future Me Simulator. The numeric outcomes have ALREADY been calculated deterministically by application code in ${simCurrencyMeta.code} (${simCurrencyMeta.symbol}). Your job is to reason about the user’s stated financial goals and approved Personal Financial Memory, interpret what the calculated outcomes mean in plain language using ${simCurrencyMeta.symbol} (${simCurrencyMeta.code}), and explain the pros/cons trade-offs of (1) Spending now, (2) Delaying the purchase, and (3) Choosing a cheaper alternative. NEVER invent numbers, never mix currencies without noting them, never override the deterministic figures, and NEVER guarantee future outcomes. Return valid JSON matching the schema.`,
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                recommendedStrategy: {
                  type: Type.STRING,
                  description: 'spend_now, delay_purchase, or cheaper_alternative',
                },
                geminiInterpretation: { type: Type.STRING },
                tradeOffs: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      strategyLabel: { type: Type.STRING },
                      pros: { type: Type.STRING },
                      cons: { type: Type.STRING },
                    },
                    required: ['strategyLabel', 'pros', 'cons'],
                  },
                },
                uncertaintyNotice: { type: Type.STRING },
              },
              required: ['recommendedStrategy', 'geminiInterpretation', 'tradeOffs', 'uncertaintyNotice'],
            },
          },
        })
      );

      const reasoning = validateSimulatorReasoning(response.text, deterministicRecommended);

      const simulation: FutureSimulation = {
        id: `sim-${Date.now()}`,
        createdAt: new Date().toISOString(),
        currency: simCurrency,
        input: simInput,
        assumptions,
        outcomes,
        ...reasoning,
      };

      state.simulations.unshift(simulation);
      if (state.simulations.length > 10) {
        state.simulations = state.simulations.slice(0, 10);
      }
      persistUserStore(db, user.id, state);
      res.json(simulation);
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  app.all('/api/*', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    const status = (err as { status?: number })?.status || 400;
    const message = err instanceof Error ? err.message : 'Invalid request payload.';
    res.status(status).json({ error: message });
  });

  // --- VITE / STATIC SERVING ---
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: {
        middlewareMode: { server: httpServer },
        allowedHosts: true,
        ws: { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(distPath, 'index.html'));
    });
  }

  const PORT = 3000;
  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`BioSpend AI server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
