import { computeLocationProximity } from '../shared/locations.js';
import type {
  ItemReport,
  MatchBand,
  MatchExplanation,
  ScoreBreakdown
} from '../shared/types.js';
import { extractTokens, type GeminiDetectiveService } from './gemini.js';

export const MATCH_WEIGHTS = {
  visualAttributes: 0.3,
  description: 0.25,
  category: 0.15,
  colorAndBrand: 0.1,
  locationProximity: 0.1,
  dateTimeProximity: 0.1
} as const;

export function classifyMatchBand(score: number): MatchBand {
  if (score >= 85) return 'strong_potential_match';
  if (score >= 65) return 'possible_match';
  return 'low_confidence_match';
}

function jaccardSimilarity(tokensA: string[], tokensB: string[]): {
  score: number;
  shared: string[];
} {
  const setA = new Set(tokensA);
  const setB = new Set(tokensB);
  if (setA.size === 0 || setB.size === 0) {
    return { score: 0, shared: [] };
  }
  const shared: string[] = [];
  for (const token of setA) {
    if (setB.has(token)) shared.push(token);
  }
  const unionSize = new Set([...setA, ...setB]).size || 1;
  return {
    score: Math.min(1, shared.length / Math.max(1, Math.min(setA.size, setB.size) * 0.65) * 0.6 + (shared.length / unionSize) * 0.6),
    shared
  };
}

export function computeDateTimeProximity(lostOccurredAt: string, foundOccurredAt: string): number {
  const lostTime = Date.parse(lostOccurredAt);
  const foundTime = Date.parse(foundOccurredAt);
  if (Number.isNaN(lostTime) || Number.isNaN(foundTime)) {
    return 0.4;
  }

  const diffHours = (foundTime - lostTime) / (1000 * 60 * 60);
  if (diffHours < -0.5) {
    return Math.max(0.05, Number((0.3 / (1 + Math.abs(diffHours))).toFixed(3)));
  }

  const absHours = Math.max(0, diffHours);
  if (absHours <= 2) return 1.0;
  if (absHours <= 12) return 0.88;
  if (absHours <= 48) return 0.72;
  if (absHours <= 168) return 0.5;
  return 0.25;
}

export function computeCategoryMatch(lost: ItemReport, found: ItemReport): number {
  if (lost.category === found.category) return 1.0;
  if (
    (lost.aiAnalysis.detectedCategory &&
      lost.aiAnalysis.detectedCategory === found.category) ||
    (found.aiAnalysis.detectedCategory &&
      found.aiAnalysis.detectedCategory === lost.category)
  ) {
    return 0.8;
  }
  return 0.1;
}

function computeColorAndBrandMatch(lost: ItemReport, found: ItemReport): {
  score: number | null;
  shared: string[];
  differences: string[];
  missing: string[];
} {
  const shared: string[] = [];
  const differences: string[] = [];
  const missing: string[] = [];

  const lostColors = extractTokens(`${lost.color} ${lost.aiAnalysis.visibleColors.join(' ')}`);
  const foundColors = extractTokens(`${found.color} ${found.aiAnalysis.visibleColors.join(' ')}`);
  const colorSim = jaccardSimilarity(lostColors, foundColors);

  if (colorSim.shared.length > 0) {
    shared.push(`Matching color cues: ${colorSim.shared.join(', ')}`);
  } else if (lostColors.length > 0 && foundColors.length > 0) {
    differences.push(`Reported color differs ("${lost.color}" vs "${found.color}").`);
  } else {
    missing.push('Color attribute missing on one or both reports.');
  }

  const lostBrand = (lost.brand || lost.aiAnalysis.brandOrModel || '').trim().toLowerCase();
  const foundBrand = (found.brand || found.aiAnalysis.brandOrModel || '').trim().toLowerCase();

  let brandScore: number | null = null;
  if (lostBrand && foundBrand) {
    if (lostBrand === foundBrand || lostBrand.includes(foundBrand) || foundBrand.includes(lostBrand)) {
      brandScore = 1;
      shared.push(`Matching brand: ${lost.brand || found.brand}`);
    } else {
      brandScore = 0;
      differences.push(`Brand differs ("${lostBrand}" vs "${foundBrand}").`);
    }
  } else {
    missing.push('Brand/model was not specified on one or both reports.');
  }

  if (lostColors.length === 0 && foundColors.length === 0 && brandScore === null) {
    return { score: null, shared, differences, missing };
  }

  const score =
    brandScore !== null
      ? colorSim.score * 0.5 + brandScore * 0.5
      : colorSim.score;

  return { score, shared, differences, missing };
}

