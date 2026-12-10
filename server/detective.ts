import crypto from 'node:crypto';
import { findZoneById } from '../shared/locations.js';
import type {
  AgentTraceStep,
  EnrichedMatchCandidate,
  ItemCategory,
  ItemReport,
  MatchCandidate,
  ReportKind
} from '../shared/types.js';
import type { GeminiDetectiveService } from './gemini.js';
import { evaluateCandidatePair } from './matching.js';
import type { ImageStorageService } from './storage.js';
import type { DetectiveStore } from './store.js';

export interface CreateReportInput {
  kind: ReportKind;
  title: string;
  description: string;
  category: ItemCategory;
  locationZone: string;
  locationDetail: string;
  occurredAt: string;
  reporterName: string;
  reporterContact: string;
  secretDetails: string;
  imageBuffer?: Buffer;
  imageMimeType?: string;
}

export interface SubmitClaimInput {
  claimantName: string;
  claimantContact: string;
  answers: Array<{ questionId: string; answer: string }>;
  additionalProof: string;
}

const MATCH_SCORE_THRESHOLD = 45;

export class DetectiveWorkflowService {
  constructor(
    private readonly store: DetectiveStore,
    private readonly storage: ImageStorageService,
    private readonly detective: GeminiDetectiveService
  ) {}

  async submitReport(input: CreateReportInput): Promise<{
    report: ItemReport;
    newMatches: EnrichedMatchCandidate[];
  }> {
    let imageUrl: string | null = null;
    let imageMimeType: string | null = null;

    if (input.imageBuffer && input.imageMimeType) {
      const stored = await this.storage.saveImage(input.imageBuffer, input.imageMimeType);
      imageUrl = stored.url;
      imageMimeType = stored.mimeType;
    }

    const aiAnalysis = await this.detective.analyzeItem({
      kind: input.kind,
      title: input.title,
      description: input.description,
      category: input.category,
      secretDetails: input.secretDetails,
      imageBuffer: input.imageBuffer,
      imageMimeType: input.imageMimeType
    });

    const now = new Date().toISOString();
    const report: ItemReport = {
      id: `rep-${crypto.randomUUID().slice(0, 8)}`,
      kind: input.kind,
      title: input.title,
      description: input.description,
      category: input.category,
      locationZone: input.locationZone,
      locationDetail: input.locationDetail,
      occurredAt: new Date(input.occurredAt).toISOString(),
      reporterName: input.reporterName,
      reporterContact: input.reporterContact,
      secretDetails: input.secretDetails,
      imageUrl,
      imageMimeType,
      aiAnalysis,
      status: 'open',
      createdAt: now,
      updatedAt: now
    };

    await this.store.addReport(report);

    await this.store.addNotification({
      id: `notif-${crypto.randomUUID().slice(0, 8)}`,
      recipientRole: report.kind === 'lost' ? 'owner' : 'finder',
      recipientName: report.reporterName,
      matchId: null,
      itemId: report.id,
      title: `${report.kind === 'lost' ? 'Lost' : 'Found'} Report Logged`,
      message: `Detective AI analyzed "${report.title}" (${aiAnalysis.source}) and initiated campus-wide matching.`,
      severity: 'info',
      read: false,
      createdAt: now
    });

    const createdMatches = await this.scanMatchesForReport(report);
    const enrichedMatches: EnrichedMatchCandidate[] = [];
    for (const m of createdMatches) {
      const enriched = await this.store.getEnrichedMatchById(m.id);
      if (enriched) enrichedMatches.push(enriched);
    }

    return { report, newMatches: enrichedMatches };
  }

  async runFullMatchScan(): Promise<EnrichedMatchCandidate[]> {
    const lostReports = (await this.store.listReports('lost')).filter(
      (r) => r.status !== 'recovered' && r.status !== 'verified'
    );
    const createdIds: string[] = [];

    for (const lostItem of lostReports) {
      const matches = await this.scanMatchesForReport(lostItem);
      for (const m of matches) createdIds.push(m.id);
    }

    const enriched: EnrichedMatchCandidate[] = [];
    for (const id of createdIds) {
      const item = await this.store.getEnrichedMatchById(id);
      if (item) enriched.push(item);
    }
    return enriched;
  }

