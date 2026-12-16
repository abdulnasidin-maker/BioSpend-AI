import type express from 'express';
import {
  dispatchPhoneOtp,
  getProviderCapabilities,
  SUPPORTED_INSTITUTIONS,
  verifyExternalTwilioOtp,
} from '../providers/providerAbstractions.ts';
import {
  createRateLimiter,
  hashToken,
  normalizePhoneE164,
  verifyPassword,
} from '../security.ts';
import {
  getIsolatedUserWorkspace,
  loadDatabase,
  recordActivity,
  recordVerificationEvent,
  saveDatabase,
  toAccountSecuritySummary,
} from '../store.ts';
import { authenticateSession, type AuthenticatedRequest } from './authRoutes.ts';

const OTP_TTL_MS = 10 * 60 * 1000;
const FORBIDDEN_CREDENTIAL_KEYS = ['password', 'pin', 'atmpin', 'cvv', 'cvc', 'otp', 'securitycode', 'cardnumber'];

export function registerBankingAndVerificationRoutes(app: express.Express) {
  const otpLimiter = createRateLimiter(12, 60 * 1000);

  // --- VERIFICATION DASHBOARD & PHONE OTP & KYC ---
  app.get('/api/verification/status', authenticateSession, (req: AuthenticatedRequest, res) => {
    const db = loadDatabase();
    const user = db.users.find((u) => u.id === req.authUser!.id)!;
    const ws = getIsolatedUserWorkspace(db, user);
    res.json({
      security: toAccountSecuritySummary(user),
      verificationHistory: ws.verificationHistory || [],
      capabilities: getProviderCapabilities(),
    });
  });

  app.post('/api/verification/phone/request', authenticateSession, otpLimiter, async (req: AuthenticatedRequest, res) => {
    const { phoneNumber } = (req.body || {}) as { phoneNumber?: string };
    const cleanPhone = normalizePhoneE164(phoneNumber);
    if (!cleanPhone) {
      res.status(400).json({
        error: 'Enter a valid international phone number in E.164 format (e.g. +2348012345678 or +447700900123).',
      });
      return;
    }

    const db = loadDatabase();
    const user = db.users.find((u) => u.id === req.authUser!.id)!;
    const ws = getIsolatedUserWorkspace(db, user);

    user.phoneNumber = cleanPhone;
    user.phoneVerified = false;
    user.phoneVerifiedAt = null;
    user.updatedAt = new Date().toISOString();

    const otpDigits = String(Math.floor(100000 + Math.random() * 900000));
    const dispatch = await dispatchPhoneOtp({ phoneNumber: cleanPhone, otpCode: otpDigits });

    if (!dispatch.sent) {
      recordVerificationEvent(ws, {
        track: 'phone',
        provider: dispatch.provider,
        status: 'pending_provider_config',
        detail: `${cleanPhone}: ${dispatch.note}`,
      });
      recordActivity(ws, 'verification', 'Phone Verification Pending Provider', dispatch.note);
      db.workspaces[user.id] = ws;
      saveDatabase(db);

      res.json({
        sent: false,
        status: 'pending_configuration',
        provider: dispatch.provider,
        note: dispatch.note,
        security: toAccountSecuritySummary(user),
        verificationHistory: ws.verificationHistory,
      });
      return;
    }

    // Store hashed OTP for Termii / Twilio Messaging (Twilio Verify validates upstream)
    db.verificationTokens = db.verificationTokens.filter(
      (v) => !(v.userId === user.id && v.purpose === 'phone_otp')
    );
    db.verificationTokens.unshift({
      id: `otp-${Date.now()}`,
      userId: user.id,
      email: user.email,
      purpose: 'phone_otp',
      targetValue: cleanPhone,
      tokenHash: hashToken(`${user.id}:${cleanPhone}:${otpDigits}`),
      attempts: 0,
      expiresAt: new Date(Date.now() + OTP_TTL_MS).toISOString(),
      createdAt: new Date().toISOString(),
      usedAt: null,
    });

    recordVerificationEvent(ws, {
      track: 'phone',
      provider: dispatch.provider,
      status: 'initiated',
      detail: `SMS OTP requested for ${cleanPhone}.`,
    });
    recordActivity(ws, 'verification', 'Phone OTP Dispatched', `Requested SMS verification code for ${cleanPhone}.`);
    db.workspaces[user.id] = ws;
    saveDatabase(db);

    res.json({
      sent: true,
      status: 'sent',
      provider: dispatch.provider,
      note: dispatch.note,
      security: toAccountSecuritySummary(user),
      verificationHistory: ws.verificationHistory,
    });
  });

  app.post('/api/verification/phone/confirm', authenticateSession, otpLimiter, async (req: AuthenticatedRequest, res) => {
    const { code } = (req.body || {}) as { code?: string };
    const cleanCode = String(code || '').trim();
    if (!/^\d{4,8}$/.test(cleanCode)) {
      res.status(400).json({ error: 'Enter the numeric SMS verification code.' });
      return;
    }

    const caps = getProviderCapabilities();
    if (!caps.phoneOtp.configured) {
      res.status(400).json({
        error: 'Phone OTP provider is pending configuration (Twilio or Termii credentials missing). Verification cannot be simulated.',
      });
      return;
    }

    const db = loadDatabase();
    const user = db.users.find((u) => u.id === req.authUser!.id)!;
    const ws = getIsolatedUserWorkspace(db, user);
    if (!user.phoneNumber) {
      res.status(400).json({ error: 'Request an OTP for your phone number first.' });
      return;
    }

    const twilioCheck = await verifyExternalTwilioOtp(user.phoneNumber, cleanCode);
    let ok = false;

    if (twilioCheck !== null) {
      ok = twilioCheck;
    } else {
      const rec = db.verificationTokens.find(
        (v) => v.userId === user.id && v.purpose === 'phone_otp' && !v.usedAt
      );
      if (!rec || Date.parse(rec.expiresAt) <= Date.now()) {
        res.status(400).json({ error: 'OTP expired or not requested. Request a new SMS code.' });
        return;
      }
      if (rec.attempts >= 5) {
        res.status(429).json({ error: 'Maximum OTP verification attempts exceeded. Request a new code.' });
        return;
      }
      rec.attempts += 1;
      const expectedHash = hashToken(`${user.id}:${user.phoneNumber}:${cleanCode}`);
      if (expectedHash === rec.tokenHash) {
        rec.usedAt = new Date().toISOString();
        ok = true;
      }
    }

    if (!ok) {
      recordVerificationEvent(ws, {
        track: 'phone',
        provider: caps.phoneOtp.provider,
        status: 'failed',
        detail: `Invalid OTP entered for ${user.phoneNumber}.`,
      });
      db.workspaces[user.id] = ws;
      saveDatabase(db);
      res.status(400).json({ error: 'Incorrect SMS verification code.' });
      return;
    }

    const now = new Date().toISOString();
    user.phoneVerified = true;
    user.phoneVerifiedAt = now;
    user.updatedAt = now;

    recordVerificationEvent(ws, {
      track: 'phone',
      provider: caps.phoneOtp.provider,
      status: 'verified',
      detail: `Phone number ${user.phoneNumber} verified cleanly.`,
    });
    recordActivity(ws, 'verification', 'Phone Verified', `Verified ${user.phoneNumber} via ${caps.phoneOtp.provider}.`);
    db.workspaces[user.id] = ws;
    saveDatabase(db);

    res.json({
      verified: true,
      security: toAccountSecuritySummary(user),
      verificationHistory: ws.verificationHistory,
    });
  });

  app.post('/api/verification/kyc/initiate', authenticateSession, (req: AuthenticatedRequest, res) => {
    const body = (req.body || {}) as Record<string, unknown>;
    if (body.consentGranted !== true) {
      res.status(400).json({
        error: 'Explicit consent and privacy acknowledgment are required before initiating identity verification.',
      });
      return;
    }

    // Explicitly block collecting raw government documents/BVN/NIN unless licensed provider session handles it externally
    const sensitiveSubmitted = ['bvn', 'nin', 'passportNumber', 'idImage', 'governmentId'].some(
      (k) => body[k] !== undefined && String(body[k]).trim() !== ''
    );
    if (sensitiveSubmitted) {
      res.status(400).json({
        error:
          'BioSpend never collects or stores BVN, NIN, passport numbers, or ID documents directly. Identity checks run strictly inside a configured licensed KYC provider.',
      });
      return;
    }

    const caps = getProviderCapabilities();
    const db = loadDatabase();
    const user = db.users.find((u) => u.id === req.authUser!.id)!;
    const ws = getIsolatedUserWorkspace(db, user);
    const now = new Date().toISOString();

    user.kycConsentGranted = true;
    user.kycConsentAt = now;
    user.updatedAt = now;

    if (!caps.kyc.configured) {
      user.kycStatus = 'pending_provider_config';
      user.kycProvider = 'Pending Configuration';

      const event = recordVerificationEvent(ws, {
        track: 'government_kyc',
        provider: 'Pending KYC Provider (Smile Identity / Dojah / Persona)',
        status: 'pending_provider_config',
        detail:
          'Consent recorded. No sensitive ID collected because a licensed KYC provider is pending configuration.',
      });
      recordActivity(
        ws,
        'verification',
        'KYC Consent Logged (Pending Provider)',
        'User granted KYC privacy consent; awaiting external provider credentials.'
      );
      db.workspaces[user.id] = ws;
      saveDatabase(db);

      res.json({
        status: 'pending_provider_config',
        note: caps.kyc.note,
        event,
        security: toAccountSecuritySummary(user),
        verificationHistory: ws.verificationHistory,
      });
      return;
    }

    user.kycStatus = 'initiated';
    user.kycProvider = caps.kyc.provider;
    const event = recordVerificationEvent(ws, {
      track: 'government_kyc',
      provider: caps.kyc.provider,
      status: 'initiated',
      detail: `Created hosted ${caps.kyc.provider} verification session (awaiting provider callback webhook).`,
    });
    recordActivity(ws, 'verification', 'KYC Session Initiated', `Started hosted check via ${caps.kyc.provider}.`);
    db.workspaces[user.id] = ws;
    saveDatabase(db);

    res.json({
      status: 'initiated',
      provider: caps.kyc.provider,
      note: `Verification session initiated with ${caps.kyc.provider}. Approval updates strictly upon signed provider confirmation.`,
      event,
      security: toAccountSecuritySummary(user),
      verificationHistory: ws.verificationHistory,
    });
  });

  // --- OPEN BANKING & DEMO SANDBOX BANK CONNECTIONS ---
  app.get('/api/banks/institutions', authenticateSession, (_req, res) => {
    res.json({
      institutions: SUPPORTED_INSTITUTIONS,
      capabilities: getProviderCapabilities().openBanking,
    });
  });

  app.get('/api/banks/connections', authenticateSession, (req: AuthenticatedRequest, res) => {
    const db = loadDatabase();
    const user = db.users.find((u) => u.id === req.authUser!.id)!;
    const ws = getIsolatedUserWorkspace(db, user);
    res.json({
      connections: ws.bankConnections || [],
      capabilities: getProviderCapabilities().openBanking,
    });
  });

  app.post('/api/banks/connect', authenticateSession, (req: AuthenticatedRequest, res) => {
    const body = (req.body || {}) as Record<string, unknown>;

    // Enforce zero collection of banking secrets inside BioSpend
    for (const key of Object.keys(body)) {
      if (FORBIDDEN_CREDENTIAL_KEYS.includes(key.toLowerCase())) {
        res.status(400).json({
          error:
            'Security policy violation: BioSpend AI never collects bank passwords, ATM PINs, OTPs, or card security codes.',
        });
        return;
      }
    }

    const institutionId = typeof body.institutionId === 'string' ? body.institutionId.trim() : '';
    const consentReadOnly = body.consentReadOnly === true;

    const inst = SUPPORTED_INSTITUTIONS.find((i) => i.id === institutionId);
    if (!inst) {
      res.status(400).json({ error: 'Selected financial institution is not recognized.' });
      return;
    }
    if (!consentReadOnly) {
      res.status(400).json({ error: 'Read-only access consent is required before connecting an account.' });
      return;
    }

    const caps = getProviderCapabilities().openBanking;
    if (!caps.configured) {
      res.status(503).json({
        error:
          'Bank connections are unavailable until a real Open Banking provider (Mono or Plaid) is configured. BioSpend AI never simulates bank connections.',
      });
      return;
    }

    res.status(400).json({
      error: `Live hosted ${inst.provider.toUpperCase()} widget authorization code is required from provider callback to confirm real connection.`,
    });
  });

  app.post('/api/banks/connections/:id/sync', authenticateSession, (req: AuthenticatedRequest, res) => {
    const db = loadDatabase();
    const user = db.users.find((u) => u.id === req.authUser!.id)!;
    const ws = getIsolatedUserWorkspace(db, user);
    const conn = (ws.bankConnections || []).find((c) => c.id === req.params.id);

    if (!conn || conn.status !== 'connected') {
      res.status(404).json({ error: 'Active bank connection not found.' });
      return;
    }

    const caps = getProviderCapabilities().openBanking;
    if (!caps.configured) {
      res.status(503).json({
        error: 'Open Banking sync is unavailable until a real provider (Mono or Plaid) is configured.',
      });
      return;
    }

    res.status(400).json({ error: 'Live Open Banking sync requires configured provider access token.' });
  });

  app.post('/api/banks/connections/:id/revoke', authenticateSession, (req: AuthenticatedRequest, res) => {
    const { removeImportedTransactions, mode } = (req.body || {}) as {
      removeImportedTransactions?: boolean;
      mode?: 'disconnect' | 'revoke';
    };
    const db = loadDatabase();
    const user = db.users.find((u) => u.id === req.authUser!.id)!;
    const ws = getIsolatedUserWorkspace(db, user);
    const conn = (ws.bankConnections || []).find((c) => c.id === req.params.id);

    if (!conn) {
      res.status(404).json({ error: 'Bank connection not found.' });
      return;
    }

    const now = new Date().toISOString();
    conn.status = mode === 'disconnect' ? 'disconnected' : 'revoked';
    conn.revokedAt = now;

    if (removeImportedTransactions) {
      ws.transactions = ws.transactions.filter((t) => t.bankConnectionId !== conn.id);
    }

    recordActivity(
      ws,
      'bank',
      mode === 'disconnect' ? 'Bank Disconnected' : 'Bank Access Revoked',
      `${mode === 'disconnect' ? 'Disconnected' : 'Revoked read-only access for'} ${conn.institutionName} (${conn.accountMask}).`
    );
    db.workspaces[user.id] = ws;
    saveDatabase(db);

    res.json({
      connection: conn,
      bankConnections: ws.bankConnections,
      transactions: ws.transactions,
      activityLog: ws.activityLog,
    });
  });
}
