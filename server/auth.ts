import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import type { OtpCapabilities, PublicUser, UserProfile } from '../shared/types.js';
import type { AppConfig } from './config.js';
import type { DetectiveStore } from './store.js';

export const SESSION_COOKIE_NAME = 'lfd_session';
const SESSION_TTL_MS = 12 * 60 * 60 * 1000;

export interface AuthenticatedRequest extends Request {
  user?: PublicUser;
}

export function hashPassword(password: string, existingSalt?: string): {
  hash: string;
  salt: string;
} {
  const salt = existingSalt ?? crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return { hash: derived, salt };
}

export function verifyPassword(password: string, expectedHash: string, salt: string): boolean {
  const { hash } = hashPassword(password, salt);
  const actualBuf = Buffer.from(hash, 'hex');
  const expectedBuf = Buffer.from(expectedHash, 'hex');
  if (actualBuf.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(actualBuf, expectedBuf);
}

export function toPublicUser(user: UserProfile): PublicUser {
  const { passwordHash: _h, passwordSalt: _s, ...pub } = user;
  return pub;
}

interface SessionPayload {
  uid: string;
  exp: number;
}

export function createSessionToken(userId: string, secret: string): string {
  const payload: SessionPayload = {
    uid: userId,
    exp: Date.now() + SESSION_TTL_MS
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifySessionToken(token: string, secret: string): SessionPayload | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  if (!encoded || !sig) return null;

  const expectedSig = crypto.createHmac('sha256', secret).update(encoded).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as SessionPayload;
    if (!parsed.uid || typeof parsed.exp !== 'number' || parsed.exp < Date.now()) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function parseCookieHeader(headerValue: string | undefined): Record<string, string> {
  if (!headerValue) return {};
  const cookies: Record<string, string> = {};
  for (const part of headerValue.split(';')) {
    const eqIndex = part.indexOf('=');
    if (eqIndex <= 0) continue;
    const key = part.slice(0, eqIndex).trim();
    const value = decodeURIComponent(part.slice(eqIndex + 1).trim());
    cookies[key] = value;
  }
  return cookies;
}

export function setSessionCookie(
  res: Response,
  token: string,
  options: { isProduction: boolean }
): void {
  res.cookie(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: options.isProduction,
    maxAge: SESSION_TTL_MS,
    path: '/'
  });
}

export function clearSessionCookie(res: Response, options: { isProduction: boolean }): void {
  res.clearCookie(SESSION_COOKIE_NAME, {
    httpOnly: true,
    sameSite: 'lax',
    secure: options.isProduction,
    path: '/'
  });
}

export function getOtpCapabilities(config: AppConfig): OtpCapabilities {
  const emailOtpConfigured = Boolean(
    config.smtpHost && config.smtpUser && config.smtpPass && config.smtpFrom
  );
  const smsOtpConfigured = Boolean(
    config.twilioAccountSid && config.twilioAuthToken && config.twilioFromNumber
  );

  return {
    emailOtpConfigured,
    smsOtpConfigured,
    emailSetupHint: emailOtpConfigured
      ? 'Email OTP provider configured.'
      : 'Email OTP requires SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, and SMTP_FROM on the server. Use Email & Password login in the meantime.',
    smsOtpConfiguredHint: undefined,
    smsSetupHint: smsOtpConfigured
      ? 'SMS OTP provider configured.'
      : 'Mobile SMS OTP requires TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, and TWILIO_FROM_NUMBER on the server. Use Email & Password login in the meantime.'
  } as OtpCapabilities;
}

/**
 * Sends an SMS via Twilio REST API when real credentials are configured.
 */
export async function dispatchRealSmsOtp(
  config: AppConfig,
  toNumber: string,
  otpCode: string
): Promise<void> {
  const endpoint = `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(
    config.twilioAccountSid
  )}/Messages.json`;
  const authHeader = Buffer.from(`${config.twilioAccountSid}:${config.twilioAuthToken}`).toString(
    'base64'
  );
  const body = new URLSearchParams({
    To: toNumber,
    From: config.twilioFromNumber,
    Body: `Your Lost & Found Detective verification code is ${otpCode}. It expires in 5 minutes.`
  });

  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${authHeader}`,
      'Content-Type': 'application/x-www-form-urlencoded'
    },
    body
  });
  if (!response.ok) {
    throw new Error(`SMS provider rejected request (${response.status}).`);
  }
}

export function createAuthMiddleware(store: DetectiveStore, config: AppConfig) {
  return async function requireAuth(
    req: AuthenticatedRequest,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const cookies = parseCookieHeader(req.headers.cookie);
      const token = cookies[SESSION_COOKIE_NAME];
      if (!token) {
        res.status(401).json({ error: 'Authentication required. Please sign in.' });
        return;
      }

      const payload = verifySessionToken(token, config.sessionSecret);
      if (!payload) {
        res.status(401).json({ error: 'Session expired or invalid. Please sign in again.' });
        return;
      }

      const user = await store.getUserById(payload.uid);
      if (!user) {
        res.status(401).json({ error: 'Account no longer exists. Please sign in again.' });
        return;
      }

      req.user = toPublicUser(user);
      next();
    } catch (err) {
      next(err);
    }
  };
}

export function requireAdmin(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): void {
  if (!req.user) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  if (req.user.role !== 'admin') {
    res.status(403).json({ error: 'Administrator privileges required.' });
    return;
  }
  next();
}

/**
 * Lightweight sliding-window rate limiter keyed by client IP and bucket name.
 */
export function createRateLimiter(options: {
  bucket: string;
  windowMs: number;
  maxRequests: number;
}) {
  const hits = new Map<string, number[]>();

  return function rateLimit(req: Request, res: Response, next: NextFunction): void {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const key = `${options.bucket}:${ip}`;
    const now = Date.now();
    const cutoff = now - options.windowMs;

    const recent = (hits.get(key) ?? []).filter((ts) => ts > cutoff);
    if (recent.length >= options.maxRequests) {
      res.status(429).json({
        error: 'Too many requests. Please wait a moment and try again.'
      });
      return;
    }

    recent.push(now);
    hits.set(key, recent);
    next();
  };
}
