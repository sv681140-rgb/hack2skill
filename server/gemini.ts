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
  analyzeItem(input: {
    kind: 'lost' | 'found';
    title: string;
    description: string;
    category: ItemCategory;
    secretDetails: string;
    imageBuffer?: Buffer;
    imageMimeType?: string;
  }): Promise<AIImageAnalysis>;
  scoreSemanticMatch(lostItem: ItemReport, foundItem: ItemReport): Promise<{
    score: number;
    reasoning: string;
    source: 'gemini' | 'heuristic';
  }>;
  generateVerificationQuestions(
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

const COLOR_KEYWORDS = [
  'black',
  'white',
  'silver',
  'gray',
  'grey',
  'blue',
  'navy',
  'red',
  'green',
  'yellow',
  'gold',
  'brown',
  'pink',
  'purple',
  'orange',
  'matte',
  'transparent',
  'clear'
];

const BRAND_KEYWORDS = [
  'apple',
  'airpods',
  'iphone',
  'macbook',
  'samsung',
  'sony',
  'jbl',
  'boat',
  'dell',
  'hp',
  'lenovo',
  'asus',
  'logitech',
  'nike',
  'adidas',
  'puma',
  'wildcraft',
  'skybags',
  'american tourister',
  'milton',
  'cello',
  'hydro flask',
  'casio',
  'titan',
  'fastrack',
  'oneplus',
  'xiaomi',
  'realme',
  'google',
  'pixel'
];

export function extractTokens(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((token) => token.length >= 2);
}

function heuristicAnalyzeItem(input: {
  title: string;
  description: string;
  category: ItemCategory;
  secretDetails: string;
  hasImage: boolean;
}): AIImageAnalysis {
  const combined = `${input.title} ${input.description}`.toLowerCase();
  const primaryColors = COLOR_KEYWORDS.filter((color) => combined.includes(color)).slice(0, 4);
  const matchedBrands = BRAND_KEYWORDS.filter((brand) => combined.includes(brand));

  const featurePatterns = [
    /sticker[s]?/i,
    /scratch(es|ed)?/i,
    /keychain/i,
    /engraving|engraved/i,
    /case|pouch|cover/i,
    /zipper/i,
    /crack(ed)?/i,
    /tag|lanyard|strap/i,
    /initial[s]?|name/i,
    /dent(ed)?/i
  ];
  const distinguishingFeatures = featurePatterns
    .filter((pattern) => pattern.test(combined))
    .map((pattern) => {
      const match = combined.match(pattern);
      return match ? `Mentioned detail: ${match[0]}` : '';
    })
    .filter(Boolean);

  if (input.hasImage && distinguishingFeatures.length === 0) {
    distinguishingFeatures.push('Photo evidence attached for visual verification');
  }

  const hiddenVerificationHints: string[] = [];
  if (input.secretDetails.trim()) {
    hiddenVerificationHints.push(input.secretDetails.trim());
  }
  if (matchedBrands.length > 0) {
    hiddenVerificationHints.push(`Brand/model clue: ${matchedBrands.join(', ')}`);
  }

  return {
    detectedCategory: input.category,
    primaryColors: primaryColors.length > 0 ? primaryColors : ['unspecified'],
    brandOrModel: matchedBrands[0] ? matchedBrands[0].toUpperCase() : null,
    distinguishingFeatures,
    conditionNotes: combined.includes('scratch') || combined.includes('crack')
      ? 'Shows minor wear or surface marks'
      : 'Standard reported condition',
    summary: `${input.title} (${primaryColors.join(', ') || 'neutral tones'})`,
    hiddenVerificationHints,
    confidence: input.hasImage ? 0.78 : 0.7,
    source: 'heuristic'
  };
}

export function computeHeuristicSemanticScore(lostItem: ItemReport, foundItem: ItemReport): {
  score: number;
  reasoning: string;
} {
  const lostTokens = new Set(
    extractTokens(
      `${lostItem.title} ${lostItem.description} ${lostItem.aiAnalysis.primaryColors.join(' ')} ${
        lostItem.aiAnalysis.brandOrModel ?? ''
      }`
    )
  );
  const foundTokens = new Set(
    extractTokens(
      `${foundItem.title} ${foundItem.description} ${foundItem.aiAnalysis.primaryColors.join(' ')} ${
        foundItem.aiAnalysis.brandOrModel ?? ''
      }`
    )
  );

  let overlapCount = 0;
  const sharedTerms: string[] = [];
  for (const token of lostTokens) {
    if (foundTokens.has(token)) {
      overlapCount += 1;
      if (sharedTerms.length < 6) {
        sharedTerms.push(token);
      }
    }
  }

  const unionSize = new Set([...lostTokens, ...foundTokens]).size || 1;
  const jaccard = overlapCount / unionSize;

  const lostColors = new Set(lostItem.aiAnalysis.primaryColors.filter((c) => c !== 'unspecified'));
  const foundColors = new Set(foundItem.aiAnalysis.primaryColors.filter((c) => c !== 'unspecified'));
  let colorBonus = 0;
  for (const color of lostColors) {
    if (foundColors.has(color)) colorBonus = 0.18;
  }

  const brandBonus =
    lostItem.aiAnalysis.brandOrModel &&
    foundItem.aiAnalysis.brandOrModel &&
    lostItem.aiAnalysis.brandOrModel.toLowerCase() === foundItem.aiAnalysis.brandOrModel.toLowerCase()
      ? 0.2
      : 0;

  const score = Math.min(1, Number((jaccard * 1.45 + colorBonus + brandBonus).toFixed(3)));
  const reasoning =
    sharedTerms.length > 0
      ? `Shared descriptive and visual markers (${sharedTerms.join(', ')})${
          brandBonus > 0 ? ` and matching brand (${lostItem.aiAnalysis.brandOrModel})` : ''
        }.`
      : 'Low lexical/attribute overlap between item descriptions.';

  return { score, reasoning };
}

function buildFallbackQuestions(foundItem: ItemReport): VerificationQuestion[] {
  const questions: VerificationQuestion[] = [
    {
      id: 'q-distinguishing',
      prompt: `Describe any unique mark, sticker, scratch, contents, or custom accessory on this ${foundItem.category.replace(
        '_',
        ' '
      )} that is not obvious at a glance.`,
      hintTopic: 'distinguishing_mark'
    },
    {
      id: 'q-brand-color',
      prompt: 'Confirm the exact brand, model, or specific interior/exterior color details.',
      hintTopic: 'brand_and_color'
    },
    {
      id: 'q-context',
      prompt: 'Roughly where and when did you last have this item before it went missing?',
      hintTopic: 'loss_context'
    }
  ];
  return questions;
}

function heuristicEvaluateClaim(input: {
  lostItem: ItemReport;
  foundItem: ItemReport;
  answers: Array<{ questionId: string; answer: string }>;
  additionalProof: string;
}): VerificationEvaluation {
  const truthCorpus = [
    input.foundItem.secretDetails,
    ...input.foundItem.aiAnalysis.hiddenVerificationHints,
    ...input.foundItem.aiAnalysis.distinguishingFeatures,
    input.foundItem.aiAnalysis.brandOrModel ?? '',
    ...input.foundItem.aiAnalysis.primaryColors,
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
    'details',
    'mention',
    'mentioned'
  ]);

  const secretTokens = extractTokens(input.foundItem.secretDetails).filter((t) => !stopWords.has(t));
  const truthTokens = new Set(extractTokens(truthCorpus).filter((t) => !stopWords.has(t)));

  const claimantCorpus = [
    ...input.answers.map((a) => a.answer),
    input.additionalProof
  ]
    .join(' ')
    .toLowerCase();
  const claimantTokens = new Set(extractTokens(claimantCorpus).filter((t) => !stopWords.has(t)));

  const matchedClues: string[] = [];
  for (const token of claimantTokens) {
    if (truthTokens.has(token) && !matchedClues.includes(token)) {
      matchedClues.push(token);
    }
  }

  let secretMatchCount = 0;
  for (const token of secretTokens) {
    if (claimantTokens.has(token)) {
      secretMatchCount += 1;
    }
  }

  const secretRatio = secretTokens.length > 0 ? secretMatchCount / secretTokens.length : 1;
  const generalScore = Math.min(1, matchedClues.length / 4);
  const confidence = Number(
    (secretTokens.length > 0 ? secretRatio * 0.65 + generalScore * 0.35 : generalScore).toFixed(2)
  );
  const verified =
    secretTokens.length > 0
      ? secretMatchCount >= 1 && confidence >= 0.45
      : matchedClues.length >= 2 && confidence >= 0.45;

  return {
    verified,
    confidence,
    reasoning: verified
      ? `Claimant provided matching ownership clues (${matchedClues.slice(0, 5).join(', ')}).`
      : 'Claimant answers did not sufficiently match the private verification clues on file.',
    matchedClues: matchedClues.slice(0, 6),
    evaluatedBy: 'heuristic',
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

    async analyzeItem(input) {
      const fallback = heuristicAnalyzeItem({
        title: input.title,
        description: input.description,
        category: input.category,
        secretDetails: input.secretDetails,
        hasImage: Boolean(input.imageBuffer)
      });

      if (!client) {
        return fallback;
      }

      try {
        const parts: Array<
          | { text: string }
          | { inlineData: { data: string; mimeType: string } }
        > = [
          {
            text: [
              `You are the Intake & Vision Detective for a campus Lost & Found system.`,
              `Analyze this ${input.kind.toUpperCase()} item report.`,
              `Title: ${input.title}`,
              `User Category: ${input.category}`,
              `Description: ${input.description}`,
              input.secretDetails
                ? `Private finder/owner note (keep in hiddenVerificationHints only, do not leak publicly): ${input.secretDetails}`
                : 'No extra private note provided.',
              `Return accurate structured JSON describing the item visually and textually.`
            ].join('\n')
          }
        ];

        if (input.imageBuffer && input.imageMimeType) {
          parts.push({
            inlineData: {
              data: input.imageBuffer.toString('base64'),
              mimeType: input.imageMimeType
            }
          });
        }

        const response = await client.models.generateContent({
          model: options.model,
          contents: parts,
          config: {
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                detectedCategory: { type: Type.STRING },
                primaryColors: { type: Type.ARRAY, items: { type: Type.STRING } },
                brandOrModel: { type: Type.STRING, nullable: true },
                distinguishingFeatures: { type: Type.ARRAY, items: { type: Type.STRING } },
                conditionNotes: { type: Type.STRING },
                summary: { type: Type.STRING },
                hiddenVerificationHints: { type: Type.ARRAY, items: { type: Type.STRING } },
                confidence: { type: Type.NUMBER }
              },
              required: [
                'detectedCategory',
                'primaryColors',
                'distinguishingFeatures',
                'conditionNotes',
                'summary',
                'hiddenVerificationHints',
                'confidence'
              ]
            }
          }
        });

        const raw = response.text;
        if (!raw) return fallback;
        const parsed = JSON.parse(raw) as Partial<AIImageAnalysis>;

        const detectedCategory = VALID_CATEGORIES.has(parsed.detectedCategory ?? '')
          ? (parsed.detectedCategory as ItemCategory)
          : input.category;

        return {
          detectedCategory,
          primaryColors: Array.isArray(parsed.primaryColors) && parsed.primaryColors.length > 0
            ? parsed.primaryColors.slice(0, 5)
            : fallback.primaryColors,
          brandOrModel: parsed.brandOrModel ?? fallback.brandOrModel,
          distinguishingFeatures: Array.isArray(parsed.distinguishingFeatures)
            ? parsed.distinguishingFeatures.slice(0, 6)
            : fallback.distinguishingFeatures,
          conditionNotes: parsed.conditionNotes || fallback.conditionNotes,
          summary: parsed.summary || fallback.summary,
          hiddenVerificationHints: Array.isArray(parsed.hiddenVerificationHints)
            ? parsed.hiddenVerificationHints.slice(0, 5)
            : fallback.hiddenVerificationHints,
          confidence:
            typeof parsed.confidence === 'number'
              ? Math.max(0, Math.min(1, parsed.confidence))
              : 0.85,
          source: 'gemini'
        };
      } catch {
        return fallback;
      }
    },

    async scoreSemanticMatch(lostItem, foundItem) {
      const heuristic = computeHeuristicSemanticScore(lostItem, foundItem);
      if (!client) {
        return { ...heuristic, source: 'heuristic' };
      }

      try {
        const response = await client.models.generateContent({
          model: options.model,
          contents: [
            {
              text: [
                'Compare this LOST item and FOUND item to determine if they are likely the same physical object.',
                `LOST: ${lostItem.title} | ${lostItem.description} | Colors: ${lostItem.aiAnalysis.primaryColors.join(
                  ', '
                )} | Brand: ${lostItem.aiAnalysis.brandOrModel ?? 'unknown'} | Features: ${lostItem.aiAnalysis.distinguishingFeatures.join(
                  '; '
                )}`,
                `FOUND: ${foundItem.title} | ${foundItem.description} | Colors: ${foundItem.aiAnalysis.primaryColors.join(
                  ', '
                )} | Brand: ${foundItem.aiAnalysis.brandOrModel ?? 'unknown'} | Features: ${foundItem.aiAnalysis.distinguishingFeatures.join(
                  '; '
                )}`,
                'Score visual/semantic match from 0.0 to 1.0 and explain concisely without revealing private clues.'
              ].join('\n')
            }
          ],
          config: {
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                score: { type: Type.NUMBER },
                reasoning: { type: Type.STRING }
              },
              required: ['score', 'reasoning']
            }
          }
        });

        const parsed = response.text ? (JSON.parse(response.text) as { score?: number; reasoning?: string }) : null;
        if (!parsed || typeof parsed.score !== 'number') {
          return { ...heuristic, source: 'heuristic' };
        }
        return {
          score: Math.max(0, Math.min(1, Number(parsed.score.toFixed(3)))),
          reasoning: parsed.reasoning || heuristic.reasoning,
          source: 'gemini'
        };
      } catch {
        return { ...heuristic, source: 'heuristic' };
      }
    },

    async generateVerificationQuestions(lostItem, foundItem) {
      const fallback = buildFallbackQuestions(foundItem);
      if (!client) {
        return fallback;
      }

      try {
        const response = await client.models.generateContent({
          model: options.model,
          contents: [
            {
              text: [
                'Generate 3 concise ownership verification questions to ask the claimant of a lost item.',
                'CRITICAL: NEVER reveal the secret details or answers inside the questions.',
                `Lost Item Claim: ${lostItem.title} - ${lostItem.description}`,
                `Found Item Public Info: ${foundItem.title} - ${foundItem.description}`,
                `Private Found Item Clues (DO NOT LEAK): ${foundItem.secretDetails} | ${foundItem.aiAnalysis.hiddenVerificationHints.join(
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
                  id: { type: Type.STRING },
                  prompt: { type: Type.STRING },
                  hintTopic: { type: Type.STRING }
                },
                required: ['id', 'prompt', 'hintTopic']
              }
            }
          }
        });

        const parsed = response.text ? (JSON.parse(response.text) as VerificationQuestion[]) : null;
        if (!Array.isArray(parsed) || parsed.length === 0) {
          return fallback;
        }
        return parsed.slice(0, 3).map((q, idx) => ({
          id: q.id || `q-${idx + 1}`,
          prompt: q.prompt,
          hintTopic: q.hintTopic || 'ownership_detail'
        }));
      } catch {
        return fallback;
      }
    },

    async evaluateClaim(input) {
      const fallback = heuristicEvaluateClaim(input);
      if (!client) {
        return fallback;
      }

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
                'You are the Ownership Verification Detective.',
                'Evaluate whether the claimant genuinely owns the found item based on the private ground truth.',
                `FOUND ITEM TITLE: ${input.foundItem.title}`,
                `FOUND ITEM DESCRIPTION: ${input.foundItem.description}`,
                `PRIVATE VERIFICATION GROUND TRUTH: ${input.foundItem.secretDetails} | ${input.foundItem.aiAnalysis.hiddenVerificationHints.join(
                  '; '
                )}`,
                `CLAIMANT ANSWERS:\n${qaPairs}`,
                `ADDITIONAL PROOF: ${input.additionalProof || 'None'}`,
                'Return verified=true only if specific details align convincingly.'
              ].join('\n')
            }
          ],
          config: {
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                verified: { type: Type.BOOLEAN },
                confidence: { type: Type.NUMBER },
                reasoning: { type: Type.STRING },
                matchedClues: { type: Type.ARRAY, items: { type: Type.STRING } }
              },
              required: ['verified', 'confidence', 'reasoning', 'matchedClues']
            }
          }
        });

        const parsed = response.text
          ? (JSON.parse(response.text) as Partial<VerificationEvaluation>)
          : null;
        if (!parsed || typeof parsed.verified !== 'boolean') {
          return fallback;
        }

        return {
          verified: parsed.verified,
          confidence:
            typeof parsed.confidence === 'number'
              ? Math.max(0, Math.min(1, Number(parsed.confidence.toFixed(2))))
              : fallback.confidence,
          reasoning: parsed.reasoning || fallback.reasoning,
          matchedClues: Array.isArray(parsed.matchedClues) ? parsed.matchedClues.slice(0, 6) : [],
          evaluatedBy: 'gemini',
          evaluatedAt: new Date().toISOString()
        };
      } catch {
        return fallback;
      }
    }
  };
}
