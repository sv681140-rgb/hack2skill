import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import type {
  DetectiveNotification,
  EnrichedMatchCandidate,
  ItemReport,
  MatchCandidate,
  PublicItemReport
} from '../shared/types.js';

interface PersistedState {
  reports: ItemReport[];
  matches: MatchCandidate[];
  notifications: DetectiveNotification[];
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
    id: 'rep-lost-sony-xm5',
    kind: 'lost',
    title: 'Sony WH-1000XM5 Matte Black Headphones',
    description:
      'Left my matte black Sony wireless over-ear headphones in a hard gray zip case near the power strip row during the morning briefing.',
    category: 'electronics',
    locationZone: 'main-auditorium',
    locationDetail: 'Row 4 left aisle seat near power outlet',
    occurredAt: threeHoursAgo,
    reporterName: 'Aarav Sharma',
    reporterContact: 'aarav.sharma@example.edu',
    secretDetails: 'Small blue NIAT sticker inside the case lid and a tiny scratch on the left earcup.',
    imageUrl: null,
    imageMimeType: null,
    aiAnalysis: {
      detectedCategory: 'electronics',
      primaryColors: ['black', 'gray'],
      brandOrModel: 'SONY',
      distinguishingFeatures: ['Hard zip carrying case', 'Over-ear wireless design'],
      conditionNotes: 'Good condition with minor case wear',
      summary: 'Sony WH-1000XM5 Matte Black Headphones in gray case',
      hiddenVerificationHints: ['Blue NIAT sticker inside case lid', 'Scratch on left earcup'],
      confidence: 0.92,
      source: 'heuristic'
    },
    status: 'matched',
    createdAt: twoHoursAgo,
    updatedAt: oneHourAgo
  };

  const foundHeadphones: ItemReport = {
    id: 'rep-found-black-headphones',
    kind: 'found',
    title: 'Black Sony Over-Ear Headphones in Gray Case',
    description:
      'Found black Sony wireless headphones tucked under a chair in the auditorium after the briefing session ended.',
    category: 'electronics',
    locationZone: 'main-auditorium',
    locationDetail: 'Near Stage Left / Row 4 exit',
    occurredAt: twoHoursAgo,
    reporterName: 'Priya Nair (Volunteer)',
    reporterContact: 'desk-block-a@example.edu',
    secretDetails: 'Blue NIAT sticker inside lid and slight scuff on left earcup.',
    imageUrl: null,
    imageMimeType: null,
    aiAnalysis: {
      detectedCategory: 'electronics',
      primaryColors: ['black', 'gray'],
      brandOrModel: 'SONY',
      distinguishingFeatures: ['Hard zip case', 'Over-ear wireless headphones'],
      conditionNotes: 'Minor scuff noted privately',
      summary: 'Black Sony Over-Ear Headphones in gray protective case',
      hiddenVerificationHints: ['Blue NIAT sticker inside lid', 'Scuff on left earcup'],
      confidence: 0.94,
      source: 'heuristic'
    },
    status: 'matched',
    createdAt: twoHoursAgo,
    updatedAt: oneHourAgo
  };

  const foundBottle: ItemReport = {
    id: 'rep-found-milton-flask',
    kind: 'found',
    title: 'Silver Milton Insulated Steel Water Bottle',
    description:
      'Found a 1-liter silver stainless steel Milton flask left on table 7 in the cafeteria during lunch setup.',
    category: 'water_bottle',
    locationZone: 'central-cafeteria',
    locationDetail: 'Table 7 near beverage counter',
    occurredAt: oneHourAgo,
    reporterName: 'Rohan Verma',
    reporterContact: 'rohan.verma@example.edu',
    secretDetails: 'Yellow hackathon badge lanyard tied around cap loop.',
    imageUrl: null,
    imageMimeType: null,
    aiAnalysis: {
      detectedCategory: 'water_bottle',
      primaryColors: ['silver'],
      brandOrModel: 'MILTON',
      distinguishingFeatures: ['Stainless steel body', 'Attached cap loop'],
      conditionNotes: 'Clean exterior',
      summary: 'Silver Milton 1L Stainless Steel Water Bottle',
      hiddenVerificationHints: ['Yellow lanyard tied to cap loop'],
      confidence: 0.89,
      source: 'heuristic'
    },
    status: 'open',
    createdAt: oneHourAgo,
    updatedAt: oneHourAgo
  };

  const sampleMatch: MatchCandidate = {
    id: 'match-demo-sony-01',
    lostItemId: lostHeadphones.id,
    foundItemId: foundHeadphones.id,
    score: 94,
    scoreBreakdown: {
      visualSemantic: 92,
      location: 100,
      temporal: 100,
      category: 100
    },
    reasoning:
      'Shared descriptive and visual markers (sony, black, headphones, gray, case) and matching brand (SONY). Location match: 100%, timeline plausibility: 100%.',
    status: 'verification_pending',
    questions: [
      {
        id: 'q-distinguishing',
        prompt: 'What sticker or hidden mark is inside the carrying case or on the earcup?',
        hintTopic: 'distinguishing_mark'
      },
      {
        id: 'q-brand-color',
        prompt: 'Confirm the exact brand, model series, and case color.',
        hintTopic: 'brand_and_color'
      }
    ],
    submission: null,
    evaluation: null,
    handoffCode: null,
    handoffDesk: 'Block A Reception Security Desk',
    agentTrace: [
      {
        step: 'Intake & Vision Analysis',
        agentRole: 'Intake Detective',
        summary: 'Extracted brand (SONY), colors (black, gray), and sealed private case clue.',
        timestamp: twoHoursAgo
      },
      {
        step: 'Spatial-Temporal Candidate Search',
        agentRole: 'Geo-Temporal Agent',
        summary: 'Matched Main Auditorium zone within 60 minutes after loss timestamp.',
        timestamp: oneHourAgo
      },
      {
        step: 'Ownership Challenge Issued',
        agentRole: 'Verification Agent',
        summary: 'Generated 2 non-leaking verification prompts awaiting claimant response.',
        timestamp: oneHourAgo
      }
    ],
    createdAt: oneHourAgo,
    updatedAt: oneHourAgo
  };

  const sampleNotification: DetectiveNotification = {
    id: 'notif-demo-01',
    recipientRole: 'owner',
    recipientName: 'Aarav Sharma',
    matchId: sampleMatch.id,
    itemId: lostHeadphones.id,
    title: 'Potential Match Found (94% Confidence)',
    message:
      'Detective AI matched your lost Sony WH-1000XM5 Headphones with a found item at Main Auditorium. Complete ownership verification to unlock pickup.',
    severity: 'action_required',
    read: false,
    createdAt: oneHourAgo
  };

  return {
    reports: [foundBottle, foundHeadphones, lostHeadphones],
    matches: [sampleMatch],
    notifications: [sampleNotification]
  };
}

