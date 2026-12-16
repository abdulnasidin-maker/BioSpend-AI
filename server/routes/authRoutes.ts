import express from 'express';
import QRCode from 'qrcode';
import {
  getProviderCapabilities,
  sendTransactionalEmail,
  verifyGoogleCredential,
} from '../providers/providerAbstractions.ts';
import {
  buildTotpUri,
  createRateLimiter,
  extractClientMeta,
  generateBackupCodes,
  generateSecureToken,
  generateTotpSecret,
  hashPassword,
  hashToken,
  validateEmailAddress,
  validatePasswordStrength,
  verifyPassword,
  verifyTotpCode,
} from '../security.ts';
import {
  getIsolatedUserWorkspace,
  loadDatabase,
  recordActivity,
  recordVerificationEvent,
  saveDatabase,
  stripSensitiveWorkspaceFieldsForExport,
  toAccountSecuritySummary,
  type MultiUserDatabase,
  type SessionRecord,
  type UserAccount,
} from '../store.ts';
import { createInitialSeedState } from '../seedData.ts';

export interface AuthenticatedRequest extends express.Request {
  authUser?: UserAccount;
  authSession?: SessionRecord;
}

const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const CHALLENGE_TTL_MS = 5 * 60 * 1000;
const EMAIL_VERIFY_TTL_MS = 24 * 60 * 60 * 1000;
const PASSWORD_RESET_TTL_MS = 30 * 60 * 1000;

export function authenticateSession(
  req: AuthenticatedRequest,
  res: express.Response,
  next: express.NextFunction
) {
  const authHeader = String(req.headers.authorization || '');
  if (!authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required. Please sign in to BioSpend AI.' });
    return;
  }
  const token = authHeader.slice(7).trim();
  if (!token || token.length < 32) {
    res.status(401).json({ error: 'Invalid session token.' });
    return;
  }
  const tokenHash = hashToken(token);
  const db = loadDatabase();
  const session = db.sessions.find((s) => s.tokenHash === tokenHash);
  if (!session || Date.parse(session.expiresAt) <= Date.now()) {
    res.status(401).json({ error: 'Your session has expired. Please sign in again.' });
    return;
  }
  const user = db.users.find((u) => u.id === session.userId);
  if (!user) {
    res.status(401).json({ error: 'Account not found. Please sign in again.' });
    return;
  }

  session.lastActiveAt = new Date().toISOString();
  saveDatabase(db);

  req.authUser = user;
  req.authSession = session;
  next();
}

function createSessionForUser(
  db: MultiUserDatabase,
  userId: string,
  req: express.Request
): { token: string; session: SessionRecord } {
  const rawToken = generateSecureToken(32);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + SESSION_TTL_MS);
  const session: SessionRecord = {
    id: `sess-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    userId,
    tokenHash: hashToken(rawToken),
    createdAt: now.toISOString(),
    lastActiveAt: now.toISOString(),
    expiresAt: expiresAt.toISOString(),
    userAgent: extractClientMeta(req),
  };
  db.sessions.unshift(session);
  // Keep up to 10 most recent sessions per user
  const userSessions = db.sessions.filter((s) => s.userId === userId).slice(0, 10);
  const otherSessions = db.sessions.filter((s) => s.userId !== userId);
  db.sessions = [...userSessions, ...otherSessions];
  return { token: rawToken, session };
}

function getAppOrigin(req: express.Request): string {
  if (process.env.APP_URL?.trim()) {
    return process.env.APP_URL.trim().replace(/\/$/, '');
  }
  const proto = req.headers['x-forwarded-proto'] || req.protocol || 'http';
  const host = req.headers['x-forwarded-host'] || req.headers.host || 'localhost:3000';
  return `${proto}://${host}`;
}

