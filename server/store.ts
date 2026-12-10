import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import type {
  AgentLogRecord,
  DashboardSummary,
  DetectiveNotification,
  EnrichedMatchCandidate,
  ItemImageRecord,
  ItemReport,
  MatchCandidate,
  PublicItemReport,
  UserProfile
} from '../shared/types.js';
import { hashPassword } from './auth.js';

export interface OtpChallengeRecord {
  id: string;
  channel: 'email' | 'sms';
  target: string;
  purpose: 'login' | 'password_reset';
  otpHash: string;
  attempts: number;
  expiresAt: number;
  resendAvailableAt: number;
  createdAt: string;
}

interface PersistedState {
  users: UserProfile[];
  otpChallenges: OtpChallengeRecord[];
  items: ItemReport[];
  itemImages: ItemImageRecord[];
  matches: MatchCandidate[];
  notifications: DetectiveNotification[];
  agentLogs: AgentLogRecord[];
}

export function toPublicReport(report: ItemReport): PublicItemReport {
  const { secretDetails, reporterContact: _contact, aiAnalysis, ...rest } = report;
  const { hiddenVerificationHints: _hints, ...publicAi } = aiAnalysis;
  return {
    ...rest,
    aiAnalysis: publicAi,
    hasSecretDetails: Boolean(secretDetails.trim())
  };
}

