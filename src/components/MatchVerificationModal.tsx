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

const BAND_LABEL: Record<EnrichedMatchCandidate['band'], string> = {
  strong_potential_match: 'Strong Potential Match (85–100)',
  possible_match: 'Possible Match (65–84)',
  low_confidence_match: 'Low-Confidence Match (<65)'
};

export function MatchVerificationModal({
  match,
  onClose,
  onUpdated
}: MatchVerificationModalProps) {
  const [answers, setAnswers] = useState<Record<string, string>>(() =>
    Object.fromEntries(match.questions.map((q) => [q.id, '']))
  );
  const [additionalProof, setAdditionalProof] = useState('');
  const [handoffCodeInput, setHandoffCodeInput] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') onClose();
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
        answers: match.questions.map((q) => ({
          questionId: q.id,
          answer: answers[q.id] ?? ''
        })),
        additionalProof
      });
      onUpdated(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to submit verification answers.');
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
  const canSubmitClaim =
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
            <div className="tag-row">
              <span className={`badge badge-${match.status}`}>
                {match.status.replace('_', ' ')} • {match.score}/100
              </span>
              {match.isDemo && <span className="badge badge-demo">Demo Sample</span>}
            </div>
            <h2 id="match-modal-title" style={{ margin: '0.45rem 0 0' }}>
              {BAND_LABEL[match.band]}
            </h2>
          </div>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={onClose}
            aria-label="Close match inspection modal"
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
            <span className="badge badge-lost">Lost Item</span>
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
              <strong>Color / Brand:</strong> {match.lostItem.color} •{' '}
              {match.lostItem.brand || 'Unspecified'}
            </p>
            <p className="muted" style={{ margin: 0 }}>
              <strong>Where:</strong> {lostZone.name} — {match.lostItem.locationDetail}
            </p>
            <p className="muted" style={{ margin: 0 }}>
              <strong>When:</strong> {new Date(match.lostItem.occurredAt).toLocaleString()}
            </p>
          </article>

          <article className="card">
            <span className="badge badge-found">Found Item</span>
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
              <strong>Color / Brand:</strong> {match.foundItem.color} •{' '}
              {match.foundItem.brand || 'Unspecified'}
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
          <p style={{ margin: '0 0 0.4rem' }}>
            <strong>Attribute-Based Match Explanation:</strong> {match.explanation.summary}
          </p>
          {match.explanation.similarCharacteristics.length > 0 && (
            <p style={{ margin: '0.2rem 0' }}>
              <strong>Similarities:</strong> {match.explanation.similarCharacteristics.join(' • ')}
            </p>
          )}
          {match.explanation.differences.length > 0 && (
            <p style={{ margin: '0.2rem 0' }}>
              <strong>Differences:</strong> {match.explanation.differences.join(' • ')}
            </p>
          )}
          {match.explanation.missingInformation.length > 0 && (
            <p style={{ margin: '0.2rem 0' }}>
              <strong>Missing Information:</strong> {match.explanation.missingInformation.join(' • ')}
            </p>
          )}
          <p style={{ margin: '0.35rem 0 0', fontSize: '0.84rem' }}>
            <strong>Limitation:</strong> {match.explanation.confidenceLimitations}
          </p>
        </div>

        <div className="score-bars" style={{ marginBottom: '1.15rem' }}>
          {[
            ['Visual Attributes (30%)', match.scoreBreakdown.visualAttributes],
            ['Description (25%)', match.scoreBreakdown.description],
            ['Category (15%)', match.scoreBreakdown.category],
            ['Color & Brand (10%)', match.scoreBreakdown.colorAndBrand],
            ['Location Proximity (10%)', match.scoreBreakdown.locationProximity],
            ['Date/Time Proximity (10%)', match.scoreBreakdown.dateTimeProximity]
          ].map(([label, val]) => (
            <div key={String(label)}>
              <div className="score-bar-label">
                <span>{label}</span>
                <span>{val}%</span>
              </div>
              <div className="progress-track">
                <div className="progress-fill" style={{ width: `${val}%` }} />
              </div>
            </div>
          ))}
        </div>

        {match.status === 'claim_submitted' && match.evaluation && (
          <div className="alert alert-warning" role="status">
            <strong>Awaiting Administrator Review:</strong> Your verification answers were evaluated (
            {match.evaluation.aiRecommendation.replace('_', ' ')},{' '}
            {Math.round(match.evaluation.confidence * 100)}% AI confidence). An administrator must
            approve ownership before handover.
          </div>
        )}

        {match.status === 'rejected' && (
          <div className="alert alert-error" role="status">
            <strong>Claim Not Approved:</strong> Previous verification was rejected. You may submit
            updated details below if you have stronger proof.
          </div>
        )}

        {match.status === 'approved' && match.recovery && (
          <section className="card" style={{ background: '#ecfdf5', borderColor: '#6ee7b7' }}>
            <h3 className="card-title">
              <KeyRound size={18} aria-hidden="true" /> Administrator Approved — Ready for Pickup
            </h3>
            <p style={{ margin: 0 }}>
              <strong>Handoff Code:</strong> <code>{match.recovery.handoffCode}</code>
            </p>
            <p style={{ margin: 0 }}>
              <strong>Pickup Desk:</strong> {match.recovery.handoffDesk}
            </p>
            {match.unlockedFinderContact && (
              <p style={{ margin: 0 }}>
                <strong>Finder / Desk Contact:</strong> {match.unlockedFinderContact}
              </p>
            )}
            <form onSubmit={handleRecoverySubmit} style={{ marginTop: '0.5rem' }}>
              <div className="field">
                <label htmlFor="handoff-code-confirm">
                  Confirm Handoff Code After Physical Recovery
                </label>
                <input
                  id="handoff-code-confirm"
                  type="text"
                  required
                  placeholder={match.recovery.handoffCode}
                  value={handoffCodeInput}
                  onChange={(e) => setHandoffCodeInput(e.target.value)}
                />
              </div>
              <button type="submit" className="btn btn-primary" disabled={submitting}>
                <CheckCircle2 size={16} aria-hidden="true" />
                {submitting ? 'Confirming...' : 'Mark Item Recovered'}
              </button>
            </form>
          </section>
        )}

        {match.status === 'recovered' && match.recovery && (
          <div className="alert alert-success" role="status">
            <strong>Item Recovered:</strong> Case closed on{' '}
            {new Date(match.recovery.recoveredAt ?? match.updatedAt).toLocaleString()} via handoff
            code <code>{match.recovery.handoffCode}</code>.
          </div>
        )}

        {canSubmitClaim && (
          <form onSubmit={handleVerifySubmit}>
            <h3 style={{ fontSize: '1.05rem', marginBottom: '0.5rem' }}>
              <ShieldCheck size={18} aria-hidden="true" /> Private Ownership Verification
            </h3>
            <p className="muted" style={{ marginTop: 0 }}>
              Answer privately. Your responses are reviewed by the Verification Agent and an
              administrator (never share passwords or OTPs).
            </p>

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
                placeholder="Any unique marks, contents, or purchase receipt reference..."
                value={additionalProof}
                onChange={(e) => setAdditionalProof(e.target.value)}
              />
            </div>

            <button type="submit" className="btn btn-primary" disabled={submitting}>
              <ShieldCheck size={16} aria-hidden="true" />
              {submitting ? 'Submitting Claim...' : 'Submit Claim for Admin Review'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
