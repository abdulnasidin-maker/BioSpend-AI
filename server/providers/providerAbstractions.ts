import type { FinancialInstitution, ProviderCapabilities, Transaction } from '../../src/types/finance.ts';
import { toMinorUnits } from '../../src/utils/currencies.ts';

export const SUPPORTED_INSTITUTIONS: FinancialInstitution[] = [
  { id: 'gtbank-ng', name: 'Guaranty Trust Bank (GTBank)', country: 'Nigeria', currency: 'NGN', provider: 'mono', accountTypes: ['Savings', 'Current'] },
  { id: 'access-ng', name: 'Access Bank Nigeria', country: 'Nigeria', currency: 'NGN', provider: 'mono', accountTypes: ['Savings', 'Current'] },
  { id: 'zenith-ng', name: 'Zenith Bank', country: 'Nigeria', currency: 'NGN', provider: 'mono', accountTypes: ['Savings', 'Current'] },
  { id: 'kuda-ng', name: 'Kuda Microfinance Bank', country: 'Nigeria', currency: 'NGN', provider: 'mono', accountTypes: ['Checking'] },
  { id: 'uba-ng', name: 'United Bank for Africa (UBA)', country: 'Nigeria', currency: 'NGN', provider: 'okra', accountTypes: ['Savings', 'Current'] },
  { id: 'monzo-uk', name: 'Monzo Bank', country: 'United Kingdom', currency: 'GBP', provider: 'plaid', accountTypes: ['Checking', 'Savings'] },
  { id: 'barclays-uk', name: 'Barclays UK', country: 'United Kingdom', currency: 'GBP', provider: 'plaid', accountTypes: ['Checking'] },
  { id: 'chase-us', name: 'Chase Bank', country: 'United States', currency: 'USD', provider: 'plaid', accountTypes: ['Checking', 'Savings'] },
  { id: 'mercury-us', name: 'Mercury', country: 'United States', currency: 'USD', provider: 'plaid', accountTypes: ['Business Checking'] },
  { id: 'ecobank-gh', name: 'Ecobank Ghana', country: 'Ghana', currency: 'GHS', provider: 'mono', accountTypes: ['Savings', 'Current'] },
  { id: 'equity-ke', name: 'Equity Bank Kenya', country: 'Kenya', currency: 'KES', provider: 'mono', accountTypes: ['Checking', 'Savings'] },
];

export function getProviderCapabilities(): ProviderCapabilities {
  const googleConfigured = Boolean(process.env.GOOGLE_CLIENT_ID?.trim());
  const resendConfigured = Boolean(process.env.RESEND_API_KEY?.trim());
  const twilioConfigured = Boolean(
    process.env.TWILIO_ACCOUNT_SID?.trim() &&
      process.env.TWILIO_AUTH_TOKEN?.trim() &&
      (process.env.TWILIO_VERIFY_SERVICE_SID?.trim() || process.env.TWILIO_FROM_NUMBER?.trim())
  );
  const termiiConfigured = Boolean(process.env.TERMII_API_KEY?.trim());
  const smileConfigured = Boolean(process.env.SMILE_ID_PARTNER_ID?.trim() && process.env.SMILE_ID_API_KEY?.trim());
  const dojahConfigured = Boolean(process.env.DOJAH_APP_ID?.trim() && process.env.DOJAH_SECRET_KEY?.trim());
  const personaConfigured = Boolean(process.env.PERSONA_API_KEY?.trim());
  const monoConfigured = Boolean(process.env.MONO_SECRET_KEY?.trim());
  const plaidConfigured = Boolean(process.env.PLAID_CLIENT_ID?.trim() && process.env.PLAID_SECRET?.trim());

  return {
    googleSignIn: {
      configured: googleConfigured,
      provider: googleConfigured ? 'Google Identity Services' : 'Unavailable',
      clientId: googleConfigured ? process.env.GOOGLE_CLIENT_ID!.trim() : null,
      note: googleConfigured
        ? 'Google Sign-In is active.'
        : 'Google Sign-In is unavailable until GOOGLE_CLIENT_ID is configured.',
    },
    emailDelivery: {
      configured: resendConfigured,
      provider: resendConfigured ? 'Resend Transactional Email' : 'Unavailable (Optional)',
      note: resendConfigured
        ? 'Real verification and password reset emails are active via Resend.'
        : 'Email verification is optional and unavailable until RESEND_API_KEY is configured.',
    },
    phoneOtp: {
      configured: twilioConfigured || termiiConfigured,
      provider: twilioConfigured ? 'Twilio SMS / Verify' : termiiConfigured ? 'Termii SMS' : 'Unavailable (Optional)',
      note:
        twilioConfigured || termiiConfigured
          ? 'Real SMS OTP verification is active.'
          : 'Phone verification is optional and unavailable until Twilio or Termii credentials are configured.',
    },
    kyc: {
      configured: smileConfigured || dojahConfigured || personaConfigured,
      provider: smileConfigured
        ? 'Smile Identity'
        : dojahConfigured
        ? 'Dojah KYC'
        : personaConfigured
        ? 'Persona Identity'
        : 'Unavailable · Pending Provider Configuration',
      note:
        smileConfigured || dojahConfigured || personaConfigured
          ? 'Licensed hosted identity verification provider is active.'
          : 'KYC verification is unavailable / pending provider configuration. Sensitive national IDs (BVN, NIN, Passport) are never collected inside BioSpend AI.',
    },
    openBanking: {
      configured: monoConfigured || plaidConfigured,
      provider:
        monoConfigured && plaidConfigured
          ? 'Mono & Plaid Open Banking'
          : monoConfigured
          ? 'Mono Open Banking'
          : plaidConfigured
          ? 'Plaid Open Banking'
          : 'Unavailable · Provider Not Configured',
      note:
        monoConfigured || plaidConfigured
          ? 'Authorized read-only Open Banking sync is active.'
          : 'Bank connections are unavailable until a real Open Banking provider (Mono or Plaid) is configured. BioSpend AI never simulates bank connections.',
    },
    gemini: {
      configured: Boolean(process.env.GEMINI_API_KEY?.trim()),
    },
  };
}