export function registerAuthRoutes(app: express.Express) {
  const authLimiter = createRateLimiter(25, 60 * 1000);
  const sensitiveLimiter = createRateLimiter(10, 60 * 1000);

  app.get('/api/auth/capabilities', (_req, res) => {
    res.json(getProviderCapabilities());
  });

  app.post('/api/auth/register', authLimiter, async (req, res) => {
    try {
      const body = (req.body || {}) as {
        fullName?: string;
        email?: string;
        password?: string;
      };
      const fullName = typeof body.fullName === 'string' ? body.fullName.trim().slice(0, 80) : '';
      const email = validateEmailAddress(body.email);
      const pwError = validatePasswordStrength(body.password || '');

      if (!fullName) {
        res.status(400).json({ error: 'Full name is required.' });
        return;
      }
      if (!email) {
        res.status(400).json({ error: 'Please provide a valid email address.' });
        return;
      }
      if (pwError) {
        res.status(400).json({ error: pwError });
        return;
      }

      const db = loadDatabase();
      if (db.users.some((u) => u.email === email)) {
        res.status(409).json({ error: 'An account with this email already exists. Please sign in.' });
        return;
      }

      const now = new Date().toISOString();
      const userId = `usr-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const passwordHash = await hashPassword(body.password!);

      const user: UserAccount = {
        id: userId,
        email,
        fullName,
        passwordHash,
        googleId: null,
        authProvider: 'password',
        emailVerified: false,
        emailVerifiedAt: null,
        phoneNumber: null,
        phoneVerified: false,
        phoneVerifiedAt: null,
        twoFactorEnabled: false,
        twoFactorSecret: null,
        twoFactorPendingSecret: null,
        twoFactorBackupHashes: [],
        kycStatus: 'not_started',
        kycProvider: null,
        kycConsentGranted: false,
        kycConsentAt: null,
        createdAt: now,
        updatedAt: now,
      };

      const workspace = createInitialSeedState({
        name: fullName,
        email,
        currency: 'NGN',
        onboardingCompleted: false,
      });

      const verifyToken = generateSecureToken(24);
      db.verificationTokens.unshift({
        id: `vt-${Date.now()}`,
        userId,
        email,
        purpose: 'email_verification',
        tokenHash: hashToken(verifyToken),
        attempts: 0,
        expiresAt: new Date(Date.now() + EMAIL_VERIFY_TTL_MS).toISOString(),
        createdAt: now,
        usedAt: null,
      });

      const appUrl = getAppOrigin(req);
      const verifyLink = `${appUrl}/?verifyToken=${encodeURIComponent(verifyToken)}`;
      const emailSend = await sendTransactionalEmail({
        to: email,
        subject: 'Verify your BioSpend AI email address',
        html: `<p>Welcome to BioSpend AI, ${fullName}.</p><p>Click below to verify your email address (valid for 24 hours):</p><p><a href="${verifyLink}">Verify Email Address</a></p>`,
      });

      recordVerificationEvent(workspace, {
        track: 'email',
        provider: emailSend.sent ? 'Resend' : 'Pending Configuration',
        status: emailSend.sent ? 'initiated' : 'pending_provider_config',
        detail: emailSend.note,
      });
      recordActivity(workspace, 'auth', 'Account Created', `Registered account for ${email}.`);

      db.users.push(user);
      db.workspaces[userId] = workspace;

      const { token } = createSessionForUser(db, userId, req);
      saveDatabase(db);

      res.status(201).json({
        token,
        security: toAccountSecuritySummary(user),
        workspace: getIsolatedUserWorkspace(db, user),
        emailVerificationDelivery: {
          status: emailSend.status,
          note: emailSend.note,
        },
      });
    } catch (err) {
      console.error('Registration error:', err);
      res.status(500).json({ error: 'Unable to complete registration right now.' });
    }
  });

  app.post('/api/auth/login', authLimiter, async (req, res) => {
    try {
      const body = (req.body || {}) as { email?: string; password?: string };
      const email = validateEmailAddress(body.email);
      const password = typeof body.password === 'string' ? body.password : '';
      if (!email || !password) {
        res.status(400).json({ error: 'Email and password are required.' });
        return;
      }

      const db = loadDatabase();
      const user = db.users.find((u) => u.email === email);
      if (!user || !user.passwordHash) {
        res.status(401).json({ error: 'Invalid email or password.' });
        return;
      }

      const ok = await verifyPassword(password, user.passwordHash);
      if (!ok) {
        res.status(401).json({ error: 'Invalid email or password.' });
        return;
      }

      if (user.twoFactorEnabled && user.twoFactorSecret) {
        const challengeToken = generateSecureToken(24);
        db.twoFactorChallenges.unshift({
          id: `2fa-${Date.now()}`,
          userId: user.id,
          tokenHash: hashToken(challengeToken),
          expiresAt: new Date(Date.now() + CHALLENGE_TTL_MS).toISOString(),
        });
        saveDatabase(db);
        res.json({
          requires2fa: true,
          challengeToken,
          email: user.email,
        });
        return;
      }

      const workspace = getIsolatedUserWorkspace(db, user);
      recordActivity(workspace, 'auth', 'Sign In', `Signed in via password from ${extractClientMeta(req)}.`);
      db.workspaces[user.id] = workspace;
      const { token } = createSessionForUser(db, user.id, req);
      saveDatabase(db);

      res.json({
        requires2fa: false,
        token,
        security: toAccountSecuritySummary(user),
        workspace: getIsolatedUserWorkspace(db, user),
      });
    } catch (err) {
      console.error('Login error:', err);
      res.status(500).json({ error: 'Unable to sign in right now.' });
    }
  });

  app.post('/api/auth/2fa/verify', sensitiveLimiter, async (req, res) => {
    try {
      const body = (req.body || {}) as { challengeToken?: string; code?: string };
      const challengeToken = typeof body.challengeToken === 'string' ? body.challengeToken.trim() : '';
      const code = typeof body.code === 'string' ? body.code.trim() : '';
      if (!challengeToken || !code) {
        res.status(400).json({ error: 'Verification challenge token and code are required.' });
        return;
      }

      const db = loadDatabase();
      const chHash = hashToken(challengeToken);
      const idx = db.twoFactorChallenges.findIndex((c) => c.tokenHash === chHash);
      if (idx === -1 || Date.parse(db.twoFactorChallenges[idx].expiresAt) <= Date.now()) {
        res.status(401).json({ error: 'Two-factor challenge expired. Please sign in again.' });
        return;
      }

      const user = db.users.find((u) => u.id === db.twoFactorChallenges[idx].userId);
      if (!user || !user.twoFactorSecret) {
        res.status(401).json({ error: 'Account two-factor setup not found.' });
        return;
      }

      let verified = verifyTotpCode(user.twoFactorSecret, code);
      let usedBackup = false;

      if (!verified && user.twoFactorBackupHashes.length > 0) {
        for (let i = 0; i < user.twoFactorBackupHashes.length; i++) {
          if (await verifyPassword(code.toUpperCase(), user.twoFactorBackupHashes[i])) {
            verified = true;
            usedBackup = true;
            user.twoFactorBackupHashes.splice(i, 1);
            break;
          }
        }
      }

      if (!verified) {
        res.status(401).json({ error: 'Invalid 6-digit authenticator code or backup recovery code.' });
        return;
      }

      db.twoFactorChallenges.splice(idx, 1);
      const workspace = getIsolatedUserWorkspace(db, user);
      recordActivity(
        workspace,
        'security',
        '2FA Sign In',
        usedBackup
          ? 'Signed in using a single-use 2FA backup recovery code.'
          : 'Signed in with authenticator 2FA code.'
      );
      db.workspaces[user.id] = workspace;
      const { token } = createSessionForUser(db, user.id, req);
      saveDatabase(db);

      res.json({
        token,
        security: toAccountSecuritySummary(user),
        workspace: getIsolatedUserWorkspace(db, user),
      });
    } catch (err) {
      console.error('2FA verify error:', err);
      res.status(500).json({ error: 'Unable to verify two-factor authentication.' });
    }
  });

  app.post('/api/auth/google', authLimiter, async (req, res) => {
    try {
      const { idToken } = (req.body || {}) as { idToken?: string };
      if (!idToken || typeof idToken !== 'string') {
        res.status(400).json({ error: 'Missing Google sign-in token.' });
        return;
      }
      const check = await verifyGoogleCredential(idToken);
      if (!check.valid || !check.email || !check.googleId) {
        res.status(401).json({ error: check.error || 'Google authentication failed.' });
        return;
      }

      const db = loadDatabase();
      const now = new Date().toISOString();
      let user = db.users.find((u) => u.googleId === check.googleId || u.email === check.email);

      if (!user) {
        const userId = `usr-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
        user = {
          id: userId,
          email: check.email,
          fullName: check.name || 'BioSpend Member',
          passwordHash: null,
          googleId: check.googleId,
          authProvider: 'google',
          emailVerified: true,
          emailVerifiedAt: now,
          phoneNumber: null,
          phoneVerified: false,
          phoneVerifiedAt: null,
          twoFactorEnabled: false,
          twoFactorSecret: null,
          twoFactorPendingSecret: null,
          twoFactorBackupHashes: [],
          kycStatus: 'not_started',
          kycProvider: null,
          kycConsentGranted: false,
          kycConsentAt: null,
          createdAt: now,
          updatedAt: now,
        };
        const ws = createInitialSeedState({
          name: user.fullName,
          email: user.email,
          currency: 'NGN',
          onboardingCompleted: false,
        });
        recordVerificationEvent(ws, {
          track: 'email',
          provider: 'Google Identity Services',
          status: 'verified',
          detail: 'Email verified via Google OAuth sign-in.',
        });
        recordActivity(ws, 'auth', 'Account Created (Google)', `Created isolated workspace for ${user.email}.`);
        db.users.push(user);
        db.workspaces[user.id] = ws;
      } else {
        user.googleId = check.googleId;
        user.authProvider = user.passwordHash ? 'both' : 'google';
        if (!user.emailVerified) {
          user.emailVerified = true;
          user.emailVerifiedAt = now;
        }
        user.updatedAt = now;
        const ws = getIsolatedUserWorkspace(db, user);
        recordActivity(ws, 'auth', 'Google Sign In', 'Authenticated via Google Identity Services.');
        db.workspaces[user.id] = ws;
      }

      if (user.twoFactorEnabled && user.twoFactorSecret) {
        const challengeToken = generateSecureToken(24);
        db.twoFactorChallenges.unshift({
          id: `2fa-${Date.now()}`,
          userId: user.id,
          tokenHash: hashToken(challengeToken),
          expiresAt: new Date(Date.now() + CHALLENGE_TTL_MS).toISOString(),
        });
        saveDatabase(db);
        res.json({ requires2fa: true, challengeToken, email: user.email });
        return;
      }

      const { token } = createSessionForUser(db, user.id, req);
      saveDatabase(db);

      res.json({
        requires2fa: false,
        token,
        security: toAccountSecuritySummary(user),
        workspace: getIsolatedUserWorkspace(db, user),
      });
    } catch (err) {
      console.error('Google sign-in error:', err);
      res.status(500).json({ error: 'Unable to complete Google sign-in.' });
    }
  });

  app.post('/api/auth/verify-email', sensitiveLimiter, (req, res) => {
    const { token } = (req.body || {}) as { token?: string };
    const cleanToken = typeof token === 'string' ? token.trim() : '';
    if (!cleanToken) {
      res.status(400).json({ error: 'Verification token is required.' });
      return;
    }

    const db = loadDatabase();
    const tokenHash = hashToken(cleanToken);
    const rec = db.verificationTokens.find(
      (v) => v.purpose === 'email_verification' && v.tokenHash === tokenHash && !v.usedAt
    );

    if (!rec || Date.parse(rec.expiresAt) <= Date.now()) {
      res.status(400).json({ error: 'This email verification link is invalid or has expired.' });
      return;
    }

    const user = db.users.find((u) => u.id === rec.userId);
    if (!user) {
      res.status(404).json({ error: 'Associated account was not found.' });
      return;
    }

    const now = new Date().toISOString();
    rec.usedAt = now;
    user.emailVerified = true;
    user.emailVerifiedAt = now;
    user.updatedAt = now;

    const ws = getIsolatedUserWorkspace(db, user);
    recordVerificationEvent(ws, {
      track: 'email',
      provider: 'BioSpend Email Token',
      status: 'verified',
      detail: `Email ${user.email} verified cleanly.`,
    });
    recordActivity(ws, 'verification', 'Email Verified', `Confirmed ownership of ${user.email}.`);
    db.workspaces[user.id] = ws;
    saveDatabase(db);

    res.json({
      verified: true,
      email: user.email,
      security: toAccountSecuritySummary(user),
    });
  });

  app.post('/api/auth/resend-verification', authenticateSession, sensitiveLimiter, async (req: AuthenticatedRequest, res) => {
    const db = loadDatabase();
    const user = db.users.find((u) => u.id === req.authUser!.id);
    if (!user) {
      res.status(404).json({ error: 'Account not found.' });
      return;
    }
    if (user.emailVerified) {
      res.json({ verified: true, deliveryStatus: 'already_verified', note: 'Email is already verified.' });
      return;
    }

    const now = new Date().toISOString();
    const rawToken = generateSecureToken(24);
    db.verificationTokens.unshift({
      id: `vt-${Date.now()}`,
      userId: user.id,
      email: user.email,
      purpose: 'email_verification',
      tokenHash: hashToken(rawToken),
      attempts: 0,
      expiresAt: new Date(Date.now() + EMAIL_VERIFY_TTL_MS).toISOString(),
      createdAt: now,
      usedAt: null,
    });

    const appUrl = getAppOrigin(req);
    const verifyLink = `${appUrl}/?verifyToken=${encodeURIComponent(rawToken)}`;
    const emailSend = await sendTransactionalEmail({
      to: user.email,
      subject: 'Verify your BioSpend AI email address',
      html: `<p>Hello ${user.fullName},</p><p>Click below to verify your email address (valid for 24 hours):</p><p><a href="${verifyLink}">Verify Email Address</a></p>`,
    });

    const ws = getIsolatedUserWorkspace(db, user);
    recordVerificationEvent(ws, {
      track: 'email',
      provider: emailSend.sent ? 'Resend' : 'Pending Configuration',
      status: emailSend.sent ? 'initiated' : 'pending_provider_config',
      detail: emailSend.note,
    });
    db.workspaces[user.id] = ws;
    saveDatabase(db);

    res.json({
      verified: false,
      deliveryStatus: emailSend.status,
      note: emailSend.note,
      security: toAccountSecuritySummary(user),
      verificationHistory: ws.verificationHistory,
    });
  });

  app.post('/api/auth/forgot-password', sensitiveLimiter, async (req, res) => {
    const email = validateEmailAddress((req.body || {})?.email);
    if (!email) {
      res.status(400).json({ error: 'Enter a valid email address.' });
      return;
    }

    const db = loadDatabase();
    const user = db.users.find((u) => u.email === email);
    const caps = getProviderCapabilities();

    if (!caps.emailDelivery.configured) {
      res.json({
        deliveryStatus: 'pending_configuration',
        message:
          'Password reset email delivery requires an external email provider (RESEND_API_KEY). Configure RESEND_API_KEY in Settings > Secrets, or change your password while signed in under Settings > Security.',
      });
      return;
    }

    if (user) {
      const now = new Date().toISOString();
      const resetToken = generateSecureToken(24);
      db.verificationTokens.unshift({
        id: `pr-${Date.now()}`,
        userId: user.id,
        email: user.email,
        purpose: 'password_reset',
        tokenHash: hashToken(resetToken),
        attempts: 0,
        expiresAt: new Date(Date.now() + PASSWORD_RESET_TTL_MS).toISOString(),
        createdAt: now,
        usedAt: null,
      });

      const appUrl = getAppOrigin(req);
      const resetLink = `${appUrl}/?resetToken=${encodeURIComponent(resetToken)}`;
      await sendTransactionalEmail({
        to: user.email,
        subject: 'Reset your BioSpend AI password',
        html: `<p>Hello ${user.fullName},</p><p>Use the link below to reset your BioSpend AI password (expires in 30 minutes):</p><p><a href="${resetLink}">Reset Password</a></p><p>If you did not request this, you can safely ignore this email.</p>`,
      });

      const ws = getIsolatedUserWorkspace(db, user);
      recordActivity(ws, 'security', 'Password Reset Requested', 'Dispatched password reset link via email.');
      db.workspaces[user.id] = ws;
      saveDatabase(db);
    }

    // Generic message preserves account privacy regardless of email existence
    res.json({
      deliveryStatus: 'sent',
      message: 'If an account matches that email, a password reset link has been sent.',
    });
  });

  app.post('/api/auth/reset-password', sensitiveLimiter, async (req, res) => {
    try {
      const { token, newPassword } = (req.body || {}) as { token?: string; newPassword?: string };
      const cleanToken = typeof token === 'string' ? token.trim() : '';
      const pwError = validatePasswordStrength(newPassword || '');
      if (!cleanToken) {
        res.status(400).json({ error: 'Password reset token is required.' });
        return;
      }
      if (pwError) {
        res.status(400).json({ error: pwError });
        return;
      }

      const db = loadDatabase();
      const tHash = hashToken(cleanToken);
      const rec = db.verificationTokens.find(
        (v) => v.purpose === 'password_reset' && v.tokenHash === tHash && !v.usedAt
      );
      if (!rec || Date.parse(rec.expiresAt) <= Date.now()) {
        res.status(400).json({ error: 'This password reset link is invalid or has expired.' });
        return;
      }

      const user = db.users.find((u) => u.id === rec.userId);
      if (!user) {
        res.status(404).json({ error: 'Account not found.' });
        return;
      }

      const now = new Date().toISOString();
      rec.usedAt = now;
      user.passwordHash = await hashPassword(newPassword!);
      user.authProvider = user.googleId ? 'both' : 'password';
      user.updatedAt = now;

      // Revoke all existing active sessions after password reset
      db.sessions = db.sessions.filter((s) => s.userId !== user.id);

      const ws = getIsolatedUserWorkspace(db, user);
      recordActivity(ws, 'security', 'Password Reset Completed', 'Password updated via reset token and all sessions cleared.');
      db.workspaces[user.id] = ws;
      saveDatabase(db);

      res.json({ reset: true, message: 'Password updated successfully. Please sign in with your new password.' });
    } catch (err) {
      console.error('Reset password error:', err);
      res.status(500).json({ error: 'Unable to reset password.' });
    }
  });

  app.post('/api/auth/logout', authenticateSession, (req: AuthenticatedRequest, res) => {
    const db = loadDatabase();
    const user = db.users.find((u) => u.id === req.authUser!.id);
    if (user) {
      const ws = getIsolatedUserWorkspace(db, user);
      recordActivity(ws, 'auth', 'Sign Out', 'Signed out of BioSpend AI session.');
      db.workspaces[user.id] = ws;
    }
    db.sessions = db.sessions.filter((s) => s.id !== req.authSession!.id);
    saveDatabase(db);
    res.json({ signedOut: true });
  });

  app.post('/api/auth/change-password', authenticateSession, sensitiveLimiter, async (req: AuthenticatedRequest, res) => {
    try {
      const { currentPassword, newPassword } = (req.body || {}) as {
        currentPassword?: string;
        newPassword?: string;
      };
      const pwError = validatePasswordStrength(newPassword || '');
      if (pwError) {
        res.status(400).json({ error: pwError });
        return;
      }

      const db = loadDatabase();
      const user = db.users.find((u) => u.id === req.authUser!.id);
      if (!user) {
        res.status(404).json({ error: 'Account not found.' });
        return;
      }

      if (user.passwordHash) {
        if (!currentPassword || !(await verifyPassword(currentPassword, user.passwordHash))) {
          res.status(401).json({ error: 'Current password is incorrect.' });
          return;
        }
      }

      user.passwordHash = await hashPassword(newPassword!);
      user.authProvider = user.googleId ? 'both' : 'password';
      user.updatedAt = new Date().toISOString();

      // Revoke other sessions while keeping current session active
      db.sessions = db.sessions.filter(
        (s) => s.userId !== user.id || s.id === req.authSession!.id
      );

      const ws = getIsolatedUserWorkspace(db, user);
      recordActivity(ws, 'security', 'Password Changed', 'Password updated by authenticated user; other sessions revoked.');
      db.workspaces[user.id] = ws;
      saveDatabase(db);

      res.json({ updated: true, security: toAccountSecuritySummary(user), activityLog: ws.activityLog });
    } catch (err) {
      console.error('Change password error:', err);
      res.status(500).json({ error: 'Unable to update password.' });
    }
  });

  // --- TWO-FACTOR AUTHENTICATION (RFC 6238 TOTP) ---
  app.post('/api/auth/2fa/setup', authenticateSession, async (req: AuthenticatedRequest, res) => {
    try {
      const db = loadDatabase();
      const user = db.users.find((u) => u.id === req.authUser!.id);
      if (!user) {
        res.status(404).json({ error: 'Account not found.' });
        return;
      }
      const secret = generateTotpSecret();
      user.twoFactorPendingSecret = secret;
      user.updatedAt = new Date().toISOString();
      saveDatabase(db);

      const otpauthUri = buildTotpUri(secret, user.email, 'BioSpend AI');
      const qrDataUrl = await QRCode.toDataURL(otpauthUri, { width: 200, margin: 2 });

      res.json({ secret, otpauthUri, qrDataUrl });
    } catch (err) {
      console.error('2FA setup error:', err);
      res.status(500).json({ error: 'Unable to initialize 2FA setup.' });
    }
  });

  app.post('/api/auth/2fa/enable', authenticateSession, sensitiveLimiter, async (req: AuthenticatedRequest, res) => {
    try {
      const { code } = (req.body || {}) as { code?: string };
      const db = loadDatabase();
      const user = db.users.find((u) => u.id === req.authUser!.id);
      if (!user || !user.twoFactorPendingSecret) {
        res.status(400).json({ error: 'Start 2FA setup first before verifying.' });
        return;
      }
      if (!code || !verifyTotpCode(user.twoFactorPendingSecret, code)) {
        res.status(400).json({ error: 'Invalid 6-digit authenticator code. Check your clock and retry.' });
        return;
      }

      const backupCodes = generateBackupCodes(6);
      const backupHashes = await Promise.all(backupCodes.map((c) => hashPassword(c)));

      user.twoFactorEnabled = true;
      user.twoFactorSecret = user.twoFactorPendingSecret;
      user.twoFactorPendingSecret = null;
      user.twoFactorBackupHashes = backupHashes;
      user.updatedAt = new Date().toISOString();

      const ws = getIsolatedUserWorkspace(db, user);
      recordActivity(ws, 'security', '2FA Enabled', 'Enabled authenticator app two-factor protection.');
      db.workspaces[user.id] = ws;
      saveDatabase(db);

      res.json({
        enabled: true,
        backupCodes,
        security: toAccountSecuritySummary(user),
        activityLog: ws.activityLog,
      });
    } catch (err) {
      console.error('2FA enable error:', err);
      res.status(500).json({ error: 'Unable to enable two-factor authentication.' });
    }
  });

  app.post('/api/auth/2fa/disable', authenticateSession, sensitiveLimiter, async (req: AuthenticatedRequest, res) => {
    try {
      const { password, code } = (req.body || {}) as { password?: string; code?: string };
      const db = loadDatabase();
      const user = db.users.find((u) => u.id === req.authUser!.id);
      if (!user) {
        res.status(404).json({ error: 'Account not found.' });
        return;
      }
      if (user.passwordHash) {
        if (!password || !(await verifyPassword(password, user.passwordHash))) {
          res.status(401).json({ error: 'Current password is required to disable 2FA.' });
          return;
        }
      } else if (!code || !user.twoFactorSecret || !verifyTotpCode(user.twoFactorSecret, code)) {
        res.status(401).json({ error: 'Valid authenticator code is required to disable 2FA.' });
        return;
      }

      user.twoFactorEnabled = false;
      user.twoFactorSecret = null;
      user.twoFactorPendingSecret = null;
      user.twoFactorBackupHashes = [];
      user.updatedAt = new Date().toISOString();

      const ws = getIsolatedUserWorkspace(db, user);
      recordActivity(ws, 'security', '2FA Disabled', 'Disabled two-factor authentication on account.');
      db.workspaces[user.id] = ws;
      saveDatabase(db);

      res.json({ enabled: false, security: toAccountSecuritySummary(user), activityLog: ws.activityLog });
    } catch (err) {
      console.error('2FA disable error:', err);
      res.status(500).json({ error: 'Unable to disable 2FA.' });
    }
  });

  // --- SESSION MANAGEMENT, DATA EXPORT & ACCOUNT DELETION ---
  app.get('/api/auth/sessions', authenticateSession, (req: AuthenticatedRequest, res) => {
    const db = loadDatabase();
    const list = db.sessions
      .filter((s) => s.userId === req.authUser!.id)
      .map((s) => ({
        id: s.id,
        createdAt: s.createdAt,
        lastActiveAt: s.lastActiveAt,
        expiresAt: s.expiresAt,
        userAgent: s.userAgent,
        isCurrent: s.id === req.authSession!.id,
      }));
    res.json({ sessions: list });
  });

  app.delete('/api/auth/sessions/:id', authenticateSession, (req: AuthenticatedRequest, res) => {
    const db = loadDatabase();
    const target = db.sessions.find((s) => s.id === req.params.id && s.userId === req.authUser!.id);
    if (!target) {
      res.status(404).json({ error: 'Session not found.' });
      return;
    }
    db.sessions = db.sessions.filter((s) => s.id !== target.id);
    const user = db.users.find((u) => u.id === req.authUser!.id)!;
    const ws = getIsolatedUserWorkspace(db, user);
    recordActivity(ws, 'security', 'Session Revoked', `Revoked active session (${target.userAgent}).`);
    db.workspaces[user.id] = ws;
    saveDatabase(db);
    res.json({ revoked: target.id });
  });

  app.get('/api/account/export', authenticateSession, (req: AuthenticatedRequest, res) => {
    const db = loadDatabase();
    const user = db.users.find((u) => u.id === req.authUser!.id);
    if (!user) {
      res.status(404).json({ error: 'Account not found.' });
      return;
    }
    const ws = getIsolatedUserWorkspace(db, user);
    recordActivity(ws, 'data', 'Data Exported', 'Downloaded complete BioSpend AI personal data archive.');
    db.workspaces[user.id] = ws;
    saveDatabase(db);

    const exportBundle = stripSensitiveWorkspaceFieldsForExport(user, ws);
    res.setHeader('Content-Disposition', `attachment; filename="biospend-account-export-${user.id}.json"`);
    res.json(exportBundle);
  });

  app.delete('/api/account', authenticateSession, async (req: AuthenticatedRequest, res) => {
    try {
      const { confirmText, password } = (req.body || {}) as { confirmText?: string; password?: string };
      if (confirmText !== 'DELETE') {
        res.status(400).json({ error: 'Type DELETE to confirm permanent account deletion.' });
        return;
      }

      const db = loadDatabase();
      const user = db.users.find((u) => u.id === req.authUser!.id);
      if (!user) {
        res.status(404).json({ error: 'Account not found.' });
        return;
      }
      if (user.passwordHash) {
        if (!password || !(await verifyPassword(password, user.passwordHash))) {
          res.status(401).json({ error: 'Current password verification is required to delete your account.' });
          return;
        }
      }

      const uid = user.id;
      db.users = db.users.filter((u) => u.id !== uid);
      db.sessions = db.sessions.filter((s) => s.userId !== uid);
      db.verificationTokens = db.verificationTokens.filter((v) => v.userId !== uid);
      db.twoFactorChallenges = db.twoFactorChallenges.filter((c) => c.userId !== uid);
      delete db.workspaces[uid];
      saveDatabase(db);

      res.json({ deleted: true });
    } catch (err) {
      console.error('Delete account error:', err);
      res.status(500).json({ error: 'Unable to delete account.' });
    }
  });
}
