import type {
  AgentLogRecord,
  CampusZone,
  DashboardSummary,
  DetectiveNotification,
  EnrichedMatchCandidate,
  ItemCategory,
  OtpCapabilities,
  PublicItemReport,
  PublicUser
} from '../shared/types.js';

export interface MetaResponse {
  zones: CampusZone[];
  categories: Array<{ value: ItemCategory; label: string }>;
  geminiConfigured: boolean;
  storageBackend: 'gcs' | 'local';
  otpCapabilities: OtpCapabilities;
}

export interface DashboardResponse {
  summary: DashboardSummary;
  recentItems: PublicItemReport[];
  matches: EnrichedMatchCandidate[];
  notifications: DetectiveNotification[];
}

export interface AdminOverviewResponse {
  summary: DashboardSummary;
  reports: PublicItemReport[];
  unresolvedReports: PublicItemReport[];
  matches: EnrichedMatchCandidate[];
  agentLogs: AgentLogRecord[];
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
  return handleJson<MetaResponse>(await fetch('/api/meta', { credentials: 'same-origin' }));
}

export async function fetchCurrentUser(): Promise<PublicUser | null> {
  const data = await handleJson<{ user: PublicUser | null }>(
    await fetch('/api/auth/me', { credentials: 'same-origin' })
  );
  return data.user;
}

export async function loginWithPassword(payload: {
  collegeEmail: string;
  password: string;
}): Promise<PublicUser> {
  const data = await handleJson<{ user: PublicUser }>(
    await fetch('/api/auth/login', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    })
  );
  return data.user;
}

export async function registerStudent(payload: {
  fullName: string;
  collegeEmail: string;
  studentId: string;
  mobileNumber: string;
  password: string;
  confirmPassword: string;
}): Promise<PublicUser> {
  const data = await handleJson<{ user: PublicUser }>(
    await fetch('/api/auth/register', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    })
  );
  return data.user;
}

export async function logoutSession(): Promise<void> {
  await handleJson<{ ok: boolean }>(
    await fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' })
  );
}

export async function requestOtp(payload: {
  channel: 'email' | 'sms';
  target: string;
  purpose: 'login' | 'password_reset';
}): Promise<{ sent: boolean; expiresInSeconds: number; resendCooldownSeconds: number }> {
  return handleJson(
    await fetch('/api/auth/otp/request', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    })
  );
}

export async function resetPasswordWithOtp(payload: {
  channel: 'email' | 'sms';
  target: string;
  otpCode: string;
  newPassword: string;
  confirmPassword: string;
}): Promise<{ ok: boolean; message: string }> {
  return handleJson(
    await fetch('/api/auth/otp/reset-password', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    })
  );
}

export async function fetchDashboard(): Promise<DashboardResponse> {
  return handleJson<DashboardResponse>(
    await fetch('/api/dashboard', { credentials: 'same-origin' })
  );
}

export async function fetchReports(kind?: 'lost' | 'found'): Promise<PublicItemReport[]> {
  const url = kind ? `/api/reports?kind=${kind}` : '/api/reports';
  const data = await handleJson<{ reports: PublicItemReport[] }>(
    await fetch(url, { credentials: 'same-origin' })
  );
  return data.reports;
}

export async function createReport(formData: FormData): Promise<{
  report: PublicItemReport;
  newMatches: EnrichedMatchCandidate[];
}> {
  return handleJson(
    await fetch('/api/reports', {
      method: 'POST',
      credentials: 'same-origin',
      body: formData
    })
  );
}

export async function fetchMatches(): Promise<EnrichedMatchCandidate[]> {
  const data = await handleJson<{ matches: EnrichedMatchCandidate[] }>(
    await fetch('/api/matches', { credentials: 'same-origin' })
  );
  return data.matches;
}

export async function triggerMatchScan(): Promise<{
  newMatchesCount: number;
  matches: EnrichedMatchCandidate[];
}> {
  return handleJson(
    await fetch('/api/matches/scan', {
      method: 'POST',
      credentials: 'same-origin'
    })
  );
}

export async function submitClaim(
  matchId: string,
  payload: {
    answers: Array<{ questionId: string; answer: string }>;
    additionalProof: string;
  }
): Promise<EnrichedMatchCandidate> {
  const data = await handleJson<{ match: EnrichedMatchCandidate }>(
    await fetch(`/api/matches/${encodeURIComponent(matchId)}/verify`, {
      method: 'POST',
      credentials: 'same-origin',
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
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ handoffCode })
    })
  );
  return data.match;
}

export async function markNotificationRead(id: string): Promise<DetectiveNotification> {
  const data = await handleJson<{ notification: DetectiveNotification }>(
    await fetch(`/api/notifications/${encodeURIComponent(id)}/read`, {
      method: 'PATCH',
      credentials: 'same-origin'
    })
  );
  return data.notification;
}

export async function fetchAdminOverview(): Promise<AdminOverviewResponse> {
  return handleJson<AdminOverviewResponse>(
    await fetch('/api/admin/overview', { credentials: 'same-origin' })
  );
}

export async function adminApproveClaim(
  matchId: string,
  adminNotes: string
): Promise<EnrichedMatchCandidate> {
  const data = await handleJson<{ match: EnrichedMatchCandidate }>(
    await fetch(`/api/admin/matches/${encodeURIComponent(matchId)}/approve`, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ adminNotes })
    })
  );
  return data.match;
}

export async function adminRejectClaim(
  matchId: string,
  adminNotes: string
): Promise<EnrichedMatchCandidate> {
  const data = await handleJson<{ match: EnrichedMatchCandidate }>(
    await fetch(`/api/admin/matches/${encodeURIComponent(matchId)}/reject`, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ adminNotes })
    })
  );
  return data.match;
}