function createInitialSeedState(): PersistedState {
  const now = Date.now();
  const oneHourAgo = new Date(now - 60 * 60 * 1000).toISOString();
  const twoHoursAgo = new Date(now - 2 * 60 * 60 * 1000).toISOString();
  const threeHoursAgo = new Date(now - 3 * 60 * 60 * 1000).toISOString();

  const lostHeadphones: ItemReport = {
    id: 'demo-rep-lost-sony-xm5',
    ownerUserId: 'demo-student-01',
    kind: 'lost',
    title: 'Sony WH-1000XM5 Matte Black Headphones',
    description:
      'Left my matte black Sony wireless over-ear headphones in a hard gray zip case near the power strip row during the morning briefing.',
    category: 'accessories',
    color: 'Black / Gray Case',
    brand: 'Sony',
    locationZone: 'main-auditorium',
    locationDetail: 'Row 4 left aisle seat near power outlet',
    occurredAt: threeHoursAgo,
    contactPreference: 'in_app',
    reporterName: 'Aarav Sharma (Demo)',
    reporterContact: 'demo-student-1@example.invalid',
    secretDetails: 'Small blue NIAT sticker inside the case lid and a tiny scratch on the left earcup.',
    imageUrl: null,
    imageMimeType: null,
    aiAnalysis: {
      status: 'unavailable',
      provider: 'none',
      likelyObject: 'Wireless Over-Ear Headphones',
      detectedCategory: 'accessories',
      visibleColors: ['black', 'gray'],
      brandOrModel: 'Sony',
      distinguishingFeatures: ['Hard zip carrying case'],
      confidenceLevel: 'none',
      confidenceScore: 0,
      summary: 'Demo record (manual description; no Gemini image uploaded)',
      hiddenVerificationHints: ['Blue NIAT sticker inside case lid', 'Scratch on left earcup']
    },
    status: 'matched',
    isDemo: true,
    createdAt: twoHoursAgo,
    updatedAt: oneHourAgo
  };

  const foundHeadphones: ItemReport = {
    id: 'demo-rep-found-black-headphones',
    ownerUserId: 'demo-finder-01',
    kind: 'found',
    title: 'Black Sony Over-Ear Headphones in Gray Case',
    description:
      'Found black Sony wireless headphones tucked under a chair in the auditorium after the briefing session ended.',
    category: 'accessories',
    color: 'Black / Gray',
    brand: 'Sony',
    locationZone: 'main-auditorium',
    locationDetail: 'Near Stage Left / Row 4 exit',
    occurredAt: twoHoursAgo,
    contactPreference: 'in_app',
    reporterName: 'Priya Nair (Demo Volunteer)',
    reporterContact: 'demo-desk@example.invalid',
    secretDetails: 'Blue NIAT sticker inside lid and slight scuff on left earcup.',
    imageUrl: null,
    imageMimeType: null,
    aiAnalysis: {
      status: 'unavailable',
      provider: 'none',
      likelyObject: 'Over-Ear Headphones',
      detectedCategory: 'accessories',
      visibleColors: ['black', 'gray'],
      brandOrModel: 'Sony',
      distinguishingFeatures: ['Hard zip case'],
      confidenceLevel: 'none',
      confidenceScore: 0,
      summary: 'Demo record (manual description; no Gemini image uploaded)',
      hiddenVerificationHints: ['Blue NIAT sticker inside lid', 'Scuff on left earcup']
    },
    status: 'matched',
    isDemo: true,
    createdAt: twoHoursAgo,
    updatedAt: oneHourAgo
  };

  const foundBottle: ItemReport = {
    id: 'demo-rep-found-milton-flask',
    ownerUserId: 'demo-finder-02',
    kind: 'found',
    title: 'Silver Milton Insulated Steel Bottle',
    description:
      'Found a 1-liter silver stainless steel Milton flask left on table 7 in the cafeteria during lunch setup.',
    category: 'other',
    color: 'Silver',
    brand: 'Milton',
    locationZone: 'central-cafeteria',
    locationDetail: 'Table 7 near beverage counter',
    occurredAt: oneHourAgo,
    contactPreference: 'in_app',
    reporterName: 'Rohan Verma (Demo)',
    reporterContact: 'demo-finder-2@example.invalid',
    secretDetails: 'Yellow hackathon badge lanyard tied around cap loop.',
    imageUrl: null,
    imageMimeType: null,
    aiAnalysis: {
      status: 'unavailable',
      provider: 'none',
      likelyObject: 'Insulated Water Bottle',
      detectedCategory: 'other',
      visibleColors: ['silver'],
      brandOrModel: 'Milton',
      distinguishingFeatures: ['Attached cap loop'],
      confidenceLevel: 'none',
      confidenceScore: 0,
      summary: 'Demo record (manual description; no Gemini image uploaded)',
      hiddenVerificationHints: ['Yellow lanyard tied to cap loop']
    },
    status: 'open',
    isDemo: true,
    createdAt: oneHourAgo,
    updatedAt: oneHourAgo
  };

  const sampleMatch: MatchCandidate = {
    id: 'demo-match-sony-01',
    lostItemId: lostHeadphones.id,
    foundItemId: foundHeadphones.id,
    score: 88,
    band: 'strong_potential_match',
    scoreBreakdown: {
      visualAttributes: 78,
      description: 88,
      category: 100,
      colorAndBrand: 100,
      locationProximity: 100,
      dateTimeProximity: 100
    },
    explanation: {
      summary:
        'Strong attribute-based match across description, brand (Sony), color (Black/Gray), Main Auditorium zone, and 1-hour timeline.',
      matchingMethod: 'attribute_based',
      band: 'strong_potential_match',
      similarCharacteristics: [
        'Same category (Accessories)',
        'Matching brand (Sony) and color (Black / Gray)',
        'Same campus zone (Main Auditorium & Event Hall)'
      ],
      differences: ['Exact row vs. stage-left exit wording differs slightly.'],
      missingInformation: ['No live image embeddings; attribute-based comparison only.'],
      confidenceLimitations:
        'AI matching suggests candidates only and does not prove ownership. Administrator approval is required before handover.'
    },
    status: 'verification_pending',
    questions: [
      {
        id: 'q-distinguishing',
        matchId: 'demo-match-sony-01',
        prompt: 'Describe any sticker, mark, or scuff inside the case or on the earcups.',
        hintTopic: 'distinguishing_mark',
        createdAt: oneHourAgo
      },
      {
        id: 'q-accessory',
        matchId: 'demo-match-sony-01',
        prompt: 'What kind of carrying pouch or accessory was with the headphones?',
        hintTopic: 'accessory',
        createdAt: oneHourAgo
      }
    ],
    submission: null,
    evaluation: null,
    recovery: null,
    isDemo: true,
    createdAt: oneHourAgo,
    updatedAt: oneHourAgo
  };

  const demoLog: AgentLogRecord = {
    id: 'demo-log-01',
    workflowId: 'demo-wf-01',
    agentName: 'MasterOrchestrator',
    action: 'Demo Sample Workflow Seeded',
    status: 'success',
    detail: 'Seeded clearly labeled demo items and candidate match for initial exploration.',
    relatedItemId: lostHeadphones.id,
    relatedMatchId: sampleMatch.id,
    createdAt: oneHourAgo
  };

  return {
    users: [],
    otpChallenges: [],
    items: [foundBottle, foundHeadphones, lostHeadphones],
    itemImages: [],
    matches: [sampleMatch],
    notifications: [],
    agentLogs: [demoLog]
  };
}

export class DetectiveStore {
  private readonly filePath: string;
  private readonly seedSampleData: boolean;
  private readonly adminBootstrapEmail: string;
  private readonly adminBootstrapPassword: string;
  private state: PersistedState = {
    users: [],
    otpChallenges: [],
    items: [],
    itemImages: [],
    matches: [],
    notifications: [],
    agentLogs: []
  };
  private initialized = false;
  private writeQueue: Promise<void> = Promise.resolve();

