export type ReportKind = 'lost' | 'found';

export type ItemCategory =
  | 'electronics'
  | 'wallet_id'
  | 'keys'
  | 'bag_backpack'
  | 'accessories'
  | 'books_notes'
  | 'water_bottle'
  | 'other';

export type ReportStatus =
  | 'open'
  | 'matched'
  | 'verification_pending'
  | 'verified'
  | 'recovered';

export type MatchStatus =
  | 'candidate'
  | 'verification_pending'
  | 'verified'
  | 'rejected'
  | 'recovered';

export interface CampusZone {
  id: string;
  name: string;
  building: string;
  coordinates: { x: number; y: number };
  handoffDesk: string;
}

export interface AIImageAnalysis {
  detectedCategory: ItemCategory;
  primaryColors: string[];
  brandOrModel: string | null;
  distinguishingFeatures: string[];
  conditionNotes: string;
  summary: string;
  /** Internal clues extracted from found items to quiz claimants; never sent publicly */
  hiddenVerificationHints: string[];
  confidence: number;
  source: 'gemini' | 'heuristic';
}

export interface ItemReport {
  id: string;
  kind: ReportKind;
  title: string;
  description: string;
  category: ItemCategory;
  locationZone: string;
  locationDetail: string;
  occurredAt: string;
  reporterName: string;
  reporterContact: string;
  /** Optional owner-only secret note or finder-observed private mark */
  secretDetails: string;
  imageUrl: string | null;
  imageMimeType: string | null;
  aiAnalysis: AIImageAnalysis;
  status: ReportStatus;
  createdAt: string;
  updatedAt: string;
}

export type PublicItemReport = Omit<ItemReport, 'secretDetails' | 'reporterContact' | 'aiAnalysis'> & {
  aiAnalysis: Omit<AIImageAnalysis, 'hiddenVerificationHints'>;
  hasSecretDetails: boolean;
};

export interface ScoreBreakdown {
  visualSemantic: number;
  location: number;
  temporal: number;
  category: number;
}

export interface VerificationQuestion {
  id: string;
  prompt: string;
  hintTopic: string;
}

export interface VerificationSubmission {
  claimantName: string;
  claimantContact: string;
  answers: Array<{ questionId: string; answer: string }>;
  additionalProof: string;
  submittedAt: string;
}

export interface VerificationEvaluation {
  verified: boolean;
  confidence: number;
  reasoning: string;
  matchedClues: string[];
  evaluatedBy: 'gemini' | 'heuristic';
  evaluatedAt: string;
}

export interface AgentTraceStep {
  step: string;
  agentRole: string;
  summary: string;
  timestamp: string;
}

export interface MatchCandidate {
  id: string;
  lostItemId: string;
  foundItemId: string;
  score: number;
  scoreBreakdown: ScoreBreakdown;
  reasoning: string;
  status: MatchStatus;
  questions: VerificationQuestion[];
  submission: VerificationSubmission | null;
  evaluation: VerificationEvaluation | null;
  handoffCode: string | null;
  handoffDesk: string | null;
  agentTrace: AgentTraceStep[];
  createdAt: string;
  updatedAt: string;
}

export interface EnrichedMatchCandidate extends MatchCandidate {
  lostItem: PublicItemReport;
  foundItem: PublicItemReport;
  /** Only populated once ownership is verified */
  unlockedFinderContact: string | null;
}

export interface DetectiveNotification {
  id: string;
  recipientRole: 'owner' | 'finder' | 'coordinator';
  recipientName: string;
  matchId: string | null;
  itemId: string | null;
  title: string;
  message: string;
  severity: 'info' | 'action_required' | 'success' | 'warning';
  read: boolean;
  createdAt: string;
}
