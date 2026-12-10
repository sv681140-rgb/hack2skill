import { useEffect, useState } from 'react';
import { Check, ClipboardList, RefreshCw, ShieldAlert, XCircle } from 'lucide-react';
import {
  adminApproveClaim,
  adminRejectClaim,
  confirmRecovery,
  fetchAdminOverview,
  type AdminOverviewResponse
} from '../api.js';

interface AdminDashboardProps {
  onUpdated: () => Promise<void>;
}

export function AdminDashboard({ onUpdated }: AdminDashboardProps) {
  const [data, setData] = useState<AdminOverviewResponse | null>(null);
  const [notesByMatch, setNotesByMatch] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  async function load() {
    try {
      const overview = await fetchAdminOverview();
      setData(overview);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load admin overview.');
    }
  }

  useEffect(() => {
    void load();
  }, []);

  async function handleDecision(matchId: string, decision: 'approve' | 'reject') {
    setBusyId(matchId);
    setError(null);
    try {
      const notes = notesByMatch[matchId] ?? '';
      if (decision === 'approve') {
        await adminApproveClaim(matchId, notes);
      } else {
        await adminRejectClaim(matchId, notes);
      }
      await load();
      await onUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Admin decision failed.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleAdminRecover(matchId: string, handoffCode: string) {
    setBusyId(matchId);
    setError(null);
    try {
      await confirmRecovery(matchId, handoffCode);
      await load();
      await onUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Recovery confirmation failed.');
    } finally {
      setBusyId(null);
    }
  }

  if (!data && !error) {
    return <div className="card">Loading Administrator Review Console...</div>;
  }

  const pendingClaims = data?.matches.filter((m) => m.status === 'claim_submitted') ?? [];
  const approvedHandoffs = data?.matches.filter((m) => m.status === 'approved') ?? [];

  return (
    <section aria-labelledby="admin-heading">
      <div className="section-header">
        <div>
          <h2 id="admin-heading">Administrator Review &amp; Audit Console</h2>
          <p className="muted">
            Server-enforced admin actions: review ownership claims, approve handovers, inspect
            unresolved items, and audit multi-agent logs.
          </p>
        </div>
        <button type="button" className="btn btn-secondary" onClick={() => void load()}>
          <RefreshCw size={15} aria-hidden="true" /> Refresh Console
        </button>
      </div>

      {error && (
        <div className="alert alert-error" role="alert">
          {error}
        </div>
      )}

      {data && (
        <>
          <div className="kpi-grid">
            <div className="kpi-card">
              <div className="kpi-value">{pendingClaims.length}</div>
              <div className="kpi-label">Claims Awaiting Approval</div>
            </div>
            <div className="kpi-card">
              <div className="kpi-value">{approvedHandoffs.length}</div>
              <div className="kpi-label">Approved Pending Pickup</div>
            </div>
            <div className="kpi-card">
              <div className="kpi-value">{data.unresolvedReports.length}</div>
              <div className="kpi-label">Unresolved Reports</div>
            </div>
            <div className="kpi-card">
              <div className="kpi-value">{data.agentLogs.length}</div>
              <div className="kpi-label">Agent Audit Records</div>
            </div>
          </div>

          <h3 style={{ marginBottom: '0.6rem' }}>Ownership Claims Awaiting Human Approval</h3>
          {pendingClaims.length === 0 ? (
            <div className="card" style={{ marginBottom: '1.5rem' }}>
              <p className="muted" style={{ margin: 0 }}>
                No claims currently awaiting administrator review.
              </p>
            </div>
          ) : (
            <div className="grid-cards" style={{ marginBottom: '1.5rem' }}>
              {pendingClaims.map((match) => (
                <article key={match.id} className="card">
                  <div className="tag-row">
                    <span className="badge badge-claim_submitted">Claim Submitted</span>
                    <span className="badge badge-found">{match.score}/100 Match</span>
                  </div>
                  <h4 className="card-title">{match.lostItem.title}</h4>
                  <p className="muted" style={{ margin: 0 }}>
                    <strong>Claimant:</strong> {match.submission?.claimantName} (
                    {match.submission?.claimantContact})
                  </p>
                  {match.evaluation && (
                    <div className="alert alert-info" style={{ margin: 0 }}>
                      <strong>AI Evaluation ({match.evaluation.aiRecommendation}):</strong>{' '}
                      {match.evaluation.reasoning}
                      {match.evaluation.flaggedConcerns.length > 0 && (
                        <div>
                          <ShieldAlert size={14} aria-hidden="true" />{' '}
                          {match.evaluation.flaggedConcerns.join(' ')}
                        </div>
                      )}
                    </div>
                  )}
                  <div style={{ fontSize: '0.86rem' }}>
                    <strong>Submitted Answers:</strong>
                    <ul style={{ margin: '0.35rem 0', paddingLeft: '1.1rem' }}>
                      {match.questions.map((q) => {
                        const ans =
                          match.submission?.answers.find((a) => a.questionId === q.id)?.answer ??
                          '—';
                        return (
                          <li key={q.id}>
                            <em>{q.prompt}</em>: {ans}
                          </li>
                        );
                      })}
                    </ul>
                  </div>

                  <div className="field" style={{ marginBottom: '0.4rem' }}>
                    <label htmlFor={`admin-note-${match.id}`}>Admin Review Notes</label>
                    <input
                      id={`admin-note-${match.id}`}
                      type="text"
                      placeholder="Reason for approval or rejection..."
                      value={notesByMatch[match.id] ?? ''}
                      onChange={(e) =>
                        setNotesByMatch((prev) => ({ ...prev, [match.id]: e.target.value }))
                      }
                    />
                  </div>

                  <div className="tag-row">
                    <button
                      type="button"
                      className="btn btn-primary"
                      disabled={busyId === match.id}
                      onClick={() => void handleDecision(match.id, 'approve')}
                    >
                      <Check size={15} aria-hidden="true" /> Approve Handover
                    </button>
                    <button
                      type="button"
                      className="btn btn-danger"
                      disabled={busyId === match.id}
                      onClick={() => void handleDecision(match.id, 'reject')}
                    >
                      <XCircle size={15} aria-hidden="true" /> Reject Claim
                    </button>
                  </div>
                </article>
              ))}
            </div>
          )}

          {approvedHandoffs.length > 0 && (
            <>
              <h3 style={{ marginBottom: '0.6rem' }}>Approved Claims Pending Handover</h3>
              <div className="grid-cards" style={{ marginBottom: '1.5rem' }}>
                {approvedHandoffs.map((match) => (
                  <article key={match.id} className="card">
                    <span className="badge badge-approved">
                      Approved • {match.recovery?.handoffCode}
                    </span>
                    <h4 className="card-title">{match.lostItem.title}</h4>
                    <p className="muted" style={{ margin: 0 }}>
                      Desk: {match.recovery?.handoffDesk} • Claimant:{' '}
                      {match.submission?.claimantName}
                    </p>
                    {match.recovery && (
                      <button
                        type="button"
                        className="btn btn-primary"
                        disabled={busyId === match.id}
                        onClick={() =>
                          void handleAdminRecover(match.id, match.recovery!.handoffCode)
                        }
                      >
                        Mark Item Recovered
                      </button>
                    )}
                  </article>
                ))}
              </div>
            </>
          )}

          <h3 style={{ marginBottom: '0.6rem' }}>
            <ClipboardList size={18} aria-hidden="true" /> Multi-Agent Audit Logs
          </h3>
          <div className="card">
            {data.agentLogs.length === 0 ? (
              <p className="muted" style={{ margin: 0 }}>
                No agent logs recorded yet.
              </p>
            ) : (
              <ul style={{ margin: 0, paddingLeft: '1.1rem', display: 'grid', gap: '0.45rem' }}>
                {data.agentLogs.slice(0, 25).map((log) => (
                  <li key={log.id} style={{ fontSize: '0.88rem' }}>
                    <strong>[{log.agentName}]</strong> {log.action} ({log.status}) — {log.detail}{' '}
                    <span className="muted">({new Date(log.createdAt).toLocaleString()})</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </>
      )}
    </section>
  );
}
