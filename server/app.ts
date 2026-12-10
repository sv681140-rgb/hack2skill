import fs from 'node:fs';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import helmet from 'helmet';
import multer from 'multer';
import { CAMPUS_ZONES, ITEM_CATEGORIES } from '../shared/locations.js';
import type { AppConfig } from './config.js';
import { DetectiveWorkflowService, WorkflowError } from './detective.js';
import { createGeminiDetectiveService, type GeminiDetectiveService } from './gemini.js';
import { createImageStorage, type ImageStorageService } from './storage.js';
import { DetectiveStore, toPublicReport } from './store.js';
import {
  ALLOWED_IMAGE_MIME_TYPES,
  completeRecoverySchema,
  createReportSchema,
  detectImageMimeFromBytes,
  verifyClaimSchema
} from './validation.js';

export interface AppDependencies {
  config: AppConfig;
  store?: DetectiveStore;
  storage?: ImageStorageService;
  detective?: GeminiDetectiveService;
}

export function createApp(deps: AppDependencies) {
  const { config } = deps;
  const store =
    deps.store ??
    new DetectiveStore({
      dataDir: config.dataDir,
      seedSampleData: config.seedSampleData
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
  const workflow = new DetectiveWorkflowService(store, storage, detective);

  const app = express();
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

  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      service: 'lost-and-found-detective',
      geminiConfigured: detective.isLiveEnabled,
      storageBackend: config.gcsBucketName ? 'gcs' : 'local',
      timestamp: new Date().toISOString()
    });
  });

  app.get('/api/meta', (_req, res) => {
    res.json({
      zones: CAMPUS_ZONES,
      categories: ITEM_CATEGORIES,
      geminiConfigured: detective.isLiveEnabled,
      storageBackend: config.gcsBucketName ? 'gcs' : 'local'
    });
  });

  app.get('/api/reports', async (req, res, next) => {
    try {
      const kindParam = req.query.kind;
      const kind = kindParam === 'lost' || kindParam === 'found' ? kindParam : undefined;
      const reports = await store.listReports(kind);
      res.json({ reports: reports.map(toPublicReport) });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/reports', upload.single('image'), async (req, res, next) => {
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

      const result = await workflow.submitReport({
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
  });

  app.get('/api/images/:key', async (req, res, next) => {
    try {
      const image = await storage.readImage(req.params.key);
      if (!image) {
        res.status(404).json({ error: 'Image not found.' });
        return;
      }
      res.setHeader('Content-Type', image.mimeType);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.send(image.buffer);
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/matches', async (_req, res, next) => {
    try {
      const matches = await store.listEnrichedMatches();
      res.json({ matches });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/matches/scan', async (_req, res, next) => {
    try {
      const newMatches = await workflow.runFullMatchScan();
      const allMatches = await store.listEnrichedMatches();
      res.json({ newMatchesCount: newMatches.length, matches: allMatches });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/matches/:id/verify', async (req, res, next) => {
    try {
      const parsed = verifyClaimSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: 'Validation failed',
          details: parsed.error.issues.map((i) => i.message)
        });
        return;
      }
      const match = await workflow.submitVerificationClaim(req.params.id, parsed.data);
      res.json({ match });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/matches/:id/recover', async (req, res, next) => {
    try {
      const parsed = completeRecoverySchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: 'Validation failed',
          details: parsed.error.issues.map((i) => i.message)
        });
        return;
      }
      const match = await workflow.completeRecovery(req.params.id, parsed.data.handoffCode);
      res.json({ match });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/notifications', async (_req, res, next) => {
    try {
      const notifications = await store.listNotifications();
      res.json({ notifications });
    } catch (err) {
      next(err);
    }
  });

  app.patch('/api/notifications/:id/read', async (req, res, next) => {
    try {
      const updated = await store.markNotificationRead(req.params.id);
      if (!updated) {
        res.status(404).json({ error: 'Notification not found.' });
        return;
      }
      res.json({ notification: updated });
    } catch (err) {
      next(err);
    }
  });

  // Serve built frontend in production (or when dist/public exists)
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

    console.error('Unhandled server error:', err);
    res.status(500).json({ error: 'Internal server error.' });
  });

  return { app, store, storage, detective, workflow };
}
