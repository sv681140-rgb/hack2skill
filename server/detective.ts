import crypto from 'node:crypto';
import { findZoneById } from '../shared/locations.js';
import type {
  ContactPreference,
  EnrichedMatchCandidate,
  ItemCategory,
  ItemImageRecord,
  ItemReport,
  MatchCandidate,
  NotificationType,
  PublicUser,
  RecoveryRecord,
  ReportKind
} from '../shared/types.js';
import type { GeminiDetectiveService } from './gemini.js';
import { evaluateCandidatePair } from './matching.js';
import type { ImageStorageService } from './storage.js';
import type { DetectiveStore } from './store.js';

export interface CreateReportInput {
  ownerUser: PublicUser;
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
  secretDetails: string;
  imageBuffer?: Buffer;
  imageMimeType?: string;
}

export interface SubmitClaimInput {
  claimantUser: PublicUser;
  answers: Array<{ questionId: string; answer: string }>;
  additionalProof: string;
}

const MATCH_SCORE_THRESHOLD = 45;

export class WorkflowError extends Error {
  constructor(
    public readonly statusCode: number,
    message: string
  ) {
    super(message);
    this.name = 'WorkflowError';
  }
}

/**
 * Coordinates the 5 specialized detective agents and writes structured audit logs.
 */
export class MasterOrchestrator {
  constructor(
    private readonly store: DetectiveStore,
    private readonly storage: ImageStorageService,
    private readonly detective: GeminiDetectiveService
  ) {}

  private async logAgent(params: {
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
    relatedItemId?: string | null;
    relatedMatchId?: string | null;
  }): Promise<void> {
    await this.store.addAgentLog({
      id: crypto.randomUUID(),
      workflowId: params.workflowId,
      agentName: params.agentName,
      action: params.action,
      status: params.status,
      detail: params.detail,
      relatedItemId: params.relatedItemId ?? null,
      relatedMatchId: params.relatedMatchId ?? null,
      createdAt: new Date().toISOString()
    });
  }

  private async notifyUnique(params: {
    workflowId: string;
    dedupeKey: string;
    recipientUserId: string;
    recipientRole: 'student' | 'admin';
    type: NotificationType;
    matchId: string | null;
    itemId: string | null;
    title: string;
    message: string;
  }): Promise<void> {
    const added = await this.store.addNotificationUnique({
      id: crypto.randomUUID(),
      dedupeKey: params.dedupeKey,
      recipientUserId: params.recipientUserId,
      recipientRole: params.recipientRole,
      type: params.type,
      matchId: params.matchId,
      itemId: params.itemId,
      title: params.title,
      message: params.message,
      read: false,
      createdAt: new Date().toISOString()
    });

    if (added) {
      await this.logAgent({
        workflowId: params.workflowId,
        agentName: 'NotificationAgent',
        action: `Dispatched ${params.type}`,
        status: 'success',
        detail: `In-app notification queued for ${params.recipientRole} (${params.dedupeKey}).`,
        relatedItemId: params.itemId,
        relatedMatchId: params.matchId
      });
    }
  }

