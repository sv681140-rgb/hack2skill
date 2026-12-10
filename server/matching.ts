import { computeLocationProximity } from '../shared/locations.js';
import type { ItemReport, ScoreBreakdown } from '../shared/types.js';
import type { GeminiDetectiveService } from './gemini.js';

/**
 * Computes temporal plausibility on a 0..1 scale.
 * An item found shortly after being lost scores highest; an item found hours before
 * the reported loss time is penalized unless within a 30-minute clock/memory tolerance.
 */
export function computeTemporalScore(lostOccurredAt: string, foundOccurredAt: string): number {
  const lostTime = Date.parse(lostOccurredAt);
  const foundTime = Date.parse(foundOccurredAt);
  if (Number.isNaN(lostTime) || Number.isNaN(foundTime)) {
    return 0.4;
  }

  const diffHours = (foundTime - lostTime) / (1000 * 60 * 60);

  // Found well before it was lost -> unlikely match
  if (diffHours < -0.5) {
    return Math.max(0.05, Number((0.35 / (1 + Math.abs(diffHours))).toFixed(3)));
  }

  const absHours = Math.max(0, diffHours);
  if (absHours <= 2) return 1.0;
  if (absHours <= 12) return 0.88;
  if (absHours <= 48) return 0.72;
  if (absHours <= 168) return 0.5;
  return 0.25;
}

export function computeCategoryScore(lost: ItemReport, found: ItemReport): number {
  if (lost.category === found.category) return 1.0;
  if (
    lost.aiAnalysis.detectedCategory === found.aiAnalysis.detectedCategory ||
    lost.aiAnalysis.detectedCategory === found.category ||
    lost.category === found.aiAnalysis.detectedCategory
  ) {
    return 0.8;
  }
  return 0.15;
}

export async function evaluateCandidatePair(
  lostItem: ItemReport,
  foundItem: ItemReport,
  detective: GeminiDetectiveService
): Promise<{
  score: number;
  scoreBreakdown: ScoreBreakdown;
  reasoning: string;
}> {
  const category = computeCategoryScore(lostItem, foundItem);
  const location = computeLocationProximity(lostItem.locationZone, foundItem.locationZone);
  const temporal = computeTemporalScore(lostItem.occurredAt, foundItem.occurredAt);
  const semantic = await detective.scoreSemanticMatch(lostItem, foundItem);

  const weighted =
    semantic.score * 0.48 + location * 0.22 + temporal * 0.18 + category * 0.12;
  const score = Math.round(weighted * 100);

  const scoreBreakdown: ScoreBreakdown = {
    visualSemantic: Math.round(semantic.score * 100),
    location: Math.round(location * 100),
    temporal: Math.round(temporal * 100),
    category: Math.round(category * 100)
  };

  const reasoning = [
    semantic.reasoning,
    `Location match: ${scoreBreakdown.location}%, timeline plausibility: ${scoreBreakdown.temporal}%.`
  ].join(' ');

  return { score, scoreBreakdown, reasoning };
}
