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

describe('Lost & Found Detective Full Auth, Multi-Agent & Admin Integration', () => {
  let tmpDir: string;
  let app: ReturnType<typeof createApp>['app'];

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'lfd-test-'));
    const config = loadConfig({
      dataDir: tmpDir,
      seedSampleData: false,
      geminiApiKey: '',
      gcsBucketName: '',
      sessionSecret: 'test-session-secret-value-123456',
      sessionSecretConfigured: true,
      adminBootstrapEmail: 'admin@college.edu',
      adminBootstrapPassword: 'AdminStrongPassword!99'
    });
    app = createApp({ config }).app;
  });

  afterEach(async () => {
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  it('requires authentication on protected endpoints and enforces student vs admin roles', async () => {
    const health = await request(app).get('/api/health');
    expect(health.status).toBe(200);
    expect(health.body.geminiConfigured).toBe(false);

    // Unauthenticated access to reports must be rejected
    const unauthReports = await request(app).get('/api/reports');
    expect(unauthReports.status).toBe(401);

    // Unconfigured OTP returns 503 with clear setup hint (never fake OTP)
    const unconfiguredOtp = await request(app).post('/api/auth/otp/request').send({
      channel: 'sms',
      target: '+919876543210',
      purpose: 'password_reset'
    });
    expect(unconfiguredOtp.status).toBe(503);
    expect(unconfiguredOtp.body.providerConfigured).toBe(false);

    // Register student (even if role='admin' is injected, server forces role='student')
    const studentAgent = request.agent(app);
    const reg = await studentAgent.post('/api/auth/register').send({
      fullName: 'Meera Student',
      collegeEmail: 'meera@college.edu',
      studentId: 'NIAT2026-01',
      mobileNumber: '+91 9876543210',
      password: 'Password123!',
      confirmPassword: 'Password123!',
      role: 'admin'
    });
    expect(reg.status).toBe(201);
    expect(reg.body.user.role).toBe('student');

    // Student cannot access admin routes
    const adminOverviewAsStudent = await studentAgent.get('/api/admin/overview');
    expect(adminOverviewAsStudent.status).toBe(403);
  });

  it('runs complete lost -> found -> claim -> admin approval -> recovery lifecycle', async () => {
    const finderAgent = request.agent(app);
    await finderAgent.post('/api/auth/register').send({
      fullName: 'Kiran Finder',
      collegeEmail: 'kiran@college.edu',
      studentId: 'NIAT2026-02',
      mobileNumber: '+91 9876543211',
      password: 'Password123!',
      confirmPassword: 'Password123!'
    });

    // Reject forged upload
    const badUpload = await finderAgent
      .post('/api/reports')
      .field('kind', 'found')
      .field('title', 'Bad File Test')
      .field('category', 'bags')
      .field('color', 'Blue')
      .field('description', 'Testing forged non-image upload rejection.')
      .field('locationZone', 'innovation-lab')
      .field('locationDetail', 'Desk 12')
      .field('occurredAt', '2026-12-10T11:30:00.000Z')
      .attach('image', Buffer.from('<html>evil</html>'), {
        filename: 'evil.png',
        contentType: 'image/png'
      });
    expect(badUpload.status).toBe(400);

    // Valid Found report with PNG image & secretDetails
    const foundRes = await finderAgent
      .post('/api/reports')
      .field('kind', 'found')
      .field('title', 'Navy Blue Wildcraft Backpack')
      .field('category', 'bags')
      .field('color', 'Navy Blue')
      .field('brand', 'Wildcraft')
      .field('description', 'Found a navy blue Wildcraft laptop backpack near desk 12.')
      .field('locationZone', 'innovation-lab')
      .field('locationDetail', 'Desk 12 charging bay')
      .field('occurredAt', '2026-12-10T11:30:00.000Z')
      .field('contactPreference', 'email')
      .field('secretDetails', 'Orange Rubik cube and silver Dell charger inside front pocket.')
      .attach('image', TINY_PNG, { filename: 'bag.png', contentType: 'image/png' });

    expect(foundRes.status).toBe(201);
    expect(foundRes.body.report.secretDetails).toBeUndefined();
    expect(foundRes.body.report.reporterContact).toBeUndefined();
    expect(foundRes.body.report.aiAnalysis.status).toBe('unavailable');

    // Student reports Lost item -> auto-matches Found item
    const ownerAgent = request.agent(app);
    await ownerAgent.post('/api/auth/register').send({
      fullName: 'Meera Owner',
      collegeEmail: 'meera@college.edu',
      studentId: 'NIAT2026-03',
      mobileNumber: '+91 9876543212',
      password: 'Password123!',
      confirmPassword: 'Password123!'
    });

    const lostRes = await ownerAgent.post('/api/reports').send({
      kind: 'lost',
      title: 'Lost Navy Blue Wildcraft Backpack',
      category: 'bags',
      color: 'Navy Blue',
      brand: 'Wildcraft',
      description: 'Lost my navy blue Wildcraft laptop backpack near desk 12 in innovation lab.',
      locationZone: 'innovation-lab',
      locationDetail: 'Desk 12 area',
      occurredAt: '2026-12-10T10:45:00.000Z',
      contactPreference: 'in_app',
      secretDetails: 'Orange Rubik cube inside front pocket.'
    });

    expect(lostRes.status).toBe(201);
    expect(lostRes.body.newMatches.length).toBe(1);
    const match = lostRes.body.newMatches[0];
    expect(match.status).toBe('verification_pending');
    expect(match.unlockedFinderContact).toBeNull();

    // Student submits verification answers -> status becomes claim_submitted (NOT approved yet!)
    const claimRes = await ownerAgent
      .post(`/api/matches/${match.id}/verify`)
      .send({
        answers: match.questions.map((q: { id: string }, idx: number) => ({
          questionId: q.id,
          answer:
            idx === 1
              ? 'Orange Rubik cube and silver Dell charger inside front pocket'
              : 'Navy blue Wildcraft backpack'
        })),
        additionalProof: 'Left it at desk 12 around 10:45 AM'
      });

    expect(claimRes.status).toBe(200);
    expect(claimRes.body.match.status).toBe('claim_submitted');
    expect(claimRes.body.match.recovery).toBeNull();
    expect(claimRes.body.match.unlockedFinderContact).toBeNull();

    // Admin signs in, reviews claim & logs, and approves handover
    const adminAgent = request.agent(app);
    const adminLogin = await adminAgent.post('/api/auth/login').send({
      collegeEmail: 'admin@college.edu',
      password: 'AdminStrongPassword!99'
    });
    expect(adminLogin.status).toBe(200);
    expect(adminLogin.body.user.role).toBe('admin');

    const overviewRes = await adminAgent.get('/api/admin/overview');
    expect(overviewRes.status).toBe(200);
    expect(overviewRes.body.agentLogs.length).toBeGreaterThanOrEqual(3);

    const approveRes = await adminAgent
      .post(`/api/admin/matches/${match.id}/approve`)
      .send({ adminNotes: 'Verified Rubik cube clue against finder report.' });

    expect(approveRes.status).toBe(200);
    expect(approveRes.body.match.status).toBe('approved');
    expect(approveRes.body.match.recovery.handoffCode).toMatch(/^NIAT-[A-F0-9]{4}$/);
    expect(approveRes.body.match.unlockedFinderContact).toBe('kiran@college.edu');

    // Confirm recovery with handoff code
    const recoverRes = await ownerAgent
      .post(`/api/matches/${match.id}/recover`)
      .send({ handoffCode: approveRes.body.match.recovery.handoffCode });
    expect(recoverRes.status).toBe(200);
    expect(recoverRes.body.match.status).toBe('recovered');
  });
});
