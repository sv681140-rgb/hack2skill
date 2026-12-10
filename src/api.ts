import type {
  CampusZone,
  DetectiveNotification,
  EnrichedMatchCandidate,
  ItemCategory,
  PublicItemReport
} from '../shared/types.js';

export interface MetaResponse {
  zones: CampusZone[];
  categories: Array<{ value: ItemCategory; label: string }>;
  geminiConfigured: boolean;
  storageBackend: 'gcs' | 'local';
}

async function handleJson<T>(res: Response): Promise<T> {
  const data = (await res.json()) as T & { error?: string; details?: string[] };
  if (!res.ok) {
    const detailText = data.details?.length ? ` ${data.details.join(' ')}` : '';
    throw new Error((data.error || `Request failed (${res.status})`) + detailText);
  }
  return data;
}

export async function fetchMeta(): Promise<MetaResponse> {
  return handleJson<MetaResponse>(await fetch('/api/meta'));
}

export async function fetchReports(kind?: 'lost' | 'found'): Promise<PublicItemReport[]> {
  const url = kind ? `/api/reports?kind=${kind}` : '/api/reports';
  const data = await handleJson<{ reports: PublicItemReport[] }>(await fetch(url));
  return data.reports;
}

export async function createReport(formData: FormData): Promise<{
  report: PublicItemReport;
  newMatches: EnrichedMatchCandidate[];
}> {
  return handleJson(
    await fetch('/api/reports', {
      method: 'POST',
      body: formData
    })
  );
}

export async function fetchMatches(): Promise<EnrichedMatchCandidate[]> {
  const data = await handleJson<{ matches: EnrichedMatchCandidate[] }>(await fetch('/api/matches'));
  return data.matches;
}

export async function triggerMatchScan(): Promise<{
  newMatchesCount: number;
  matches: EnrichedMatchCandidate[];
}> {
  return handleJson(
    await fetch('/api/matches/scan', {
      method: 'POST'
    })
  );
}

export async function submitClaim(
  matchId: string,
  payload: {
    claimantName: string;
    claimantContact: string;
    answers: Array<{ questionId: string; answer: string }>;
    additionalProof: string;
  }
): Promise<EnrichedMatchCandidate> {
  const data = await handleJson<{ match: EnrichedMatchCandidate }>(
    await fetch(`/api/matches/${encodeURIComponent(matchId)}/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    })
  );
  return data.match;
}

export async function confirmRecovery(
  matchId: string,
  handoffCode: string
): Promise<EnrichedMatchCandidate> {
  const data = await handleJson<{ match: EnrichedMatchCandidate }>(
    await fetch(`/api/matches/${encodeURIComponent(matchId)}/recover`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ handoffCode })
    })
  );
  return data.match;
}

export async function fetchNotifications(): Promise<DetectiveNotification[]> {
  const data = await handleJson<{ notifications: DetectiveNotification[] }>(
    await fetch('/api/notifications')
  );
  return data.notifications;
}

export async function markNotificationRead(id: string): Promise<DetectiveNotification> {
  const data = await handleJson<{ notification: DetectiveNotification }>(
    await fetch(`/api/notifications/${encodeURIComponent(id)}/read`, {
      method: 'PATCH'
    })
  );
  return data.notification;
}
