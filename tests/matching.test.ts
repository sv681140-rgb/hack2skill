import { describe, expect, it } from 'vitest';
import { computeLocationProximity } from '../shared/locations.js';
import { computeCategoryScore, computeTemporalScore, evaluateCandidatePair } from '../server/matching.js';
import { createGeminiDetectiveService } from '../server/gemini.js';
import { detectImageMimeFromBytes, sanitizeText } from '../server/validation.js';
import type { ItemReport } from '../shared/types.js';

function makeReport(overrides: Partial<ItemReport>): ItemReport {
  return {
    id: 'rep-test',
    kind: 'lost',
    title: 'Test Item',
    description: 'Black leather wallet with silver zipper.',
    category: 'wallet_id',
    locationZone: 'innovation-lab',
    locationDetail: 'Table 3',
    occurredAt: '2026-12-10T10:00:00.000Z',
    reporterName: 'Tester',
    reporterContact: 'tester@example.edu',
    secretDetails: 'Red metro card inside.',
    imageUrl: null,
    imageMimeType: null,
    aiAnalysis: {
      detectedCategory: 'wallet_id',
      primaryColors: ['black', 'silver'],
      brandOrModel: null,
      distinguishingFeatures: [],
      conditionNotes: 'Good',
      summary: 'Black wallet',
      hiddenVerificationHints: ['Red metro card inside'],
      confidence: 0.85,
      source: 'heuristic'
    },
    status: 'open',
    createdAt: '2026-12-10T10:05:00.000Z',
    updatedAt: '2026-12-10T10:05:00.000Z',
    ...overrides
  };
}

describe('Spatial-Temporal & Semantic Matching Engine', () => {
  it('computes 1.0 proximity for identical campus zones and lower for distant zones', () => {
    expect(computeLocationProximity('main-auditorium', 'main-auditorium')).toBe(1);
    const nearby = computeLocationProximity('main-auditorium', 'seminar-rooms');
    const far = computeLocationProximity('main-auditorium', 'parking-gate');
    expect(nearby).toBeGreaterThan(far);
  });

  it('gives high temporal score when found shortly after lost, and penalizes found-before-lost', () => {
    const foundAfter = computeTemporalScore(
      '2026-12-10T10:00:00.000Z',
      '2026-12-10T10:45:00.000Z'
    );
    const foundLongBefore = computeTemporalScore(
      '2026-12-10T10:00:00.000Z',
      '2026-12-10T04:00:00.000Z'
    );
    expect(foundAfter).toBe(1);
    expect(foundLongBefore).toBeLessThan(0.15);
  });

  it('scores matching category, zone, and description higher than mismatched pairs', async () => {
    const detective = createGeminiDetectiveService({ apiKey: '', model: 'gemini-2.5-flash' });
    const lostWallet = makeReport({
      id: 'lost-1',
      kind: 'lost',
      title: 'Black Leather Wallet with Silver Zipper',
      description: 'Lost my black leather wallet near innovation lab desk 3.'
    });
    const matchingFoundWallet = makeReport({
      id: 'found-1',
      kind: 'found',
      title: 'Black Wallet with Silver Zip',
      description: 'Found black leather wallet on desk 3 in innovation lab.',
      occurredAt: '2026-12-10T10:30:00.000Z'
    });
    const unrelatedBottle = makeReport({
      id: 'found-2',
      kind: 'found',
      title: 'Green Plastic Water Bottle',
      description: 'Found green bottle in parking plaza.',
      category: 'water_bottle',
      locationZone: 'parking-gate',
      occurredAt: '2026-12-10T15:00:00.000Z',
      aiAnalysis: {
        detectedCategory: 'water_bottle',
        primaryColors: ['green'],
        brandOrModel: null,
        distinguishingFeatures: [],
        conditionNotes: 'Good',
        summary: 'Green bottle',
        hiddenVerificationHints: [],
        confidence: 0.8,
        source: 'heuristic'
      }
    });

    const strong = await evaluateCandidatePair(lostWallet, matchingFoundWallet, detective);
    const weak = await evaluateCandidatePair(lostWallet, unrelatedBottle, detective);

    expect(strong.score).toBeGreaterThanOrEqual(70);
    expect(weak.score).toBeLessThan(35);
    expect(computeCategoryScore(lostWallet, matchingFoundWallet)).toBe(1);
  });
});

describe('Security & Input Validation', () => {
  it('validates real image magic bytes and rejects forged payloads', () => {
    const pngHeader = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
    const jpegHeader = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0]);
    const fakeScript = Buffer.from('<script>alert(1)</script>');

    expect(detectImageMimeFromBytes(pngHeader)).toBe('image/png');
    expect(detectImageMimeFromBytes(jpegHeader)).toBe('image/jpeg');
    expect(detectImageMimeFromBytes(fakeScript)).toBeNull();
  });

  it('strips dangerous control characters while preserving readable text', () => {
    expect(sanitizeText('  Blue\u0000 Backpack\u0007  ')).toBe('Blue Backpack');
  });
});
