import crypto from 'node:crypto';
import { GoogleGenAI, Type } from '@google/genai';
import { ITEM_CATEGORIES } from '../shared/locations.js';
import type {
  AIImageAnalysis,
  ItemCategory,
  ItemReport,
  VerificationEvaluation,
  VerificationQuestion
} from '../shared/types.js';

export interface GeminiDetectiveService {
  readonly isLiveEnabled: boolean;
  analyzeItemImage(input: {
    kind: 'lost' | 'found';
    title: string;
    description: string;
    category: ItemCategory;
    color: string;
    brand: string;
    secretDetails: string;
    imageBuffer?: Buffer;
    imageMimeType?: string;
  }): Promise<AIImageAnalysis>;
  explainAttributeMatch(
    lostItem: ItemReport,
    foundItem: ItemReport,
    preliminaryScore: number
  ): Promise<{ summary: string; differences: string[] } | null>;
  generateVerificationQuestions(
    matchId: string,
    lostItem: ItemReport,
    foundItem: ItemReport
  ): Promise<VerificationQuestion[]>;
  evaluateClaim(input: {
    lostItem: ItemReport;
    foundItem: ItemReport;
    questions: VerificationQuestion[];
    answers: Array<{ questionId: string; answer: string }>;
    additionalProof: string;
  }): Promise<VerificationEvaluation>;
}

const VALID_CATEGORIES = new Set<string>(ITEM_CATEGORIES.map((c) => c.value));

export function extractTokens(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((token) => token.length >= 2);
}

function buildUnavailableAnalysis(reason: string, secretDetails: string): AIImageAnalysis {
  return {
    status: 'unavailable',
    provider: 'none',
    likelyObject: null,
    detectedCategory: null,
    visibleColors: [],
    brandOrModel: null,
    distinguishingFeatures: [],
    confidenceLevel: 'none',
    confidenceScore: 0,
    summary: reason,
    hiddenVerificationHints: secretDetails.trim() ? [secretDetails.trim()] : []
  };
}

function buildFallbackQuestions(matchId: string, foundItem: ItemReport): VerificationQuestion[] {
  const now = new Date().toISOString();
  const categoryLabel = foundItem.category.replace('_', ' ');
  return [
    {
      id: `q-${crypto.randomUUID().slice(0, 6)}`,
      matchId,
      prompt: `Describe any unique scratch, sticker, engraving, or hidden mark on this ${categoryLabel}.`,
      hintTopic: 'distinguishing_mark',
      createdAt: now
    },
    {
      id: `q-${crypto.randomUUID().slice(0, 6)}`,
      matchId,
      prompt: 'Describe any contents inside, attached accessory, case, or strap.',
      hintTopic: 'accessory_or_contents',
      createdAt: now
    },
    {
      id: `q-${crypto.randomUUID().slice(0, 6)}`,
      matchId,
      prompt: 'Confirm the exact brand, model, or color shade if applicable.',
      hintTopic: 'brand_and_color',
      createdAt: now
    }
  ];
}