  constructor(options: {
    dataDir: string;
    seedSampleData: boolean;
    adminBootstrapEmail?: string;
    adminBootstrapPassword?: string;
  }) {
    this.filePath = path.join(options.dataDir, 'store.json');
    this.seedSampleData = options.seedSampleData;
    this.adminBootstrapEmail = (options.adminBootstrapEmail ?? '').trim().toLowerCase();
    this.adminBootstrapPassword = (options.adminBootstrapPassword ?? '').trim();
  }

  async init(): Promise<void> {
    if (this.initialized) return;
    await fs.mkdir(path.dirname(this.filePath), { recursive: true });
    try {
      const raw = await fs.readFile(this.filePath, 'utf8');
      const parsed = JSON.parse(raw) as Partial<PersistedState>;
      this.state = {
        users: parsed.users ?? [],
        otpChallenges: parsed.otpChallenges ?? [],
        items: parsed.items ?? [],
        itemImages: parsed.itemImages ?? [],
        matches: parsed.matches ?? [],
        notifications: parsed.notifications ?? [],
        agentLogs: parsed.agentLogs ?? []
      };
    } catch {
      this.state = this.seedSampleData
        ? createInitialSeedState()
        : {
            users: [],
            otpChallenges: [],
            items: [],
            itemImages: [],
            matches: [],
            notifications: [],
            agentLogs: []
          };
      await this.persist();
    }

    // Bootstrap an admin user ONLY if explicitly configured via server env vars
    if (
      this.adminBootstrapEmail &&
      this.adminBootstrapPassword &&
      !this.state.users.some((u) => u.collegeEmail === this.adminBootstrapEmail)
    ) {
      const { hash, salt } = hashPassword(this.adminBootstrapPassword);
      const now = new Date().toISOString();
      this.state.users.push({
        id: crypto.randomUUID(),
        fullName: 'Campus Lost & Found Administrator',
        collegeEmail: this.adminBootstrapEmail,
        studentId: 'ADMIN-001',
        mobileNumber: '0000000000',
        role: 'admin',
        passwordHash: hash,
        passwordSalt: salt,
        createdAt: now,
        updatedAt: now
      });
      await this.persist();
    }

    this.initialized = true;
  }

  private async persist(): Promise<void> {
    const snapshot = JSON.stringify(this.state, null, 2);
    this.writeQueue = this.writeQueue.then(async () => {
      await fs.mkdir(path.dirname(this.filePath), { recursive: true });
      const tmpPath = `${this.filePath}.${crypto.randomUUID()}.tmp`;
      await fs.writeFile(tmpPath, snapshot, 'utf8');
      await fs.rename(tmpPath, this.filePath);
    });
    await this.writeQueue;
  }

  // Users
  async getUserById(id: string): Promise<UserProfile | undefined> {
    await this.init();
    return this.state.users.find((u) => u.id === id);
  }

  async getUserByEmail(email: string): Promise<UserProfile | undefined> {
    await this.init();
    const normalized = email.trim().toLowerCase();
    return this.state.users.find((u) => u.collegeEmail === normalized);
  }

  async getUserByMobile(mobileNumber: string): Promise<UserProfile | undefined> {
    await this.init();
    const normalized = mobileNumber.replace(/[\s-]/g, '');
    return this.state.users.find((u) => u.mobileNumber.replace(/[\s-]/g, '') === normalized);
  }

  async addUser(user: UserProfile): Promise<void> {
    await this.init();
    this.state.users.push(user);
    await this.persist();
  }

  async updateUserPassword(userId: string, passwordHash: string, passwordSalt: string): Promise<void> {
    await this.init();
    const user = this.state.users.find((u) => u.id === userId);
    if (!user) return;
    user.passwordHash = passwordHash;
    user.passwordSalt = passwordSalt;
    user.updatedAt = new Date().toISOString();
    await this.persist();
  }

  async listAdminUsers(): Promise<UserProfile[]> {
    await this.init();
    return this.state.users.filter((u) => u.role === 'admin');
  }

  // OTP challenges
  async getOtpChallenge(channel: 'email' | 'sms', target: string): Promise<OtpChallengeRecord | undefined> {
    await this.init();
    return this.state.otpChallenges.find((c) => c.channel === channel && c.target === target);
  }

  async upsertOtpChallenge(record: OtpChallengeRecord): Promise<void> {
    await this.init();
    const idx = this.state.otpChallenges.findIndex(
      (c) => c.channel === record.channel && c.target === record.target
    );
    if (idx === -1) {
      this.state.otpChallenges.push(record);
    } else {
      this.state.otpChallenges[idx] = record;
    }
    await this.persist();
  }

  async deleteOtpChallenge(id: string): Promise<void> {
    await this.init();
    this.state.otpChallenges = this.state.otpChallenges.filter((c) => c.id !== id);
    await this.persist();
  }

  // Items & Images
  async listReports(kind?: 'lost' | 'found'): Promise<ItemReport[]> {
    await this.init();
    const items = kind ? this.state.items.filter((r) => r.kind === kind) : this.state.items;
    return [...items].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  }