export class DetectiveStore {
  private readonly filePath: string;
  private readonly seedSampleData: boolean;
  private state: PersistedState = { reports: [], matches: [], notifications: [] };
  private initialized = false;
  private writeQueue: Promise<void> = Promise.resolve();

  constructor(options: { dataDir: string; seedSampleData: boolean }) {
    this.filePath = path.join(options.dataDir, 'store.json');
    this.seedSampleData = options.seedSampleData;
  }

  async init(): Promise<void> {
    if (this.initialized) return;
    await fs.mkdir(path.dirname(this.filePath), { recursive: true });
    try {
      const raw = await fs.readFile(this.filePath, 'utf8');
      this.state = JSON.parse(raw) as PersistedState;
    } catch {
      this.state = this.seedSampleData
        ? createInitialSeedState()
        : { reports: [], matches: [], notifications: [] };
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

  async listReports(kind?: 'lost' | 'found'): Promise<ItemReport[]> {
    await this.init();
    const items = kind ? this.state.reports.filter((r) => r.kind === kind) : this.state.reports;
    return [...items].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  }

  async getReportById(id: string): Promise<ItemReport | undefined> {
    await this.init();
    return this.state.reports.find((r) => r.id === id);
  }

  async addReport(report: ItemReport): Promise<void> {
    await this.init();
    this.state.reports.unshift(report);
    await this.persist();
  }

  async updateReport(id: string, patch: Partial<ItemReport>): Promise<ItemReport | undefined> {
    await this.init();
    const index = this.state.reports.findIndex((r) => r.id === id);
    if (index === -1) return undefined;
    const updated: ItemReport = {
      ...this.state.reports[index],
      ...patch,
      updatedAt: new Date().toISOString()
    };
    this.state.reports[index] = updated;
    await this.persist();
    return updated;
  }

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
      const lost = this.state.reports.find((r) => r.id === match.lostItemId);
      const found = this.state.reports.find((r) => r.id === match.foundItemId);
      if (!lost || !found) continue;
      const unlocked = match.status === 'verified' || match.status === 'recovered';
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

  async listNotifications(): Promise<DetectiveNotification[]> {
    await this.init();
    return [...this.state.notifications].sort(
      (a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)
    );
  }

  async addNotification(notification: DetectiveNotification): Promise<void> {
    await this.init();
    this.state.notifications.unshift(notification);
    await this.persist();
  }

  async markNotificationRead(id: string): Promise<DetectiveNotification | undefined> {
    await this.init();
    const target = this.state.notifications.find((n) => n.id === id);
    if (!target) return undefined;
    target.read = true;
    await this.persist();
    return target;
  }
}