function deterministicEvaluateClaim(input: {
  lostItem: ItemReport;
  foundItem: ItemReport;
  answers: Array<{ questionId: string; answer: string }>;
  additionalProof: string;
}): VerificationEvaluation {
  const truthCorpus = [
    input.foundItem.secretDetails,
    ...input.foundItem.aiAnalysis.hiddenVerificationHints,
    ...input.foundItem.aiAnalysis.distinguishingFeatures,
    input.foundItem.brand,
    input.foundItem.color,
    input.foundItem.description,
    input.foundItem.title
  ]
    .join(' ')
    .toLowerCase();

  const stopWords = new Set([
    'the',
    'and',
    'with',
    'from',
    'this',
    'that',
    'have',
    'item',
    'near',
    'found',
    'lost',
    'none',
    'unknown'
  ]);

  const secretTokens = extractTokens(input.foundItem.secretDetails).filter((t) => !stopWords.has(t));
  const truthTokens = new Set(extractTokens(truthCorpus).filter((t) => !stopWords.has(t)));

  const claimantCorpus = [...input.answers.map((a) => a.answer), input.additionalProof]
    .join(' ')
    .toLowerCase();
  const claimantTokens = new Set(extractTokens(claimantCorpus).filter((t) => !stopWords.has(t)));

  const matchedClues: string[] = [];
  for (const token of claimantTokens) {
    if (truthTokens.has(token) && !matchedClues.includes(token)) {
      matchedClues.push(token);
    }
  }

  let secretMatches = 0;
  for (const token of secretTokens) {
    if (claimantTokens.has(token)) {
      secretMatches += 1;
    }
  }

  const secretRatio = secretTokens.length > 0 ? secretMatches / secretTokens.length : 0.5;
  const generalScore = Math.min(1, matchedClues.length / 4);
  const confidence = Number(
    (secretTokens.length > 0 ? secretRatio * 0.65 + generalScore * 0.35 : generalScore).toFixed(2)
  );

  const flaggedConcerns: string[] = [];
  if (secretTokens.length > 0 && secretMatches === 0) {
    flaggedConcerns.push('Answers did not match private verification clues on file.');
  }
  if (matchedClues.length < 2) {
    flaggedConcerns.push('Very few specific item characteristics were corroborated.');
  }
  if (/password|otp|pin/i.test(claimantCorpus)) {
    flaggedConcerns.push('Claimant mentioned sensitive credential terms unexpectedly.');
  }

  let aiRecommendation: 'likely_owner' | 'uncertain' | 'suspicious' = 'uncertain';
  if (confidence >= 0.55 && flaggedConcerns.length === 0) {
    aiRecommendation = 'likely_owner';
  } else if (confidence < 0.25 || (secretTokens.length > 0 && secretMatches === 0)) {
    aiRecommendation = 'suspicious';
  }

  return {
    aiRecommendation,
    confidence,
    reasoning:
      aiRecommendation === 'likely_owner'
        ? `Deterministic check corroborated ${matchedClues.length} item clue(s) (${matchedClues
            .slice(0, 5)
            .join(', ')}). Awaiting administrator approval.`
        : `Deterministic check flagged this claim as ${aiRecommendation.replace(
            '_',
            ' '
          )}. Administrator review is required.`,
    matchedClues: matchedClues.slice(0, 6),
    flaggedConcerns,
    evaluatedBy: 'deterministic',
    evaluatedAt: new Date().toISOString()
  };
}