  private async scanMatchesForReport(anchor: ItemReport): Promise<MatchCandidate[]> {
    const oppositeKind: ReportKind = anchor.kind === 'lost' ? 'found' : 'lost';
    const candidates = (await this.store.listReports(oppositeKind)).filter(
      (r) => r.status !== 'recovered' && r.status !== 'verified'
    );

    const created: MatchCandidate[] = [];

    for (const candidate of candidates) {
      const lostItem = anchor.kind === 'lost' ? anchor : candidate;
      const foundItem = anchor.kind === 'found' ? anchor : candidate;

      const existing = await this.store.findMatchForPair(lostItem.id, foundItem.id);
      if (existing) continue;

      const evaluation = await evaluateCandidatePair(lostItem, foundItem, this.detective);
      if (evaluation.score < MATCH_SCORE_THRESHOLD) continue;

      const questions = await this.detective.generateVerificationQuestions(lostItem, foundItem);
      const now = new Date().toISOString();
      const zone = findZoneById(foundItem.locationZone);

      const trace: AgentTraceStep[] = [
        {
          step: 'Intake & Vision Analysis',
          agentRole: 'Intake Detective',
          summary: `Analyzed "${lostItem.title}" & "${foundItem.title}" (${foundItem.aiAnalysis.source}).`,
          timestamp: now
        },
        {
          step: 'Spatial-Temporal Candidate Search',
          agentRole: 'Geo-Temporal Agent',
          summary: `Evaluated location (${evaluation.scoreBreakdown.location}%) and timeline (${evaluation.scoreBreakdown.temporal}%).`,
          timestamp: now
        },
        {
          step: 'Cross-Modal Detective Scoring',
          agentRole: 'Matching Detective',
          summary: `Scored ${evaluation.score}% overall match confidence.`,
          timestamp: now
        },
        {
          step: 'Ownership Challenge Issued',
          agentRole: 'Verification Agent',
          summary: `Generated ${questions.length} non-leaking verification prompts.`,
          timestamp: now
        }
      ];

      const match: MatchCandidate = {
        id: `match-${crypto.randomUUID().slice(0, 8)}`,
        lostItemId: lostItem.id,
        foundItemId: foundItem.id,
        score: evaluation.score,
        scoreBreakdown: evaluation.scoreBreakdown,
        reasoning: evaluation.reasoning,
        status: 'verification_pending',
        questions,
        submission: null,
        evaluation: null,
        handoffCode: null,
        handoffDesk: zone.handoffDesk,
        agentTrace: trace,
        createdAt: now,
        updatedAt: now
      };

      await this.store.upsertMatch(match);
      if (lostItem.status === 'open') {
        await this.store.updateReport(lostItem.id, { status: 'matched' });
      }
      if (foundItem.status === 'open') {
        await this.store.updateReport(foundItem.id, { status: 'matched' });
      }

      await this.store.addNotification({
        id: `notif-${crypto.randomUUID().slice(0, 8)}`,
        recipientRole: 'owner',
        recipientName: lostItem.reporterName,
        matchId: match.id,
        itemId: lostItem.id,
        title: `Match Detected (${match.score}% Confidence)`,
        message: `"${lostItem.title}" matches "${foundItem.title}" near ${zone.name}. Answer verification prompts to claim.`,
        severity: 'action_required',
        read: false,
        createdAt: now
      });

      await this.store.addNotification({
        id: `notif-${crypto.randomUUID().slice(0, 8)}`,
        recipientRole: 'finder',
        recipientName: foundItem.reporterName,
        matchId: match.id,
        itemId: foundItem.id,
        title: 'Potential Owner Identified',
        message: `Detective AI matched "${foundItem.title}" with a lost report by ${lostItem.reporterName}. Ownership verification is pending.`,
        severity: 'info',
        read: false,
        createdAt: now
      });

      created.push(match);
    }

    return created;
  }

