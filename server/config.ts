import crypto from 'node:crypto';
import os from 'node:os';
import path from 'node:path';

export interface AppConfig {
  port: number;
  nodeEnv: string;
  geminiApiKey: string;
  geminiModel: string;
  gcsBucketName: string;
  dataDir: string;
  maxUploadBytes: number;
  seedSampleData: boolean;
  sessionSecret: string;
  sessionSecretConfigured: boolean;
  adminBootstrapEmail: string;
  adminBootstrapPassword: string;
  smtpHost: string;
  smtpPort: number;
  smtpUser: string;
  smtpPass: string;
  smtpFrom: string;
  twilioAccountSid: string;
  twilioAuthToken: string;
  twilioFromNumber: string;
}

export function loadConfig(overrides: Partial<AppConfig> = {}): AppConfig {
  const parsedPort = Number(process.env.PORT ?? 8080);
  const rawSessionSecret = (process.env.SESSION_SECRET ?? '').trim();
  const sessionSecretConfigured = Boolean(
    rawSessionSecret && !rawSessionSecret.includes('change_me')
  );

  return {
    port: Number.isFinite(parsedPort) && parsedPort > 0 ? parsedPort : 8080,
    nodeEnv: process.env.NODE_ENV ?? 'development',
    geminiApiKey: (process.env.GEMINI_API_KEY ?? '').trim(),
    geminiModel: (process.env.GEMINI_MODEL ?? 'gemini-2.5-flash').trim() || 'gemini-2.5-flash',
    gcsBucketName: (process.env.GCS_BUCKET_NAME ?? '').trim(),
    dataDir: path.resolve(
      process.env.DATA_DIR ??
        (process.env.VERCEL ? path.join(os.tmpdir(), 'lfd-data') : path.join(process.cwd(), 'data'))
    ),
    maxUploadBytes: 4 * 1024 * 1024,
    seedSampleData: process.env.SEED_SAMPLE_DATA !== 'false',
    sessionSecret: sessionSecretConfigured
      ? rawSessionSecret
      : crypto.randomBytes(32).toString('hex'),
    sessionSecretConfigured,
    adminBootstrapEmail: (process.env.ADMIN_BOOTSTRAP_EMAIL ?? '').trim().toLowerCase(),
    adminBootstrapPassword: (process.env.ADMIN_BOOTSTRAP_PASSWORD ?? '').trim(),
    smtpHost: (process.env.SMTP_HOST ?? '').trim(),
    smtpPort: Number(process.env.SMTP_PORT ?? 587) || 587,
    smtpUser: (process.env.SMTP_USER ?? '').trim(),
    smtpPass: (process.env.SMTP_PASS ?? '').trim(),
    smtpFrom: (process.env.SMTP_FROM ?? '').trim(),
    twilioAccountSid: (process.env.TWILIO_ACCOUNT_SID ?? '').trim(),
    twilioAuthToken: (process.env.TWILIO_AUTH_TOKEN ?? '').trim(),
    twilioFromNumber: (process.env.TWILIO_FROM_NUMBER ?? '').trim(),
    ...overrides
  };
}
