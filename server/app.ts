import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import helmet from 'helmet';
import multer from 'multer';
import { CAMPUS_ZONES, ITEM_CATEGORIES } from '../shared/locations.js';
import type { UserProfile } from '../shared/types.js';
import {
  clearSessionCookie,
  createAuthMiddleware,
  createRateLimiter,
  createSessionToken,
  dispatchRealSmsOtp,
  getOtpCapabilities,
  hashPassword,
  parseCookieHeader,
  requireAdmin,
  SESSION_COOKIE_NAME,
  setSessionCookie,
  toPublicUser,
  verifyPassword,
  verifySessionToken,
  type AuthenticatedRequest
} from './auth.js';
import type { AppConfig } from './config.js';
import { MasterOrchestrator, WorkflowError } from './detective.js';
import { createGeminiDetectiveService, type GeminiDetectiveService } from './gemini.js';
import { createImageStorage, type ImageStorageService } from './storage.js';
import { DetectiveStore, toPublicReport } from './store.js';
import {
  adminDecisionSchema,
  ALLOWED_IMAGE_MIME_TYPES,
  completeRecoverySchema,
  createReportSchema,
  detectImageMimeFromBytes,
  loginSchema,
  otpRequestSchema,
  otpVerifyResetSchema,
  registerSchema,
  verifyClaimSchema
} from './validation.js';

export interface AppDependencies {
  config: AppConfig;
  store?: DetectiveStore;
  storage?: ImageStorageService;
  detective?: GeminiDetectiveService;
}

function isHttpsRequest(req: Request): boolean {
  return req.secure || req.headers['x-forwarded-proto'] === 'https';
}

function paramString(value: string | string[] | undefined): string {
  return Array.isArray(value) ? (value[0] ?? '') : (value ?? '');
}