  async submitReport(input: CreateReportInput): Promise<{
    report: ItemReport;
    newMatches: EnrichedMatchCandidate[];
  }> {
    const workflowId = `wf-${crypto.randomUUID().slice(0, 8)}`;
    const reportId = crypto.randomUUID();
    const now = new Date().toISOString();

    let imageUrl: string | null = null;
    let imageMimeType: string | null = null;
    let imageRecord: ItemImageRecord | undefined;

    if (input.imageBuffer && input.imageMimeType) {
      const stored = await this.storage.saveImage(input.imageBuffer, input.imageMimeType);
      imageUrl = stored.url;
      imageMimeType = stored.mimeType;
      imageRecord = {
        id: crypto.randomUUID(),
        itemId: reportId,
        storageKey: stored.key,
        url: stored.url,
        mimeType: stored.mimeType,
        backend: stored.backend,
        createdAt: now
      };
    }

    // 1. ImageDetectiveAgent
    const aiAnalysis = await this.detective.analyzeItemImage({
      kind: input.kind,
      title: input.title,
      description: input.description,
      category: input.category,
      color: input.color,
      brand: input.brand,
      secretDetails: input.secretDetails,
      imageBuffer: input.imageBuffer,
      imageMimeType: input.imageMimeType
    });

    await this.logAgent({
      workflowId,
      agentName: 'ImageDetectiveAgent',
      action: `Image analysis (${aiAnalysis.status})`,
      status: aiAnalysis.status === 'failed' ? 'warning' : 'success',
      detail: aiAnalysis.summary,
      relatedItemId: reportId
    });

    const reporterContact =
      input.contactPreference === 'phone'
        ? input.ownerUser.mobileNumber
        : input.ownerUser.collegeEmail;

    const report: ItemReport = {
      id: reportId,
      ownerUserId: input.ownerUser.id,
      kind: input.kind,
      title: input.title,
      description: input.description,
      category: input.category,
      color: input.color,
      brand: input.brand,
      locationZone: input.locationZone,
      locationDetail: input.locationDetail,
      occurredAt: new Date(input.occurredAt).toISOString(),
      contactPreference: input.contactPreference,
      reporterName: input.ownerUser.fullName,
      reporterContact,
      secretDetails: input.secretDetails,
      imageUrl,
      imageMimeType,
      aiAnalysis,
      status: 'open',
      isDemo: false,
      createdAt: now,
      updatedAt: now
    };

    await this.store.addReport(report, imageRecord);

    const createdMatches = await this.scanMatchesForReport(report, workflowId);
    const enrichedMatches: EnrichedMatchCandidate[] = [];
    for (const match of createdMatches) {
      const enriched = await this.store.getEnrichedMatchById(match.id);
      if (enriched) enrichedMatches.push(enriched);
    }

    await this.logAgent({
      workflowId,
      agentName: 'MasterOrchestrator',
      action: 'Intake workflow completed',
      status: 'success',
      detail: `Logged ${report.kind} item "${report.title}" and identified ${enrichedMatches.length} candidate match(es).`,
      relatedItemId: report.id
    });

    return { report, newMatches: enrichedMatches };
  }

  async runFullMatchScan(): Promise<EnrichedMatchCandidate[]> {
    const workflowId = `wf-scan-${crypto.randomUUID().slice(0, 8)}`;
    const lostReports = (await this.store.listReports('lost')).filter(
      (r) => r.status !== 'recovered' && r.status !== 'approved'
    );
    const createdIds: string[] = [];

    for (const lostItem of lostReports) {
      const matches = await this.scanMatchesForReport(lostItem, workflowId);
      for (const m of matches) createdIds.push(m.id);
    }

    const enriched: EnrichedMatchCandidate[] = [];
    for (const id of createdIds) {
      const item = await this.store.getEnrichedMatchById(id);
      if (item) enriched.push(item);
    }
    return enriched;
  }