  async submitVerificationClaim(
    matchId: string,
    input: SubmitClaimInput
  ): Promise<EnrichedMatchCandidate> {
    const match = await this.store.getMatchById(matchId);
    if (!match) {
      throw new WorkflowError(404, 'Match case not found.');
    }
    if (match.status === 'recovered') {
      throw new WorkflowError(409, 'This item has already been recovered.');
    }
    if (match.status === 'verified') {
      throw new WorkflowError(409, 'Ownership has already been verified for this match.');
    }

    const lostItem = await this.store.getReportById(match.lostItemId);
    const foundItem = await this.store.getReportById(match.foundItemId);
    if (!lostItem || !foundItem) {
      throw new WorkflowError(404, 'Linked lost or found report no longer exists.');
    }

    const now = new Date().toISOString();
    const submission = {
      claimantName: input.claimantName,
      claimantContact: input.claimantContact,
      answers: input.answers,
      additionalProof: input.additionalProof,
      submittedAt: now
    };

    const evaluation = await this.detective.evaluateClaim({
      lostItem,
      foundItem,
      questions: match.questions,
      answers: input.answers,
      additionalProof: input.additionalProof
    });

    const handoffCode = evaluation.verified
      ? `NIAT-${crypto.randomBytes(2).toString('hex').toUpperCase()}`
      : null;

    const updatedMatch: MatchCandidate = {
      ...match,
      submission,
      evaluation,
      handoffCode,
      status: evaluation.verified ? 'verified' : 'rejected',
      agentTrace: [
        ...match.agentTrace,
        {
          step: evaluation.verified ? 'Ownership Verified & Handoff Dispatched' : 'Claim Rejected',
          agentRole: 'Verification Agent',
          summary: evaluation.reasoning,
          timestamp: now
        }
      ],
      updatedAt: now
    };

    await this.store.upsertMatch(updatedMatch);

    if (evaluation.verified) {
      await this.store.updateReport(lostItem.id, { status: 'verified' });
      await this.store.updateReport(foundItem.id, { status: 'verified' });

      await this.store.addNotification({
        id: `notif-${crypto.randomUUID().slice(0, 8)}`,
        recipientRole: 'owner',
        recipientName: input.claimantName,
        matchId: match.id,
        itemId: lostItem.id,
        title: `Ownership Verified — Code ${handoffCode}`,
        message: `Claim verified (${Math.round(evaluation.confidence * 100)}% confidence). Pick up at ${
          match.handoffDesk ?? 'Main Desk'
        } using handoff code ${handoffCode}.`,
        severity: 'success',
        read: false,
        createdAt: now
      });

      await this.store.addNotification({
        id: `notif-${crypto.randomUUID().slice(0, 8)}`,
        recipientRole: 'finder',
        recipientName: foundItem.reporterName,
        matchId: match.id,
        itemId: foundItem.id,
        title: 'Owner Verified for Handoff',
        message: `${input.claimantName} passed ownership verification. Release item upon verifying code ${handoffCode}.`,
        severity: 'success',
        read: false,
        createdAt: now
      });
    } else {
      await this.store.addNotification({
        id: `notif-${crypto.randomUUID().slice(0, 8)}`,
        recipientRole: 'owner',
        recipientName: input.claimantName,
        matchId: match.id,
        itemId: lostItem.id,
        title: 'Ownership Verification Unsuccessful',
        message: `${evaluation.reasoning} You may resubmit with more specific private details.`,
        severity: 'warning',
        read: false,
        createdAt: now
      });
    }

    const enriched = await this.store.getEnrichedMatchById(match.id);
    if (!enriched) {
      throw new WorkflowError(500, 'Failed to load updated match case.');
    }
    return enriched;
  }

  async completeRecovery(matchId: string, providedCode: string): Promise<EnrichedMatchCandidate> {
    const match = await this.store.getMatchById(matchId);
    if (!match) {
      throw new WorkflowError(404, 'Match case not found.');
    }
    if (match.status !== 'verified' || !match.handoffCode) {
      throw new WorkflowError(409, 'Ownership must be verified before confirming handoff.');
    }
    if (match.handoffCode.toUpperCase() !== providedCode.trim().toUpperCase()) {
      throw new WorkflowError(403, 'Invalid handoff code. Recovery authorization denied.');
    }

    const now = new Date().toISOString();
    const updated: MatchCandidate = {
      ...match,
      status: 'recovered',
      agentTrace: [
        ...match.agentTrace,
        {
          step: 'Item Recovered & Case Closed',
          agentRole: 'Recovery Coordinator',
          summary: `Handoff confirmed at ${match.handoffDesk ?? 'Campus Desk'} with code ${match.handoffCode}.`,
          timestamp: now
        }
      ],
      updatedAt: now
    };

    await this.store.upsertMatch(updated);
    await this.store.updateReport(match.lostItemId, { status: 'recovered' });
    await this.store.updateReport(match.foundItemId, { status: 'recovered' });

    await this.store.addNotification({
      id: `notif-${crypto.randomUUID().slice(0, 8)}`,
      recipientRole: 'coordinator',
      recipientName: 'Campus Desk',
      matchId: match.id,
      itemId: match.lostItemId,
      title: 'Recovery Completed',
      message: `Case ${match.id} closed successfully via handoff code ${match.handoffCode}.`,
      severity: 'success',
      read: false,
      createdAt: now
    });

    const enriched = await this.store.getEnrichedMatchById(match.id);
    if (!enriched) {
      throw new WorkflowError(500, 'Failed to load recovered case.');
    }
    return enriched;
  }
}

export class WorkflowError extends Error {
  constructor(
    public readonly statusCode: number,
    message: string
  ) {
    super(message);
    this.name = 'WorkflowError';
  }
}
