import { describe, expect, it } from 'vitest';
import { computeLocationProximity } from '../shared/locations.js';
import { createGeminiDetectiveService } from '../server/gemini.js';
import {
  classifyMatchBand,
  computeCategoryMatch,
  computeDateTimeProximity,
  evaluateCandidatePair
} from '../server/matching.js';
import { detectImageMimeFromBytes, sanitizeText } from '../server/validation.js';
import type { ItemReport } from '../shared/types.js';

function makeReport(overrides: Partial<ItemReport>): ItemReport {
  return {
    id: 'rep-test',
    ownerUserId: 'user-1',
    kind: 'lost',
    title: 'Test Item',
    description: 'Black leather wallet with silver zipper.',
    category: 'wallets',
    color: 'Black',
    brand: 'Wildcraft',
    locationZone: 'innovation-lab',
    locationDetail: 'Table 3',
    occurredAt: '2026-12-10T10:00:00.000Z',
    contactPreference: 'in_app',
    reporterName: 'Tester',
    reporterContact: 'tester@example.edu',
    secretDetails: 'Red metro card inside.',
    imageUrl: null,
    imageMimeType: null,
    aiAnalysis: {
      status: 'unavailable',
      provider: 'none',
      likelyObject: null,
      detectedCategory: null,
      visibleColors: [],
      brandOrModel: null,
      distinguishingFeatures: [],
      confidenceLevel: 'none',
      confidenceScore: 0,
      summary: 'Manual report',
      hiddenVerificationHints: ['Red metro card inside']
    },
    status: 'open',
    isDemo: false,
    createdAt: '2026-12-10T10:05:00.000Z',
    updatedAt: '2026-12-10T10:05:00.000Z',
    ...overrides
  };
}

describe('Attribute-Based Matching Engine & Bands', () => {
  it('classifies score bands accurately', () => {
    expect(classifyMatchBand(90)).toBe('strong_potential_match');
    expect(classifyMatchBand(85)).toBe('strong_potential_match');
    expect(classifyMatchBand(72)).toBe('possible_match');
    expect(classifyMatchBand(64)).toBe('low_confidence_match');
  });

  it('computes proximity and timeline plausibility accurately', () => {
    expect(computeLocationProximity('main-auditorium', 'main-auditorium')).toBe(1);
    expect(computeLocationProximity('main-auditorium', 'seminar-rooms')).toBeGreaterThan(
      computeLocationProximity('main-auditorium', 'parking-gate')
    );

    expect(
      computeDateTimeProximity('2026-12-10T10:00:00.000Z', '2026-12-10T10:45:00.000Z')
    ).toBe(1);
    expect(
      computeDateTimeProximity('2026-12-10T10:00:00.000Z', '2026-12-10T04:00:00.000Z')
    ).toBeLessThan(0.15);
  });

  it('scores strong matches high and states attribute-based limitations', async () => {
    const detective = createGeminiDetectiveService({ apiKey: '', model: 'gemini-2.5-flash' });
    const lostWallet = makeReport({
      id: 'lost-1',
      kind: 'lost',
      title: 'Black Leather Wallet with Silver Zipper',
      description: 'Lost my black leather Wildcraft wallet near innovation lab desk 3.'
    });
    const foundWallet = makeReport({
      id: 'found-1',
      kind: 'found',
      title: 'Black Wildcraft Leather Wallet',
      description: 'Found black leather Wildcraft wallet with silver zipper on desk 3.',
      occurredAt: '2026-12-10T10:30:00.000Z'
    });
    const unrelatedKey = makeReport({
      id: 'found-2',
      kind: 'found',
      title: 'Brass Hostel Room Key',
      description: 'Found single brass key at main parking gate.',
      category: 'keys',
      color: 'Gold',
      brand: '',
      locationZone: 'parking-gate',
      occurredAt: '2026-12-10T16:00:00.000Z'
    });

    const strong = await evaluateCandidatePair(lostWallet, foundWallet, detective);
    const weak = await evaluateCandidatePair(lostWallet, unrelatedKey, detective);

    expect(strong.score).toBeGreaterThanOrEqual(80);
    expect(strong.explanation.matchingMethod).toBe('attribute_based');
    expect(strong.explanation.confidenceLimitations).toMatch(/does not prove ownership/i);
    expect(weak.score).toBeLessThan(40);
    expect(computeCategoryMatch(lostWallet, foundWallet)).toBe(1);
  });
});

describe('Security & Upload Validation', () => {
  it('validates image magic bytes and rejects forged scripts', () => {
    const pngHeader = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
    const fakeScript = Buffer.from('<script>alert(1)</script>');

    expect(detectImageMimeFromBytes(pngHeader)).toBe('image/png');
    expect(detectImageMimeFromBytes(fakeScript)).toBeNull();
  });

  it('strips control characters cleanly', () => {
    expect(sanitizeText('  Blue\u0000 Backpack\u0007  ')).toBe('Blue Backpack');
  });
});
