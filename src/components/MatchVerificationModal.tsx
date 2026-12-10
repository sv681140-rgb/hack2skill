import { useEffect, useState, type FormEvent } from 'react';
import { CheckCircle2, KeyRound, ShieldCheck, X } from 'lucide-react';
import { findZoneById } from '../../shared/locations.js';
import type { EnrichedMatchCandidate } from '../../shared/types.js';
import { confirmRecovery, submitClaim } from '../api.js';

interface MatchVerificationModalProps {
  match: EnrichedMatchCandidate;
  onClose: () => void;
  onUpdated: (updated: EnrichedMatchCandidate) => void;
}

export function MatchVerificationModal({
  match,
  onClose,
  onUpdated
}: MatchVerificationModalProps) {
  const [claimantName, setClaimantName] = useState(match.lostItem.reporterName);
  const [claimantContact, setClaimantContact] = useState('');
  const [answers, setAnswers] = useState<Record<string, string>>(() =>
    Object.fromEntries(match.questions.map((q) => [q.id, '']))
  );
  const [additionalProof, setAdditionalProof] = useState('');
  const [handoffCodeInput, setHandoffCodeInput] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        onClose();
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  async function handleVerifySubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const updated = await submitClaim(match.id, {
        claimantName,
        claimantContact,
        answers: match.questions.map((q) => ({
          questionId: q.id,
          answer: answers[q.id] ?? ''
        })),
        additionalProof
      });
      onUpdated(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Verification request failed.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleRecoverySubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const updated = await confirmRecovery(match.id, handoffCodeInput);
      onUpdated(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to confirm recovery.');
    } finally {
      setSubmitting(false);
    }
  }

  const lostZone = findZoneById(match.lostItem.locationZone);
  const foundZone = findZoneById(match.foundItem.locationZone);
  const canVerify =
    match.status === 'candidate' ||
    match.status === 'verification_pending' ||
    match.status === 'rejected';

  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="modal-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="match-modal-title"
      >
        <div className="modal-header">
          <div>
            <span className={`badge badge-${match.status}`}>
              {match.status.replace('_', ' ')} • {match.score}% Match
            </span>
            <h2 id="match-modal-title" style={{ margin: '0.4rem 0 0' }}>
              Detective Case Inspection
            </h2>
          </div>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={onClose}
            aria-label="Close case inspection dialog"
          >
            <X size={16} aria-hidden="true" /> Close
          </button>
        </div>

        {error && (
          <div className="alert alert-error" role="alert">
            {error}
          </div>
        )}

        <div className="form-grid" style={{ marginBottom: '1rem' }}>
          <article className="card">
            <span className="badge badge-lost">Lost Report</span>
            <h3 className="card-title">{match.lostItem.title}</h3>
            {match.lostItem.imageUrl && (
              <img
                src={match.lostItem.imageUrl}
                alt={`Lost item: ${match.lostItem.title}`}
                className="item-thumb"
              />
            )}
            <p className="muted" style={{ margin: 0 }}>
              {match.lostItem.description}
            </p>
            <p className="muted" style={{ margin: 0 }}>
              <strong>Where:</strong> {lostZone.name} — {match.lostItem.locationDetail}
            </p>
            <p className="muted" style={{ margin: 0 }}>
              <strong>When:</strong> {new Date(match.lostItem.occurredAt).toLocaleString()}
            </p>
          </article>

          <article className="card">
            <span className="badge badge-found">Found Report</span>
            <h3 className="card-title">{match.foundItem.title}</h3>
            {match.foundItem.imageUrl && (
              <img
                src={match.foundItem.imageUrl}
                alt={`Found item: ${match.foundItem.title}`}
                className="item-thumb"
              />
            )}
            <p className="muted" style={{ margin: 0 }}>
              {match.foundItem.description}
            </p>
            <p className="muted" style={{ margin: 0 }}>
              <strong>Where:</strong> {foundZone.name} — {match.foundItem.locationDetail}
            </p>
            <p className="muted" style={{ margin: 0 }}>
              <strong>When:</strong> {new Date(match.foundItem.occurredAt).toLocaleString()}
            </p>
          </article>
        </div>

        <div className="alert alert-info">
          <strong>Detective Reasoning:</strong> {match.reasoning}
        </div>

        <section aria-label="Agentic workflow trace" style={{ marginBottom: '1.25rem' }}>
          <h3 style={{ fontSize: '1rem', marginBottom: '0.4rem' }}>Agentic Workflow Trace</h3>
          <ol className="trace-list">
            {match.agentTrace.map((entry, idx) => (
              <li key={`${entry.step}-${idx}`} className="trace-item">
                <strong>{entry.step}</strong> ({entry.agentRole}): {entry.summary}
              </li>
            ))}
          </ol>
        </section>

        {match.evaluation && (
          <div
            className={`alert ${match.evaluation.verified ? 'alert-success' : 'alert-error'}`}
            role="status"
          >
            <strong>
              Verification Verdict ({Math.round(match.evaluation.confidence * 100)}% confidence):
            </strong>{' '}
            {match.evaluation.reasoning}
          </div>
        )}

        {match.status === 'verified' && match.handoffCode && (
          <section className="card" style={{ borderColor: '#6ee7b7', background: '#ecfdf5' }}>
            <h3 className="card-title">
              <KeyRound size={18} aria-hidden="true" /> Recovery Handoff Unlocked
            </h3>
            <p style={{ margin: 0 }}>
              <strong>Handoff Code:</strong> <code>{match.handoffCode}</code>
            </p>
            <p style={{ margin: 0 }}>
              <strong>Pickup Desk:</strong> {match.handoffDesk}
            </p>
            {match.unlockedFinderContact && (
              <p style={{ margin: 0 }}>
                <strong>Finder / Desk Contact:</strong> {match.unlockedFinderContact}
              </p>
            )}
            <form onSubmit={handleRecoverySubmit} style={{ marginTop: '0.5rem' }}>
              <div className="field">
                <label htmlFor="handoff-code-confirm">
                  Enter Handoff Code to Confirm Physical Recovery
                </label>
                <input
                  id="handoff-code-confirm"
                  type="text"
                  required
                  placeholder={match.handoffCode}
                  value={handoffCodeInput}
                  onChange={(e) => setHandoffCodeInput(e.target.value)}
                />
              </div>
              <button type="submit" className="btn btn-primary" disabled={submitting}>
                <CheckCircle2 size={16} aria-hidden="true" />
                {submitting ? 'Confirming...' : 'Confirm Item Recovered'}
              </button>
            </form>
          </section>
        )}

        {match.status === 'recovered' && (
          <div className="alert alert-success" role="status">
            <strong>Case Closed:</strong> Belonging verified and physically recovered via handoff code{' '}
            <code>{match.handoffCode}</code>.
          </div>
        )}

        {canVerify && (
          <form onSubmit={handleVerifySubmit}>
            <h3 style={{ fontSize: '1.05rem', marginBottom: '0.6rem' }}>
              <ShieldCheck size={18} aria-hidden="true" /> Ownership Verification Challenge
            </h3>
            <div className="form-grid">
              <div className="field">
                <label htmlFor="claimant-name">Claimant Name *</label>
                <input
                  id="claimant-name"
                  type="text"
                  required
                  value={claimantName}
                  onChange={(e) => setClaimantName(e.target.value)}
                />
              </div>
              <div className="field">
                <label htmlFor="claimant-contact">Claimant Contact *</label>
                <input
                  id="claimant-contact"
                  type="text"
                  required
                  placeholder="email or phone"
                  value={claimantContact}
                  onChange={(e) => setClaimantContact(e.target.value)}
                />
              </div>
            </div>

            {match.questions.map((question) => (
              <div className="field" key={question.id}>
                <label htmlFor={`verify-${question.id}`}>{question.prompt} *</label>
                <input
                  id={`verify-${question.id}`}
                  type="text"
                  required
                  value={answers[question.id] ?? ''}
                  onChange={(e) =>
                    setAnswers((prev) => ({ ...prev, [question.id]: e.target.value }))
                  }
                />
              </div>
            ))}

            <div className="field">
              <label htmlFor="additional-proof">Additional Ownership Proof (optional)</label>
              <textarea
                id="additional-proof"
                rows={2}
                placeholder="Any extra private marks, serial digits, or contents inside..."
                value={additionalProof}
                onChange={(e) => setAdditionalProof(e.target.value)}
              />
            </div>

            <button type="submit" className="btn btn-primary" disabled={submitting}>
              <ShieldCheck size={16} aria-hidden="true" />
              {submitting ? 'Evaluating Claim...' : 'Submit Verification Answers'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