export function createGeminiDetectiveService(options: {
  apiKey: string;
  model: string;
}): GeminiDetectiveService {
  const apiKey = options.apiKey.trim();
  const isLiveEnabled = Boolean(apiKey && !apiKey.includes('your_gemini_api_key'));
  const client = isLiveEnabled ? new GoogleGenAI({ apiKey }) : null;

  return {
    isLiveEnabled,

    async analyzeItemImage(input) {
      if (!client) {
        return buildUnavailableAnalysis(
          'Gemini AI image analysis is unavailable (GEMINI_API_KEY is not configured on the server). Manual report details were saved.',
          input.secretDetails
        );
      }

      if (!input.imageBuffer || !input.imageMimeType) {
        return buildUnavailableAnalysis(
          'No image uploaded; Gemini image analysis was skipped. Manual attributes were saved.',
          input.secretDetails
        );
      }

      try {
        const response = await client.models.generateContent({
          model: options.model,
          contents: [
            {
              text: [
                'You are the Image Detective Agent for a campus Lost & Found system.',
                `Analyze ONLY what is visibly present in this image of a ${input.kind.toUpperCase()} item.`,
                'CRITICAL: Do NOT invent invisible details, serial numbers, or brands not clearly visible.',
                `User-supplied title: ${input.title}`,
                `User-supplied category: ${input.category}`,
                'Return structured JSON with likelyObject, detectedCategory, visibleColors, brandOrModel (null unless reasonably identifiable), distinguishingFeatures, confidenceLevel (high|medium|low), confidenceScore (0..1), summary, and hiddenVerificationHints.'
              ].join('\n')
            },
            {
              inlineData: {
                data: input.imageBuffer.toString('base64'),
                mimeType: input.imageMimeType
              }
            }
          ],
          config: {
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                likelyObject: { type: Type.STRING },
                detectedCategory: { type: Type.STRING },
                visibleColors: { type: Type.ARRAY, items: { type: Type.STRING } },
                brandOrModel: { type: Type.STRING, nullable: true },
                distinguishingFeatures: { type: Type.ARRAY, items: { type: Type.STRING } },
                confidenceLevel: { type: Type.STRING },
                confidenceScore: { type: Type.NUMBER },
                summary: { type: Type.STRING },
                hiddenVerificationHints: { type: Type.ARRAY, items: { type: Type.STRING } }
              },
              required: [
                'likelyObject',
                'detectedCategory',
                'visibleColors',
                'distinguishingFeatures',
                'confidenceLevel',
                'confidenceScore',
                'summary',
                'hiddenVerificationHints'
              ]
            }
          }
        });

        const raw = response.text;
        if (!raw) {
          return {
            ...buildUnavailableAnalysis(
              'Gemini returned an empty response. Manual report details were preserved.',
              input.secretDetails
            ),
            status: 'failed',
            errorMessage: 'Empty Gemini response'
          };
        }

        const parsed = JSON.parse(raw) as Partial<AIImageAnalysis>;
        const detectedCategory = VALID_CATEGORIES.has(parsed.detectedCategory ?? '')
          ? (parsed.detectedCategory as ItemCategory)
          : input.category;

        const level =
          parsed.confidenceLevel === 'high' ||
          parsed.confidenceLevel === 'medium' ||
          parsed.confidenceLevel === 'low'
            ? parsed.confidenceLevel
            : 'medium';

        const hints = Array.isArray(parsed.hiddenVerificationHints)
          ? parsed.hiddenVerificationHints.slice(0, 5)
          : [];
        if (input.secretDetails.trim()) {
          hints.unshift(input.secretDetails.trim());
        }

        return {
          status: 'analyzed',
          provider: 'gemini',
          likelyObject: parsed.likelyObject ?? input.title,
          detectedCategory,
          visibleColors: Array.isArray(parsed.visibleColors)
            ? parsed.visibleColors.slice(0, 5)
            : [],
          brandOrModel: parsed.brandOrModel ?? null,
          distinguishingFeatures: Array.isArray(parsed.distinguishingFeatures)
            ? parsed.distinguishingFeatures.slice(0, 6)
            : [],
          confidenceLevel: level,
          confidenceScore:
            typeof parsed.confidenceScore === 'number'
              ? Math.max(0, Math.min(1, Number(parsed.confidenceScore.toFixed(2))))
              : 0.75,
          summary: parsed.summary ?? `Gemini identified ${parsed.likelyObject ?? input.title}`,
          hiddenVerificationHints: hints
        };
      } catch (err) {
        return {
          ...buildUnavailableAnalysis(
            'Gemini AI image analysis failed; manual reporting was saved instead.',
            input.secretDetails
          ),
          status: 'failed',
          errorMessage: err instanceof Error ? err.message : 'Gemini API error'
        };
      }
    },

    async explainAttributeMatch(lostItem, foundItem, preliminaryScore) {
      if (!client) return null;

      try {
        const response = await client.models.generateContent({
          model: options.model,
          contents: [
            {
              text: [
                'You are the Match Detective Agent. Compare these two reports honestly using attribute-based reasoning.',
                'Never claim exact pixel/embedding similarity or guarantee ownership.',
                `Preliminary attribute match score: ${preliminaryScore}/100.`,
                `LOST: ${lostItem.title} | Category: ${lostItem.category} | Color: ${lostItem.color} | Brand: ${lostItem.brand || 'unspecified'} | Desc: ${lostItem.description}`,
                `FOUND: ${foundItem.title} | Category: ${foundItem.category} | Color: ${foundItem.color} | Brand: ${foundItem.brand || 'unspecified'} | Desc: ${foundItem.description}`,
                'Return concise JSON with summary and differences (array of short strings).'
              ].join('\n')
            }
          ],
          config: {
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                summary: { type: Type.STRING },
                differences: { type: Type.ARRAY, items: { type: Type.STRING } }
              },
              required: ['summary', 'differences']
            }
          }
        });
        const parsed = response.text
          ? (JSON.parse(response.text) as { summary?: string; differences?: string[] })
          : null;
        if (!parsed?.summary) return null;
        return {
          summary: parsed.summary,
          differences: Array.isArray(parsed.differences) ? parsed.differences.slice(0, 4) : []
        };
      } catch {
        return null;
      }
    },

    async generateVerificationQuestions(matchId, lostItem, foundItem) {
      const fallback = buildFallbackQuestions(matchId, foundItem);
      if (!client) return fallback;

      try {
        const response = await client.models.generateContent({
          model: options.model,
          contents: [
            {
              text: [
                'You are the Ownership Verification Agent.',
                'Generate 3 private ownership verification questions for a student claiming a found item.',
                'RULES: Never ask for passwords, OTPs, PINs, or sensitive PII. Never leak the hidden answers inside the questions.',
                `Lost Claim: ${lostItem.title} — ${lostItem.description}`,
                `Found Item: ${foundItem.title} — ${foundItem.description}`,
                `Private Found Hints (DO NOT LEAK): ${foundItem.secretDetails} | ${foundItem.aiAnalysis.hiddenVerificationHints.join(
                  '; '
                )}`
              ].join('\n')
            }
          ],
          config: {
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  prompt: { type: Type.STRING },
                  hintTopic: { type: Type.STRING }
                },
                required: ['prompt', 'hintTopic']
              }
            }
          }
        });

        const parsed = response.text
          ? (JSON.parse(response.text) as Array<{ prompt?: string; hintTopic?: string }>)
          : null;
        if (!Array.isArray(parsed) || parsed.length === 0) return fallback;

        const now = new Date().toISOString();
        return parsed
          .filter((q) => Boolean(q.prompt) && !/password|otp|pin/i.test(q.prompt ?? ''))
          .slice(0, 3)
          .map((q) => ({
            id: `q-${crypto.randomUUID().slice(0, 6)}`,
            matchId,
            prompt: q.prompt!,
            hintTopic: q.hintTopic || 'distinguishing_feature',
            createdAt: now
          }));
      } catch {
        return fallback;
      }
    },

    async evaluateClaim(input) {
      const fallback = deterministicEvaluateClaim(input);
      if (!client) return fallback;

      try {
        const qaPairs = input.questions
          .map((q) => {
            const ans = input.answers.find((a) => a.questionId === q.id)?.answer ?? '';
            return `Q: ${q.prompt}\nA: ${ans}`;
          })
          .join('\n\n');

        const response = await client.models.generateContent({
          model: options.model,
          contents: [
            {
              text: [
                'You are the Ownership Verification Agent assisting a campus administrator.',
                'Evaluate whether the claimant answers align with the private verification evidence.',
                'Remember: AI does NOT finalize approval; human administrator approval is required.',
                `FOUND ITEM: ${input.foundItem.title} | ${input.foundItem.description}`,
                `PRIVATE EVIDENCE: ${input.foundItem.secretDetails} | ${input.foundItem.aiAnalysis.hiddenVerificationHints.join(
                  '; '
                )}`,
                `CLAIMANT ANSWERS:\n${qaPairs}`,
                `ADDITIONAL PROOF: ${input.additionalProof || 'None'}`,
                'Return aiRecommendation ("likely_owner" | "uncertain" | "suspicious"), confidence (0..1), reasoning, matchedClues, and flaggedConcerns.'
              ].join('\n')
            }
          ],
          config: {
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                aiRecommendation: { type: Type.STRING },
                confidence: { type: Type.NUMBER },
                reasoning: { type: Type.STRING },
                matchedClues: { type: Type.ARRAY, items: { type: Type.STRING } },
                flaggedConcerns: { type: Type.ARRAY, items: { type: Type.STRING } }
              },
              required: [
                'aiRecommendation',
                'confidence',
                'reasoning',
                'matchedClues',
                'flaggedConcerns'
              ]
            }
          }
        });

        const parsed = response.text
          ? (JSON.parse(response.text) as Partial<VerificationEvaluation>)
          : null;
        if (!parsed || !parsed.reasoning) return fallback;

        const rec =
          parsed.aiRecommendation === 'likely_owner' ||
          parsed.aiRecommendation === 'uncertain' ||
          parsed.aiRecommendation === 'suspicious'
            ? parsed.aiRecommendation
            : 'uncertain';

        return {
          aiRecommendation: rec,
          confidence:
            typeof parsed.confidence === 'number'
              ? Math.max(0, Math.min(1, Number(parsed.confidence.toFixed(2))))
              : fallback.confidence,
          reasoning: parsed.reasoning,
          matchedClues: Array.isArray(parsed.matchedClues) ? parsed.matchedClues.slice(0, 6) : [],
          flaggedConcerns: Array.isArray(parsed.flaggedConcerns)
            ? parsed.flaggedConcerns.slice(0, 4)
            : [],
          evaluatedBy: 'gemini',
          evaluatedAt: new Date().toISOString()
        };
      } catch {
        return fallback;
      }
    }
  };
}