  private async scanMatchesForReport(
    anchor: ItemReport,
    workflowId: string
  ): Promise<MatchCandidate[]> {
    const oppositeKind: ReportKind = anchor.kind === 'lost' ? 'found' : 'lost';
    const candidates = (await this.store.listReports(oppositeKind)).filter(
      (r) => r.status !== 'recovered' && r.status !== 'approved'
    );

    const created: MatchCandidate[] = [];

    for (const candidate of candidates) {
      const lostItem = anchor.kind === 'lost' ? anchor : candidate;
      const foundItem = anchor.kind === 'found' ? anchor : candidate;

      const existing = await this.store.findMatchForPair(lostItem.id, foundItem.id);
      if (existing) continue;

      const result = await evaluateCandidatePair(lostItem, foundItem, this.detective);
      if (result.score < MATCH_SCORE_THRESHOLD) continue;

      const matchId = crypto.randomUUID();
      const questions = await this.detective.generateVerificationQuestions(
        matchId,
        lostItem,
        foundItem
      );
      const now = new Date().toISOString();
      const zone = findZoneById(foundItem.locationZone);

      const match: MatchCandidate = {
        id: matchId,
        lostItemId: lostItem.id,
        foundItemId: foundItem.id,
        score: result.score,
        band: result.band,
        scoreBreakdown: result.scoreBreakdown,
        explanation: result.explanation,
        status: 'verification_pending',
        questions,
        submission: null,
        evaluation: null,
        recovery: null,
        isDemo: lostItem.isDemo || foundItem.isDemo,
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

      await this.logAgent({
        workflowId,
        agentName: 'MatchDetectiveAgent',
        action: `Candidate match (${result.score}/100)`,
        status: 'success',
        detail: `${result.explanation.summary} Band: ${result.band}.`,
        relatedItemId: lostItem.id,
        relatedMatchId: match.id
      });

      await this.logAgent({
        workflowId,
        agentName: 'OwnershipVerificationAgent',
        action: 'Generated verification questions',
        status: 'success',
        detail: `Issued ${questions.length} private verification prompt(s) for claim review.`,
        relatedMatchId: match.id
      });

      await this.notifyUnique({
        workflowId,
        dedupeKey: `potential_match:${match.id}:${lostItem.ownerUserId}`,
        recipientUserId: lostItem.ownerUserId,
        recipientRole: 'student',
        type: 'potential_match',
        matchId: match.id,
        itemId: lostItem.id,
        title: `Potential Match (${match.score}/100)`,
        message: `"${lostItem.title}" shows an attribute match with a found item near ${zone.name}. Complete private verification for admin review.`
      });

      await this.notifyUnique({
        workflowId,
        dedupeKey: `verification_required:${match.id}:${lostItem.ownerUserId}`,
        recipientUserId: lostItem.ownerUserId,
        recipientRole: 'student',
        type: 'verification_required',
        matchId: match.id,
        itemId: lostItem.id,
        title: 'Ownership Verification Required',
        message: `Answer ${questions.length} private question(s) for "${lostItem.title}" so an administrator can review your claim.`
      });

      created.push(match);
    }

    return created;
  }

  async submitVerificationClaim(
    matchId: string,
    input: SubmitClaimInput
  ): Promise<EnrichedMatchCandidate> {
    const workflowId = `wf-claim-${crypto.randomUUID().slice(0, 8)}`;
    const match = await this.store.getMatchById(matchId);
    if (!match) {
      throw new WorkflowError(404, 'Match case not found.');
    }
    if (match.status === 'recovered' || match.status === 'approved') {
      throw new WorkflowError(409, 'This match has already been approved or recovered.');
    }

    const lostItem = await this.store.getReportById(match.lostItemId);
    const foundItem = await this.store.getReportById(match.foundItemId);
    if (!lostItem || !foundItem) {
      throw new WorkflowError(404, 'Linked lost or found report no longer exists.');
    }

    const now = new Date().toISOString();
    const submission = {
      id: crypto.randomUUID(),
      matchId: match.id,
      claimantUserId: input.claimantUser.id,
      claimantName: input.claimantUser.fullName,
      claimantContact: input.claimantUser.collegeEmail,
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

    // CRITICAL RULE: Never approve ownership based only on AI score. Require admin approval!
    const updatedMatch: MatchCandidate = {
      ...match,
      submission,
      evaluation,
      status: 'claim_submitted',
      updatedAt: now
    };

    await this.store.upsertMatch(updatedMatch);
    await this.store.updateReport(lostItem.id, { status: 'claim_submitted' });

    await this.logAgent({
      workflowId,
      agentName: 'OwnershipVerificationAgent',
      action: `Evaluated claim (${evaluation.aiRecommendation})`,
      status: evaluation.aiRecommendation === 'suspicious' ? 'warning' : 'success',
      detail: `${evaluation.reasoning} Confidence: ${Math.round(evaluation.confidence * 100)}%.`,
      relatedItemId: lostItem.id,
      relatedMatchId: match.id
    });

    await this.notifyUnique({
      workflowId,
      dedupeKey: `verification_submitted:${match.id}:${submission.id}`,
      recipientUserId: input.claimantUser.id,
      recipientRole: 'student',
      type: 'verification_submitted',
      matchId: match.id,
      itemId: lostItem.id,
      title: 'Verification Claim Submitted',
      message: `Your answers for "${lostItem.title}" were received and queued for administrator approval.`
    });

    const admins = await this.store.listAdminUsers();
    for (const admin of admins) {
      await this.notifyUnique({
        workflowId,
        dedupeKey: `admin_review:${match.id}:${submission.id}:${admin.id}`,
        recipientUserId: admin.id,
        recipientRole: 'admin',
        type: 'verification_submitted',
        matchId: match.id,
        itemId: lostItem.id,
        title: `Claim Ready for Review (${evaluation.aiRecommendation.replace('_', ' ')})`,
        message: `${input.claimantUser.fullName} submitted verification answers for "${lostItem.title}".`
      });
    }

    const enriched = await this.store.getEnrichedMatchById(match.id);
    if (!enriched) {
      throw new WorkflowError(500, 'Failed to load updated match.');
    }
    return enriched;
  }

  async adminApproveClaim(
    matchId: string,
    adminUser: PublicUser,
    adminNotes: string
  ): Promise<EnrichedMatchCandidate> {
    const workflowId = `wf-approve-${crypto.randomUUID().slice(0, 8)}`;
    const match = await this.store.getMatchById(matchId);
    if (!match) throw new WorkflowError(404, 'Match case not found.');
    if (!match.submission) {
      throw new WorkflowError(409, 'Cannot approve before a student submits verification answers.');
    }
    if (match.status === 'recovered') {
      throw new WorkflowError(409, 'Item is already marked recovered.');
    }

    const foundItem = await this.store.getReportById(match.foundItemId);
    const lostItem = await this.store.getReportById(match.lostItemId);
    if (!foundItem || !lostItem) {
      throw new WorkflowError(404, 'Linked item report not found.');
    }

    const zone = findZoneById(foundItem.locationZone);
    const handoffCode = `NIAT-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
    const now = new Date().toISOString();

    const recovery: RecoveryRecord = {
      id: crypto.randomUUID(),
      matchId: match.id,
      handoffCode,
      handoffDesk: zone.handoffDesk,
      approvedByAdminId: adminUser.id,
      approvedByAdminName: adminUser.fullName,
      approvedAt: now,
      recoveredAt: null,
      adminNotes
    };

    const updatedMatch: MatchCandidate = {
      ...match,
      status: 'approved',
      recovery,
      updatedAt: now
    };

    await this.store.upsertMatch(updatedMatch);
    await this.store.updateReport(lostItem.id, { status: 'approved' });
    await this.store.updateReport(foundItem.id, { status: 'approved' });

    await this.logAgent({
      workflowId,
      agentName: 'RecoveryCoordinatorAgent',
      action: 'Administrator approved claim',
      status: 'success',
      detail: `Approved by ${adminUser.fullName}. Assigned ${zone.handoffDesk} with handoff code ${handoffCode}.`,
      relatedItemId: lostItem.id,
      relatedMatchId: match.id
    });

    await this.notifyUnique({
      workflowId,
      dedupeKey: `claim_approved:${match.id}:${match.submission.claimantUserId}`,
      recipientUserId: match.submission.claimantUserId,
      recipientRole: 'student',
      type: 'claim_approved',
      matchId: match.id,
      itemId: lostItem.id,
      title: `Claim Approved — Handoff Code ${handoffCode}`,
      message: `Administrator ${adminUser.fullName} approved your claim for "${lostItem.title}". Collect at ${zone.handoffDesk} using code ${handoffCode}.`
    });

    const enriched = await this.store.getEnrichedMatchById(match.id);
    if (!enriched) throw new WorkflowError(500, 'Failed to load approved match.');
    return enriched;
  }

  async adminRejectClaim(
    matchId: string,
    adminUser: PublicUser,
    adminNotes: string
  ): Promise<EnrichedMatchCandidate> {
    const workflowId = `wf-reject-${crypto.randomUUID().slice(0, 8)}`;
    const match = await this.store.getMatchById(matchId);
    if (!match) throw new WorkflowError(404, 'Match case not found.');
    if (match.status === 'recovered') {
      throw new WorkflowError(409, 'Recovered items cannot be rejected.');
    }

    const lostItem = await this.store.getReportById(match.lostItemId);
    const now = new Date().toISOString();
    const updated: MatchCandidate = {
      ...match,
      status: 'rejected',
      updatedAt: now
    };
    await this.store.upsertMatch(updated);

    await this.logAgent({
      workflowId,
      agentName: 'RecoveryCoordinatorAgent',
      action: 'Administrator rejected claim',
      status: 'warning',
      detail: `Rejected by ${adminUser.fullName}. Notes: ${adminNotes || 'Insufficient proof.'}`,
      relatedItemId: match.lostItemId,
      relatedMatchId: match.id
    });

    if (match.submission && lostItem) {
      await this.notifyUnique({
        workflowId,
        dedupeKey: `claim_rejected:${match.id}:${match.submission.id}`,
        recipientUserId: match.submission.claimantUserId,
        recipientRole: 'student',
        type: 'claim_rejected',
        matchId: match.id,
        itemId: lostItem.id,
        title: 'Claim Not Approved',
        message: `Your claim for "${lostItem.title}" was not approved. ${
          adminNotes ? `Reviewer note: ${adminNotes}` : 'You may submit clearer proof if eligible.'
        }`
      });
    }

    const enriched = await this.store.getEnrichedMatchById(match.id);
    if (!enriched) throw new WorkflowError(500, 'Failed to load rejected match.');
    return enriched;
  }

  async completeRecovery(
    matchId: string,
    actor: PublicUser,
    providedCode: string
  ): Promise<EnrichedMatchCandidate> {
    const workflowId = `wf-recover-${crypto.randomUUID().slice(0, 8)}`;
    const match = await this.store.getMatchById(matchId);
    if (!match) throw new WorkflowError(404, 'Match case not found.');
    if (match.status !== 'approved' || !match.recovery) {
      throw new WorkflowError(409, 'Administrator approval is required before completing recovery.');
    }

    const isOwnerOrAdmin =
      actor.role === 'admin' || match.submission?.claimantUserId === actor.id;
    if (!isOwnerOrAdmin) {
      throw new WorkflowError(403, 'Not authorized to confirm this recovery.');
    }

    if (match.recovery.handoffCode.toUpperCase() !== providedCode.trim().toUpperCase()) {
      throw new WorkflowError(403, 'Invalid handoff code. Recovery authorization denied.');
    }

    const now = new Date().toISOString();
    const updated: MatchCandidate = {
      ...match,
      status: 'recovered',
      recovery: {
        ...match.recovery,
        recoveredAt: now
      },
      updatedAt: now
    };

    await this.store.upsertMatch(updated);
    await this.store.updateReport(match.lostItemId, { status: 'recovered' });
    await this.store.updateReport(match.foundItemId, { status: 'recovered' });

    await this.logAgent({
      workflowId,
      agentName: 'RecoveryCoordinatorAgent',
      action: 'Item recovery confirmed',
      status: 'success',
      detail: `Confirmed by ${actor.fullName} with handoff code ${match.recovery.handoffCode}.`,
      relatedItemId: match.lostItemId,
      relatedMatchId: match.id
    });

    if (match.submission) {
      await this.notifyUnique({
        workflowId,
        dedupeKey: `item_recovered:${match.id}:${match.submission.claimantUserId}`,
        recipientUserId: match.submission.claimantUserId,
        recipientRole: 'student',
        type: 'item_recovered',
        matchId: match.id,
        itemId: match.lostItemId,
        title: 'Item Recovered & Case Closed',
        message: `Recovery confirmed at ${match.recovery.handoffDesk} using handoff code ${match.recovery.handoffCode}.`
      });
    }

    const enriched = await this.store.getEnrichedMatchById(match.id);
    if (!enriched) throw new WorkflowError(500, 'Failed to load recovered match.');
    return enriched;
  }
}
