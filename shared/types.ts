export type ReportKind = 'lost' | 'found';

export type UserRole = 'student' | 'admin';

export type ItemCategory =
  | 'id_cards'
  | 'mobile_phones'
  | 'laptops'
  | 'wallets'
  | 'books'
  | 'watches'
  | 'bags'
  | 'keys'
  | 'accessories'
  | 'other';

export type ContactPreference = 'in_app' | 'email' | 'phone';

export type ReportStatus =
  | 'open'
  | 'matched'
  | 'claim_submitted'
  | 'approved'
  | 'recovered';

export type MatchStatus =
  | 'candidate'
  | 'verification_pending'
  | 'claim_submitted'
  | 'approved'
  | 'rejected'
  | 'recovered';

export type MatchBand = 'strong_potential_match' | 'possible_match' | 'low_confidence_match';

export type AIAnalysisStatus = 'analyzed' | 'unavailable' | 'failed';

export type NotificationType =
  | 'potential_match'
  | 'verification_required'
  | 'verification_submitted'
  | 'claim_approved'
  | 'claim_rejected'
  | 'item_recovered';

export interface UserProfile {
  id: string;
  fullName: string;
  collegeEmail: string;
  studentId: string;
  mobileNumber: string;
  role: UserRole;
  passwordHash: string;
  passwordSalt: string;
  createdAt: string;
  updatedAt: string;
}

export type PublicUser = Omit<UserProfile, 'passwordHash' | 'passwordSalt'>;

export interface OtpCapabilities {
  emailOtpConfigured: boolean;
  smsOtpConfigured: boolean;
  emailSetupHint: string;
  smsSetupHint: string;
}

export interface CampusZone {
  id: string;
  name: string;
  building: string;
  coordinates: { x: number; y: number };
  handoffDesk: string;
}

export interface AIImageAnalysis {
  status: AIAnalysisStatus;
  provider: 'gemini' | 'none';
  likelyObject: string | null;
  detectedCategory: ItemCategory | null;
  visibleColors: string[];
  brandOrModel: string | null;
  distinguishingFeatures: string[];
  confidenceLevel: 'high' | 'medium' | 'low' | 'none';
  confidenceScore: number;
  summary: string;
  /** Internal clues extracted for ownership verification; never exposed publicly */
  hiddenVerificationHints: string[];
  errorMessage?: string;
}

export interface ItemImageRecord {
  id: string;
  itemId: string;
  storageKey: string;
  url: string;
  mimeType: string;
  backend: 'gcs' | 'local';
  createdAt: string;
}

export interface ItemReport {
  id: string;
  ownerUserId: string;
  kind: ReportKind;
  title: string;
  description: string;
  category: ItemCategory;
  color: string;
  brand: string;
  locationZone: string;
  locationDetail: string;
  occurredAt: string;
  contactPreference: ContactPreference;
  reporterName: string;
  reporterContact: string;
  secretDetails: string;
  imageUrl: string | null;
  imageMimeType: string | null;
  aiAnalysis: AIImageAnalysis;
  status: ReportStatus;
  isDemo: boolean;
  createdAt: string;
  updatedAt: string;
}

export type PublicItemReport = Omit<
  ItemReport,
  'secretDetails' | 'reporterContact' | 'aiAnalysis'
> & {
  aiAnalysis: Omit<AIImageAnalysis, 'hiddenVerificationHints'>;
  hasSecretDetails: boolean;
};

export interface ScoreBreakdown {
  visualAttributes: number;
  description: number;
  category: number;
  colorAndBrand: number;
  locationProximity: number;
  dateTimeProximity: number;
}

export interface MatchExplanation {
  summary: string;
  matchingMethod: 'attribute_based';
  band: MatchBand;
  similarCharacteristics: string[];
  differences: string[];
  missingInformation: string[];
  confidenceLimitations: string;
}

export interface VerificationQuestion {
  id: string;
  matchId: string;
  prompt: string;
  hintTopic: string;
  createdAt: string;
}

export interface VerificationAnswerSubmission {
  id: string;
  matchId: string;
  claimantUserId: string;
  claimantName: string;
  claimantContact: string;
  answers: Array<{ questionId: string; answer: string }>;
  additionalProof: string;
  submittedAt: string;
}

export interface VerificationEvaluation {
  aiRecommendation: 'likely_owner' | 'uncertain' | 'suspicious';
  confidence: number;
  reasoning: string;
  matchedClues: string[];
  flaggedConcerns: string[];
  evaluatedBy: 'gemini' | 'deterministic';
  evaluatedAt: string;
}

export interface RecoveryRecord {
  id: string;
  matchId: string;
  handoffCode: string;
  handoffDesk: string;
  approvedByAdminId: string;
  approvedByAdminName: string;
  approvedAt: string;
  recoveredAt: string | null;
  adminNotes: string;
}

export interface MatchCandidate {
  id: string;
  lostItemId: string;
  foundItemId: string;
  score: number;
  band: MatchBand;
  scoreBreakdown: ScoreBreakdown;
  explanation: MatchExplanation;
  status: MatchStatus;
  questions: VerificationQuestion[];
  submission: VerificationAnswerSubmission | null;
  evaluation: VerificationEvaluation | null;
  recovery: RecoveryRecord | null;
  isDemo: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface EnrichedMatchCandidate extends MatchCandidate {
  lostItem: PublicItemReport;
  foundItem: PublicItemReport;
  /** Unlocked only after administrator approves claim */
  unlockedFinderContact: string | null;
}

export interface DetectiveNotification {
  id: string;
  dedupeKey: string;
  recipientUserId: string;
  recipientRole: UserRole;
  type: NotificationType;
  matchId: string | null;
  itemId: string | null;
  title: string;
  message: string;
  read: boolean;
  createdAt: string;
}

export interface AgentLogRecord {
  id: string;
  workflowId: string;
  agentName:
    | 'MasterOrchestrator'
    | 'ImageDetectiveAgent'
    | 'MatchDetectiveAgent'
    | 'OwnershipVerificationAgent'
    | 'NotificationAgent'
    | 'RecoveryCoordinatorAgent';
  action: string;
  status: 'success' | 'warning' | 'failed';
  detail: string;
  relatedItemId: string | null;
  relatedMatchId: string | null;
  createdAt: string;
}

export interface DashboardSummary {
  totalLostItems: number;
  totalFoundItems: number;
  potentialMatches: number;
  recoveredItems: number;
  pendingAdminApprovals: number;
  demoCount: number;
}