export function createApp(deps: AppDependencies) {
  const { config } = deps;
  const store =
    deps.store ??
    new DetectiveStore({
      dataDir: config.dataDir,
      seedSampleData: config.seedSampleData,
      adminBootstrapEmail: config.adminBootstrapEmail,
      adminBootstrapPassword: config.adminBootstrapPassword
    });
  const storage =
    deps.storage ??
    createImageStorage({
      gcsBucketName: config.gcsBucketName,
      dataDir: config.dataDir
    });
  const detective =
    deps.detective ??
    createGeminiDetectiveService({
      apiKey: config.geminiApiKey,
      model: config.geminiModel
    });
  const orchestrator = new MasterOrchestrator(store, storage, detective);
  const requireAuth = createAuthMiddleware(store, config);

  const authRateLimit = createRateLimiter({
    bucket: 'auth',
    windowMs: 60_000,
    maxRequests: 25
  });
  const uploadRateLimit = createRateLimiter({
    bucket: 'upload',
    windowMs: 60_000,
    maxRequests: 30
  });

  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          imgSrc: ["'self'", 'data:', 'blob:'],
          styleSrc: ["'self'", "'unsafe-inline'"],
          scriptSrc: ["'self'"]
        }
      }
    })
  );
  app.use(express.json({ limit: '1mb' }));

  const upload = multer({
    storage: multer.memoryStorage(),
    limits: {
      fileSize: config.maxUploadBytes,
      files: 1
    }
  });

  // Public health & metadata
  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      service: 'lost-and-found-detective',
      geminiConfigured: detective.isLiveEnabled,
      storageBackend: config.gcsBucketName ? 'gcs' : 'local',
      sessionSecretConfigured: config.sessionSecretConfigured,
      otpCapabilities: getOtpCapabilities(config),
      timestamp: new Date().toISOString()
    });
  });

  app.get('/api/meta', (_req, res) => {
    res.json({
      zones: CAMPUS_ZONES,
      categories: ITEM_CATEGORIES,
      geminiConfigured: detective.isLiveEnabled,
      storageBackend: config.gcsBucketName ? 'gcs' : 'local',
      otpCapabilities: getOtpCapabilities(config)
    });
  });

  // Authentication routes
  app.get('/api/auth/me', async (req, res, next) => {
    try {
      const cookies = parseCookieHeader(req.headers.cookie);
      const token = cookies[SESSION_COOKIE_NAME];
      if (!token) {
        res.json({ user: null });
        return;
      }
      const payload = verifySessionToken(token, config.sessionSecret);
      if (!payload) {
        res.json({ user: null });
        return;
      }
      const user = await store.getUserById(payload.uid);
      res.json({ user: user ? toPublicUser(user) : null });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/auth/register', authRateLimit, async (req, res, next) => {
    try {
      const parsed = registerSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: 'Registration validation failed.',
          details: parsed.error.issues.map((i) => i.message)
        });
        return;
      }

      const existing = await store.getUserByEmail(parsed.data.collegeEmail);
      if (existing) {
        res.status(409).json({ error: 'An account with this college email already exists.' });
        return;
      }

      const { hash, salt } = hashPassword(parsed.data.password);
      const now = new Date().toISOString();
      // Never allow self-registration as admin
      const newUser: UserProfile = {
        id: crypto.randomUUID(),
        fullName: parsed.data.fullName,
        collegeEmail: parsed.data.collegeEmail,
        studentId: parsed.data.studentId,
        mobileNumber: parsed.data.mobileNumber,
        role: 'student',
        passwordHash: hash,
        passwordSalt: salt,
        createdAt: now,
        updatedAt: now
      };

      await store.addUser(newUser);
      const token = createSessionToken(newUser.id, config.sessionSecret);
      setSessionCookie(res, token, { isProduction: isHttpsRequest(req) });
      res.status(201).json({ user: toPublicUser(newUser) });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/auth/login', authRateLimit, async (req, res, next) => {
    try {
      const parsed = loginSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: 'Invalid login payload.',
          details: parsed.error.issues.map((i) => i.message)
        });
        return;
      }

      const user = await store.getUserByEmail(parsed.data.collegeEmail);
      if (!user || !verifyPassword(parsed.data.password, user.passwordHash, user.passwordSalt)) {
        res.status(401).json({ error: 'Invalid college email or password.' });
        return;
      }

      const token = createSessionToken(user.id, config.sessionSecret);
      setSessionCookie(res, token, { isProduction: isHttpsRequest(req) });
      res.json({ user: toPublicUser(user) });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/auth/logout', (req, res) => {
    clearSessionCookie(res, { isProduction: isHttpsRequest(req) });
    res.json({ ok: true });
  });

  app.post('/api/auth/otp/request', authRateLimit, async (req, res, next) => {
    try {
      const parsed = otpRequestSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: 'Invalid OTP request.',
          details: parsed.error.issues.map((i) => i.message)
        });
        return;
      }

      const capabilities = getOtpCapabilities(config);
      if (parsed.data.channel === 'email' && !capabilities.emailOtpConfigured) {
        res.status(503).json({
          error: capabilities.emailSetupHint,
          providerConfigured: false
        });
        return;
      }
      if (parsed.data.channel === 'sms' && !capabilities.smsOtpConfigured) {
        res.status(503).json({
          error: capabilities.smsSetupHint,
          providerConfigured: false
        });
        return;
      }

      const existingChallenge = await store.getOtpChallenge(
        parsed.data.channel,
        parsed.data.target
      );
      if (existingChallenge && existingChallenge.resendAvailableAt > Date.now()) {
        const waitSec = Math.ceil((existingChallenge.resendAvailableAt - Date.now()) / 1000);
        res.status(429).json({
          error: `Please wait ${waitSec}s before requesting another OTP.`
        });
        return;
      }

      const targetUser =
        parsed.data.channel === 'email'
          ? await store.getUserByEmail(parsed.data.target)
          : await store.getUserByMobile(parsed.data.target);

      if (!targetUser) {
        res.status(404).json({ error: 'No registered account matches this contact.' });
        return;
      }

      const otpCode = String(crypto.randomInt(100000, 1000000));
      const { hash, salt } = hashPassword(otpCode);

      if (parsed.data.channel === 'sms') {
        await dispatchRealSmsOtp(config, parsed.data.target, otpCode);
      } else {
        // Real SMTP dispatch requires an SMTP client library; inform clearly if SMTP TLS handshake isn't wired
        res.status(503).json({
          error:
            'SMTP transport is configured in env, but direct SMTP client delivery is not active in this runtime. Use SMS OTP or Email & Password login.',
          providerConfigured: false
        });
        return;
      }

      await store.upsertOtpChallenge({
        id: crypto.randomUUID(),
        channel: parsed.data.channel,
        target: parsed.data.target,
        purpose: parsed.data.purpose,
        otpHash: `${salt}:${hash}`,
        attempts: 0,
        expiresAt: Date.now() + 5 * 60_000,
        resendAvailableAt: Date.now() + 60_000,
        createdAt: new Date().toISOString()
      });

      res.json({
        sent: true,
        expiresInSeconds: 300,
        resendCooldownSeconds: 60
      });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/auth/otp/reset-password', authRateLimit, async (req, res, next) => {
    try {
      const parsed = otpVerifyResetSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: 'Validation failed.',
          details: parsed.error.issues.map((i) => i.message)
        });
        return;
      }

      const challenge = await store.getOtpChallenge(parsed.data.channel, parsed.data.target);
      if (!challenge) {
        res.status(400).json({ error: 'No active OTP challenge found. Request a new code.' });
        return;
      }
      if (challenge.expiresAt < Date.now()) {
        await store.deleteOtpChallenge(challenge.id);
        res.status(400).json({ error: 'OTP has expired. Request a new 6-digit code.' });
        return;
      }
      if (challenge.attempts >= 5) {
        await store.deleteOtpChallenge(challenge.id);
        res.status(429).json({ error: 'Too many invalid OTP attempts. Request a new code.' });
        return;
      }

      const [salt, expectedHash] = challenge.otpHash.split(':');
      if (!salt || !expectedHash || !verifyPassword(parsed.data.otpCode, expectedHash, salt)) {
        challenge.attempts += 1;
        await store.upsertOtpChallenge(challenge);
        res.status(400).json({ error: 'Invalid 6-digit OTP code.' });
        return;
      }

      const user =
        parsed.data.channel === 'email'
          ? await store.getUserByEmail(parsed.data.target)
          : await store.getUserByMobile(parsed.data.target);
      if (!user) {
        res.status(404).json({ error: 'Account not found.' });
        return;
      }

      const nextPwd = hashPassword(parsed.data.newPassword);
      await store.updateUserPassword(user.id, nextPwd.hash, nextPwd.salt);
      await store.deleteOtpChallenge(challenge.id);
      res.json({ ok: true, message: 'Password updated. You may now sign in.' });
    } catch (err) {
      next(err);
    }
  });

  // Protected Student & Admin Endpoints
  app.get('/api/dashboard', requireAuth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const [summary, reports, matches, notifications] = await Promise.all([
        store.getDashboardSummary(),
        store.listReports(),
        store.listEnrichedMatches(),
        store.listNotificationsForUser(req.user!.id, req.user!.role === 'admin')
      ]);

      res.json({
        summary,
        recentItems: reports.slice(0, 6).map(toPublicReport),
        matches,
        notifications
      });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/reports', requireAuth, async (req, res, next) => {
    try {
      const kindParam = req.query.kind;
      const kind = kindParam === 'lost' || kindParam === 'found' ? kindParam : undefined;
      const reports = await store.listReports(kind);
      res.json({ reports: reports.map(toPublicReport) });
    } catch (err) {
      next(err);
    }
  });

  app.post(
    '/api/reports',
    requireAuth,
    uploadRateLimit,
    upload.single('image'),
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const parsed = createReportSchema.safeParse(req.body);
        if (!parsed.success) {
          res.status(400).json({
            error: 'Validation failed',
            details: parsed.error.issues.map((i) => i.message)
          });
          return;
        }

        let imageBuffer: Buffer | undefined;
        let imageMimeType: string | undefined;

        if (req.file) {
          const detectedMime = detectImageMimeFromBytes(req.file.buffer);
          if (!detectedMime || !ALLOWED_IMAGE_MIME_TYPES.has(detectedMime)) {
            res.status(400).json({
              error: 'Unsupported image file. Upload a valid JPEG, PNG, WEBP, or GIF image.'
            });
            return;
          }
          imageBuffer = req.file.buffer;
          imageMimeType = detectedMime;
        }

        const result = await orchestrator.submitReport({
          ownerUser: req.user!,
          ...parsed.data,
          imageBuffer,
          imageMimeType
        });

        res.status(201).json({
          report: toPublicReport(result.report),
          newMatches: result.newMatches
        });
      } catch (err) {
        next(err);
      }
    }
  );

  app.get('/api/images/:key', requireAuth, async (req, res, next) => {
    try {
      const image = await storage.readImage(paramString(req.params.key));
      if (!image) {
        res.status(404).json({ error: 'Image not found.' });
        return;
      }
      res.setHeader('Content-Type', image.mimeType);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'private, max-age=86400');
      res.send(image.buffer);
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/matches', requireAuth, async (_req, res, next) => {
    try {
      const matches = await store.listEnrichedMatches();
      res.json({ matches });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/matches/scan', requireAuth, async (_req, res, next) => {
    try {
      const newMatches = await orchestrator.runFullMatchScan();
      const allMatches = await store.listEnrichedMatches();
      res.json({ newMatchesCount: newMatches.length, matches: allMatches });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/matches/:id/verify', requireAuth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const parsed = verifyClaimSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: 'Validation failed',
          details: parsed.error.issues.map((i) => i.message)
        });
        return;
      }
      const match = await orchestrator.submitVerificationClaim(paramString(req.params.id), {
        claimantUser: req.user!,
        ...parsed.data
      });
      res.json({ match });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/matches/:id/recover', requireAuth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const parsed = completeRecoverySchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: 'Validation failed',
          details: parsed.error.issues.map((i) => i.message)
        });
        return;
      }
      const match = await orchestrator.completeRecovery(
        paramString(req.params.id),
        req.user!,
        parsed.data.handoffCode
      );
      res.json({ match });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/notifications', requireAuth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const notifications = await store.listNotificationsForUser(
        req.user!.id,
        req.user!.role === 'admin'
      );
      res.json({ notifications });
    } catch (err) {
      next(err);
    }
  });

  app.patch('/api/notifications/:id/read', requireAuth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const updated = await store.markNotificationRead(
        paramString(req.params.id),
        req.user!.id,
        req.user!.role === 'admin'
      );
      if (!updated) {
        res.status(404).json({ error: 'Notification not found.' });
        return;
      }
      res.json({ notification: updated });
    } catch (err) {
      next(err);
    }
  });

  // Server-enforced Administrator Routes
  app.get('/api/admin/overview', requireAuth, requireAdmin, async (_req, res, next) => {
    try {
      const [reports, matches, logs, summary] = await Promise.all([
        store.listReports(),
        store.listEnrichedMatches(),
        store.listAgentLogs(),
        store.getDashboardSummary()
      ]);
      res.json({
        summary,
        reports: reports.map(toPublicReport),
        unresolvedReports: reports.filter((r) => r.status !== 'recovered').map(toPublicReport),
        matches,
        agentLogs: logs
      });
    } catch (err) {
      next(err);
    }
  });

  app.post(
    '/api/admin/matches/:id/approve',
    requireAuth,
    requireAdmin,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const parsed = adminDecisionSchema.safeParse(req.body ?? {});
        if (!parsed.success) {
          res.status(400).json({ error: 'Invalid admin decision notes.' });
          return;
        }
        const match = await orchestrator.adminApproveClaim(
          paramString(req.params.id),
          req.user!,
          parsed.data.adminNotes
        );
        res.json({ match });
      } catch (err) {
        next(err);
      }
    }
  );

  app.post(
    '/api/admin/matches/:id/reject',
    requireAuth,
    requireAdmin,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const parsed = adminDecisionSchema.safeParse(req.body ?? {});
        if (!parsed.success) {
          res.status(400).json({ error: 'Invalid admin decision notes.' });
          return;
        }
        const match = await orchestrator.adminRejectClaim(
          paramString(req.params.id),
          req.user!,
          parsed.data.adminNotes
        );
        res.json({ match });
      } catch (err) {
        next(err);
      }
    }
  );

  app.post(
    '/api/admin/matches/:id/recover',
    requireAuth,
    requireAdmin,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const parsed = completeRecoverySchema.safeParse(req.body);
        if (!parsed.success) {
          res.status(400).json({ error: 'Valid handoff code is required.' });
          return;
        }
        const match = await orchestrator.completeRecovery(
          paramString(req.params.id),
          req.user!,
          parsed.data.handoffCode
        );
        res.json({ match });
      } catch (err) {
        next(err);
      }
    }
  );

  // Serve built frontend in production
  const publicDir = path.resolve(process.cwd(), 'dist', 'public');
  if (fs.existsSync(publicDir)) {
    app.use(express.static(publicDir));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api')) {
        next();
        return;
      }
      res.sendFile(path.join(publicDir, 'index.html'));
    });
  }

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof multer.MulterError) {
      const message =
        err.code === 'LIMIT_FILE_SIZE'
          ? 'Uploaded image exceeds the 4 MB limit.'
          : 'Invalid file upload request.';
      res.status(400).json({ error: message });
      return;
    }

    if (err instanceof WorkflowError) {
      res.status(err.statusCode).json({ error: err.message });
      return;
    }

    console.error('Unhandled server error:', err instanceof Error ? err.message : 'Unknown error');
    res.status(500).json({ error: 'Internal server error.' });
  });

  return { app, store, storage, detective, orchestrator };
}