export async function verifyGoogleCredential(
  idToken: string
): Promise<{ valid: boolean; googleId?: string; email?: string; name?: string; error?: string }> {
  const clientId = process.env.GOOGLE_CLIENT_ID?.trim();
  if (!clientId) {
    return { valid: false, error: 'Google Sign-In is pending configuration (GOOGLE_CLIENT_ID missing).' };
  }
  try {
    const res = await fetch(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(idToken)}`);
    if (!res.ok) {
      return { valid: false, error: 'Google Sign-In token could not be verified.' };
    }
    const payload = (await res.json()) as {
      aud?: string;
      sub?: string;
      email?: string;
      email_verified?: string | boolean;
      name?: string;
    };
    if (payload.aud !== clientId) {
      return { valid: false, error: 'Google token audience mismatch.' };
    }
    const verified = payload.email_verified === true || payload.email_verified === 'true';
    if (!verified || !payload.email || !payload.sub) {
      return { valid: false, error: 'Google account email must be verified.' };
    }
    return {
      valid: true,
      googleId: payload.sub,
      email: payload.email.toLowerCase(),
      name: payload.name || payload.email.split('@')[0],
    };
  } catch (err) {
    return { valid: false, error: err instanceof Error ? err.message : 'Google token verification failed.' };
  }
}

export async function sendTransactionalEmail(params: {
  to: string;
  subject: string;
  html: string;
}): Promise<{ sent: boolean; status: 'sent' | 'pending_configuration'; note: string }> {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  if (!apiKey) {
    return {
      sent: false,
      status: 'pending_configuration',
      note: 'Outbound email delivery is pending external provider configuration (RESEND_API_KEY).',
    };
  }
  const from = process.env.RESEND_FROM_EMAIL?.trim() || 'BioSpend AI <onboarding@resend.dev>';
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from,
        to: [params.to],
        subject: params.subject,
        html: params.html,
      }),
    });
    if (!res.ok) {
      const txt = await res.text();
      return {
        sent: false,
        status: 'pending_configuration',
        note: `Email provider returned HTTP ${res.status}: ${txt.slice(0, 140)}`,
      };
    }
    return {
      sent: true,
      status: 'sent',
      note: 'Email dispatched securely via Resend.',
    };
  } catch (err) {
    return {
      sent: false,
      status: 'pending_configuration',
      note: err instanceof Error ? err.message : 'Failed to reach email provider.',
    };
  }
}

export async function dispatchPhoneOtp(params: {
  phoneNumber: string;
  otpCode: string;
}): Promise<{ sent: boolean; provider: string; status: 'sent' | 'pending_configuration'; note: string }> {
  const sid = process.env.TWILIO_ACCOUNT_SID?.trim();
  const auth = process.env.TWILIO_AUTH_TOKEN?.trim();
  const verifySid = process.env.TWILIO_VERIFY_SERVICE_SID?.trim();
  const fromNum = process.env.TWILIO_FROM_NUMBER?.trim();
  const termiiKey = process.env.TERMII_API_KEY?.trim();

  if (sid && auth && verifySid) {
    try {
      const body = new URLSearchParams({ To: params.phoneNumber, Channel: 'sms' });
      const res = await fetch(`https://verify.twilio.com/v2/Services/${encodeURIComponent(verifySid)}/Verifications`, {
        method: 'POST',
        headers: {
          Authorization: `Basic ${Buffer.from(`${sid}:${auth}`).toString('base64')}`,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: body.toString(),
      });
      if (!res.ok) {
        return {
          sent: false,
          provider: 'Twilio Verify',
          status: 'pending_configuration',
          note: `Twilio Verify error HTTP ${res.status}.`,
        };
      }
      return { sent: true, provider: 'Twilio Verify', status: 'sent', note: 'OTP dispatched via Twilio Verify.' };
    } catch (err) {
      return {
        sent: false,
        provider: 'Twilio Verify',
        status: 'pending_configuration',
        note: err instanceof Error ? err.message : 'Twilio request failed.',
      };
    }
  }

  if (sid && auth && fromNum) {
    try {
      const body = new URLSearchParams({
        To: params.phoneNumber,
        From: fromNum,
        Body: `Your BioSpend AI verification code is ${params.otpCode}. It expires in 10 minutes.`,
      });
      const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(sid)}/Messages.json`, {
        method: 'POST',
        headers: {
          Authorization: `Basic ${Buffer.from(`${sid}:${auth}`).toString('base64')}`,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: body.toString(),
      });
      if (!res.ok) {
        return {
          sent: false,
          provider: 'Twilio SMS',
          status: 'pending_configuration',
          note: `Twilio SMS error HTTP ${res.status}.`,
        };
      }
      return { sent: true, provider: 'Twilio SMS', status: 'sent', note: 'OTP SMS sent via Twilio.' };
    } catch (err) {
      return {
        sent: false,
        provider: 'Twilio SMS',
        status: 'pending_configuration',
        note: err instanceof Error ? err.message : 'Twilio SMS failed.',
      };
    }
  }

  if (termiiKey) {
    try {
      const res = await fetch('https://api.ng.termii.com/api/sms/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          to: params.phoneNumber.replace(/^\+/, ''),
          from: process.env.TERMII_SENDER_ID?.trim() || 'BioSpend',
          sms: `Your BioSpend AI verification code is ${params.otpCode}. Valid for 10 minutes.`,
          type: 'plain',
          channel: 'generic',
          api_key: termiiKey,
        }),
      });
      if (!res.ok) {
        return {
          sent: false,
          provider: 'Termii SMS',
          status: 'pending_configuration',
          note: `Termii SMS returned HTTP ${res.status}.`,
        };
      }
      return { sent: true, provider: 'Termii SMS', status: 'sent', note: 'OTP SMS sent via Termii.' };
    } catch (err) {
      return {
        sent: false,
        provider: 'Termii SMS',
        status: 'pending_configuration',
        note: err instanceof Error ? err.message : 'Termii request failed.',
      };
    }
  }

  return {
    sent: false,
    provider: 'Pending Configuration',
    status: 'pending_configuration',
    note: 'SMS OTP provider is not configured (Twilio or Termii credentials required). Phone verification cannot be completed without a configured provider.',
  };
}

export async function verifyExternalTwilioOtp(phoneNumber: string, code: string): Promise<boolean | null> {
  const sid = process.env.TWILIO_ACCOUNT_SID?.trim();
  const auth = process.env.TWILIO_AUTH_TOKEN?.trim();
  const verifySid = process.env.TWILIO_VERIFY_SERVICE_SID?.trim();
  if (!sid || !auth || !verifySid) return null;

  const body = new URLSearchParams({ To: phoneNumber, Code: code });
  const res = await fetch(`https://verify.twilio.com/v2/Services/${encodeURIComponent(verifySid)}/VerificationCheck`, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${Buffer.from(`${sid}:${auth}`).toString('base64')}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: body.toString(),
  });
  if (!res.ok) return false;
  const payload = (await res.json()) as { status?: string };
  return payload.status === 'approved';
}