  async getReportById(id: string): Promise<ItemReport | undefined> {
    await this.init();
    return this.state.items.find((r) => r.id === id);
  }

  async addReport(report: ItemReport, imageRecord?: ItemImageRecord): Promise<void> {
    await this.init();
    this.state.items.unshift(report);
    if (imageRecord) {
      this.state.itemImages.unshift(imageRecord);
    }
    await this.persist();
  }

  async updateReport(id: string, patch: Partial<ItemReport>): Promise<ItemReport | undefined> {
    await this.init();
    const index = this.state.items.findIndex((r) => r.id === id);
    if (index === -1) return undefined;
    const updated: ItemReport = {
      ...this.state.items[index],
      ...patch,
      updatedAt: new Date().toISOString()
    };
    this.state.items[index] = updated;
    await this.persist();
    return updated;
  }

  // Matches
  async listMatches(): Promise<MatchCandidate[]> {
    await this.init();
    return [...this.state.matches].sort((a, b) => b.score - a.score);
  }

  async getMatchById(id: string): Promise<MatchCandidate | undefined> {
    await this.init();
    return this.state.matches.find((m) => m.id === id);
  }

  async findMatchForPair(lostItemId: string, foundItemId: string): Promise<MatchCandidate | undefined> {
    await this.init();
    return this.state.matches.find(
      (m) => m.lostItemId === lostItemId && m.foundItemId === foundItemId
    );
  }

  async upsertMatch(match: MatchCandidate): Promise<void> {
    await this.init();
    const index = this.state.matches.findIndex((m) => m.id === match.id);
    if (index === -1) {
      this.state.matches.unshift(match);
    } else {
      this.state.matches[index] = match;
    }
    await this.persist();
  }

  async listEnrichedMatches(): Promise<EnrichedMatchCandidate[]> {
    await this.init();
    const matches = await this.listMatches();
    const enriched: EnrichedMatchCandidate[] = [];
    for (const match of matches) {
      const lost = this.state.items.find((r) => r.id === match.lostItemId);
      const found = this.state.items.find((r) => r.id === match.foundItemId);
      if (!lost || !found) continue;
      const unlocked = match.status === 'approved' || match.status === 'recovered';
      enriched.push({
        ...match,
        lostItem: toPublicReport(lost),
        foundItem: toPublicReport(found),
        unlockedFinderContact: unlocked ? found.reporterContact : null
      });
    }
    return enriched;
  }

  async getEnrichedMatchById(id: string): Promise<EnrichedMatchCandidate | undefined> {
    const all = await this.listEnrichedMatches();
    return all.find((m) => m.id === id);
  }

  // Notifications with deduplication
  async listNotificationsForUser(userId: string, isAdmin: boolean): Promise<DetectiveNotification[]> {
    await this.init();
    const list = isAdmin
      ? this.state.notifications
      : this.state.notifications.filter((n) => n.recipientUserId === userId);
    return [...list].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  }

  async addNotificationUnique(notification: DetectiveNotification): Promise<boolean> {
    await this.init();
    const exists = this.state.notifications.some((n) => n.dedupeKey === notification.dedupeKey);
    if (exists) return false;
    this.state.notifications.unshift(notification);
    await this.persist();
    return true;
  }

  async markNotificationRead(
    id: string,
    userId: string,
    isAdmin: boolean
  ): Promise<DetectiveNotification | undefined> {
    await this.init();
    const target = this.state.notifications.find((n) => n.id === id);
    if (!target) return undefined;
    if (!isAdmin && target.recipientUserId !== userId) return undefined;
    target.read = true;
    await this.persist();
    return target;
  }

  // Agent Audit Logs
  async addAgentLog(log: AgentLogRecord): Promise<void> {
    await this.init();
    this.state.agentLogs.unshift(log);
    if (this.state.agentLogs.length > 500) {
      this.state.agentLogs = this.state.agentLogs.slice(0, 500);
    }
    await this.persist();
  }

  async listAgentLogs(): Promise<AgentLogRecord[]> {
    await this.init();
    return [...this.state.agentLogs].sort(
      (a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)
    );
  }

  async getDashboardSummary(): Promise<DashboardSummary> {
    await this.init();
    return {
      totalLostItems: this.state.items.filter((i) => i.kind === 'lost').length,
      totalFoundItems: this.state.items.filter((i) => i.kind === 'found').length,
      potentialMatches: this.state.matches.filter(
        (m) => m.status !== 'rejected' && m.status !== 'recovered'
      ).length,
      recoveredItems: this.state.matches.filter((m) => m.status === 'recovered').length,
      pendingAdminApprovals: this.state.matches.filter((m) => m.status === 'claim_submitted')
        .length,
      demoCount: this.state.items.filter((i) => i.isDemo).length
    };
  }
}
