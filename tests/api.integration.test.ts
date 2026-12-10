import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../server/app.js';
import { loadConfig } from '../server/config.js';

const TINY_PNG = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
  0x49, 0x48, 0x44, 0x52, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
  0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4, 0x89, 0x00, 0x00, 0x00,
  0x0a, 0x49, 0x44, 0x41, 0x54, 0x78, 0x9c, 0x63, 0x00, 0x01, 0x00, 0x00,
  0x05, 0x00, 0x01, 0x0d, 0x0a, 0x2d, 0xb4, 0x00, 0x00, 0x00, 0x00, 0x49,
  0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82
]);

describe('Lost & Found Detective API Integration Workflow', () => {
  let tmpDir: string;
  let app: ReturnType<typeof createApp>['app'];

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'lfd-test-'));
    const config = loadConfig({
      dataDir: tmpDir,
      seedSampleData: false,
      geminiApiKey: '',
      gcsBucketName: ''
    });
    app = createApp({ config }).app;
  });

  afterEach(async () => {
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  it('exposes health check and rejects forged image uploads', async () => {
    const health = await request(app).get('/api/health');
    expect(health.status).toBe(200);
    expect(health.body.status).toBe('ok');

    const badUpload = await request(app)
      .post('/api/reports')
      .field('kind', 'found')
      .field('title', 'Suspicious Upload')
      .field('description', 'Attempting to upload non-image payload.')
      .field('category', 'other')
      .field('locationZone', 'main-auditorium')
      .field('locationDetail', 'Front stage')
      .field('occurredAt', '2026-12-10T11:00:00.000Z')
      .field('reporterName', 'Security Tester')
      .field('reporterContact', 'sec@example.edu')
      .attach('image', Buffer.from('<html>not-an-image</html>'), {
        filename: 'evil.png',
        contentType: 'image/png'
      });

    expect(badUpload.status).toBe(400);
    expect(badUpload.body.error).toMatch(/unsupported image/i);
  });

  it('completes full lost -> found -> match -> verify -> recover lifecycle without leaking secrets', async () => {
    // 1. Submit Found report with photo and private verification clue
    const foundRes = await request(app)
      .post('/api/reports')
      .field('kind', 'found')
      .field('title', 'Blue Wildcraft Laptop Backpack')
      .field('description', 'Found a navy blue Wildcraft backpack with side bottle pocket near desk 12.')
      .field('category', 'bag_backpack')
      .field('locationZone', 'innovation-lab')
      .field('locationDetail', 'Desk 12 charging bay')
      .field('occurredAt', '2026-12-10T11:30:00.000Z')
      .field('reporterName', 'Kiran Volunteer')
      .field('reporterContact', 'kiran-private@example.edu')
      .field('secretDetails', 'Contains orange Rubik cube and silver Dell charger inside front pocket.')
      .attach('image', TINY_PNG, { filename: 'backpack.png', contentType: 'image/png' });

    expect(foundRes.status).toBe(201);
    expect(foundRes.body.report.imageUrl).toMatch(/^\/api\/images\/.+\.png$/);
    expect(foundRes.body.report.secretDetails).toBeUndefined();
    expect(foundRes.body.report.reporterContact).toBeUndefined();
    expect(foundRes.body.report.aiAnalysis.hiddenVerificationHints).toBeUndefined();

    // Verify stored image streams back safely
    const imageRes = await request(app).get(foundRes.body.report.imageUrl);
    expect(imageRes.status).toBe(200);
    expect(imageRes.headers['content-type']).toMatch(/image\/png/);
    expect(imageRes.headers['x-content-type-options']).toBe('nosniff');

    // 2. Submit matching Lost report
    const lostRes = await request(app)
      .post('/api/reports')
      .send({
        kind: 'lost',
        title: 'Lost Navy Blue Wildcraft Backpack',
        description: 'Lost my blue Wildcraft laptop backpack near desk 12 in the innovation lab.',
        category: 'bag_backpack',
        locationZone: 'innovation-lab',
        locationDetail: 'Desk 12 area',
        occurredAt: '2026-12-10T10:45:00.000Z',
        reporterName: 'Meera Student',
        reporterContact: 'meera@example.edu',
        secretDetails: 'Orange Rubik cube inside front pocket.'
      });

    expect(lostRes.status).toBe(201);
    expect(lostRes.body.newMatches.length).toBe(1);

    const match = lostRes.body.newMatches[0];
    expect(match.score).toBeGreaterThanOrEqual(70);
    expect(match.status).toBe('verification_pending');
    expect(match.unlockedFinderContact).toBeNull();
    expect(match.questions.length).toBeGreaterThanOrEqual(1);

    // 3. Cannot recover before verification
    const prematureRecover = await request(app)
      .post(`/api/matches/${match.id}/recover`)
      .send({ handoffCode: 'NIAT-0000' });
    expect(prematureRecover.status).toBe(409);

    // 4. Wrong verification attempt fails & keeps contact locked
    const failedVerify = await request(app)
      .post(`/api/matches/${match.id}/verify`)
      .send({
        claimantName: 'Impostor',
        claimantContact: 'fake@example.edu',
        answers: match.questions.map((q: { id: string }) => ({
          questionId: q.id,
          answer: 'Yellow umbrella and apple laptop'
        })),
        additionalProof: ''
      });

    expect(failedVerify.status).toBe(200);
    expect(failedVerify.body.match.status).toBe('rejected');
    expect(failedVerify.body.match.unlockedFinderContact).toBeNull();
    expect(failedVerify.body.match.handoffCode).toBeNull();

    // 5. Genuine owner submits accurate private details -> verified + handoff unlocked
    const verifiedRes = await request(app)
      .post(`/api/matches/${match.id}/verify`)
      .send({
        claimantName: 'Meera Student',
        claimantContact: 'meera@example.edu',
        answers: match.questions.map((q: { id: string }, idx: number) => ({
          questionId: q.id,
          answer:
            idx === 0
              ? 'It has an orange Rubik cube and a silver Dell charger in the front pocket'
              : 'Navy blue Wildcraft backpack'
        })),
        additionalProof: 'Left it near desk 12 before 11 AM'
      });

    expect(verifiedRes.status).toBe(200);
    expect(verifiedRes.body.match.status).toBe('verified');
    expect(verifiedRes.body.match.handoffCode).toMatch(/^NIAT-[A-F0-9]{4}$/);
    expect(verifiedRes.body.match.unlockedFinderContact).toBe('kiran-private@example.edu');

    // 6. Wrong handoff code is denied
    const wrongCode = await request(app)
      .post(`/api/matches/${match.id}/recover`)
      .send({ handoffCode: 'NIAT-0000' });
    expect(wrongCode.status).toBe(403);

    // 7. Valid handoff code completes recovery
    const recovered = await request(app)
      .post(`/api/matches/${match.id}/recover`)
      .send({ handoffCode: verifiedRes.body.match.handoffCode });
    expect(recovered.status).toBe(200);
    expect(recovered.body.match.status).toBe('recovered');

    // 8. Notifications generated across lifecycle
    const notifRes = await request(app).get('/api/notifications');
    expect(notifRes.status).toBe(200);
    expect(notifRes.body.notifications.length).toBeGreaterThanOrEqual(4);
  });
});