function computeVisualAttributeMatch(lost: ItemReport, found: ItemReport): {
  score: number | null;
  shared: string[];
  missing: string[];
} {
  const missing: string[] = [];
  const lostVisualTokens = extractTokens(
    [
      lost.aiAnalysis.likelyObject ?? '',
      ...lost.aiAnalysis.visibleColors,
      ...lost.aiAnalysis.distinguishingFeatures,
      lost.color,
      lost.brand
    ].join(' ')
  );
  const foundVisualTokens = extractTokens(
    [
      found.aiAnalysis.likelyObject ?? '',
      ...found.aiAnalysis.visibleColors,
      ...found.aiAnalysis.distinguishingFeatures,
      found.color,
      found.brand
    ].join(' ')
  );

  if (lost.aiAnalysis.status !== 'analyzed' || found.aiAnalysis.status !== 'analyzed') {
    missing.push(
      'Attribute-based matching used because Gemini image analysis was unavailable or no image was provided on at least one report.'
    );
  }

  if (lostVisualTokens.length === 0 || foundVisualTokens.length === 0) {
    return { score: null, shared: [], missing };
  }

  const sim = jaccardSimilarity(lostVisualTokens, foundVisualTokens);
  return {
    score: sim.score,
    shared: sim.shared.length > 0 ? [`Visual/attribute overlap: ${sim.shared.slice(0, 5).join(', ')}`] : [],
    missing
  };
}

export async function evaluateCandidatePair(
  lostItem: ItemReport,
  foundItem: ItemReport,
  detective: GeminiDetectiveService
): Promise<{
  score: number;
  band: MatchBand;
  scoreBreakdown: ScoreBreakdown;
  explanation: MatchExplanation;
}> {
  const visual = computeVisualAttributeMatch(lostItem, foundItem);
  const descSim = jaccardSimilarity(
    extractTokens(`${lostItem.title} ${lostItem.description}`),
    extractTokens(`${foundItem.title} ${foundItem.description}`)
  );
  const categoryScore = computeCategoryMatch(lostItem, foundItem);
  const colorBrand = computeColorAndBrandMatch(lostItem, foundItem);
  const locationScore = computeLocationProximity(lostItem.locationZone, foundItem.locationZone);
  const dateTimeScore = computeDateTimeProximity(lostItem.occurredAt, foundItem.occurredAt);

  // Normalize weights dynamically when optional signals (e.g. visual attributes or color/brand) are missing
  const weightedComponents: Array<{ value: number; weight: number }> = [
    { value: descSim.score, weight: MATCH_WEIGHTS.description },
    { value: categoryScore, weight: MATCH_WEIGHTS.category },
    { value: locationScore, weight: MATCH_WEIGHTS.locationProximity },
    { value: dateTimeScore, weight: MATCH_WEIGHTS.dateTimeProximity }
  ];
  if (visual.score !== null) {
    weightedComponents.push({ value: visual.score, weight: MATCH_WEIGHTS.visualAttributes });
  }
  if (colorBrand.score !== null) {
    weightedComponents.push({ value: colorBrand.score, weight: MATCH_WEIGHTS.colorAndBrand });
  }

  const totalActiveWeight = weightedComponents.reduce((sum, item) => sum + item.weight, 0) || 1;
  const normalizedScore =
    weightedComponents.reduce((sum, item) => sum + item.value * item.weight, 0) /
    totalActiveWeight;
  const score = Math.round(normalizedScore * 100);
  const band = classifyMatchBand(score);

  const scoreBreakdown: ScoreBreakdown = {
    visualAttributes: Math.round((visual.score ?? 0) * 100),
    description: Math.round(descSim.score * 100),
    category: Math.round(categoryScore * 100),
    colorAndBrand: Math.round((colorBrand.score ?? 0) * 100),
    locationProximity: Math.round(locationScore * 100),
    dateTimeProximity: Math.round(dateTimeScore * 100)
  };

  const similarCharacteristics: string[] = [
    ...visual.shared,
    ...colorBrand.shared
  ];
  if (descSim.shared.length > 0) {
    similarCharacteristics.push(`Shared description terms: ${descSim.shared.slice(0, 6).join(', ')}`);
  }
  if (categoryScore >= 0.8) {
    similarCharacteristics.push(`Category alignment (${lostItem.category.replace('_', ' ')})`);
  }
  if (locationScore >= 0.75) {
    similarCharacteristics.push(`Close campus proximity (${scoreBreakdown.locationProximity}%)`);
  }

  const differences = [...colorBrand.differences];
  if (categoryScore < 0.5) {
    differences.push(
      `Category differs (${lostItem.category.replace('_', ' ')} vs ${foundItem.category.replace('_', ' ')}).`
    );
  }
  if (dateTimeScore < 0.35) {
    differences.push('Reported timestamps are far apart or out of expected lost-then-found order.');
  }

  const missingInformation = [...visual.missing, ...colorBrand.missing];
  let summary = `Attribute-based match scored ${score}/100 (${band.replace(/_/g, ' ')}).`;
  if (score >= 45) {
    const aiReasoning = await detective.explainAttributeMatch(lostItem, foundItem, score);
    if (aiReasoning) {
      summary = aiReasoning.summary;
      for (const diff of aiReasoning.differences) {
        if (!differences.includes(diff)) differences.push(diff);
      }
    }
  }

  return {
    score,
    band,
    scoreBreakdown,
    explanation: {
      summary,
      matchingMethod: 'attribute_based',
      band,
      similarCharacteristics,
      differences,
      missingInformation,
      confidenceLimitations:
        'Attribute-based matching suggests potential candidates only; it does not prove ownership. Private verification and administrator approval are required.'
    }
  };
}