export function findDuplicateTransaction(
  existing: Transaction[],
  candidate: {
    id?: string;
    excludeId?: string;
    date: string;
    merchant: string;
    amount: number;
    currency: string;
    type: 'income' | 'expense';
    externalTxId?: string;
  }
): Transaction | null {
  const candMerchant = candidate.merchant.trim().toLowerCase().replace(/\s+/g, ' ');
  const candCurrency = candidate.currency.trim().toUpperCase();
  const candMinor = toMinorUnits(candidate.amount);
  const candTime = Date.parse(candidate.date);

  for (const tx of existing) {
    if (candidate.excludeId && tx.id === candidate.excludeId) continue;
    if (candidate.id && tx.id === candidate.id) {
      return tx;
    }
    if (candidate.externalTxId && tx.externalTxId && tx.externalTxId === candidate.externalTxId) {
      return tx;
    }
    const txCurrency = (tx.currency || 'NGN').trim().toUpperCase();
    if (txCurrency !== candCurrency) continue;
    if (tx.type !== candidate.type) continue;
    if (toMinorUnits(tx.amount) !== candMinor) continue;

    const txMerchant = tx.merchant.trim().toLowerCase().replace(/\s+/g, ' ');
    const merchantMatches =
      txMerchant === candMerchant || txMerchant.includes(candMerchant) || candMerchant.includes(txMerchant);
    if (!merchantMatches) continue;

    const txTime = Date.parse(tx.date);
    const diffDays = Number.isFinite(candTime) && Number.isFinite(txTime)
      ? Math.abs(candTime - txTime) / (1000 * 60 * 60 * 24)
      : 0;
    if (diffDays <= 1.1) {
      return tx;
    }
  }
  return null;
}
