import { useCallback, useEffect, useState } from 'react';
import {
  Bell,
  Clock,
  FilePlus2,
  MapPin,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles
} from 'lucide-react';
import { findZoneById } from '../shared/locations.js';
import type {
  DetectiveNotification,
  EnrichedMatchCandidate,
  PublicItemReport
} from '../shared/types.js';
import {
  fetchMatches,
  fetchMeta,
  fetchNotifications,
  fetchReports,
  markNotificationRead,
  triggerMatchScan,
  type MetaResponse
} from './api.js';
import { MatchVerificationModal } from './components/MatchVerificationModal.tsx';
import { NotificationsPanel } from './components/NotificationsPanel.tsx';
import { ReportForm } from './components/ReportForm.tsx';

type ActiveTab = 'matches' | 'report' | 'items' | 'notifications';

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('matches');
  const [meta, setMeta] = useState<MetaResponse | null>(null);
  const [reports, setReports] = useState<PublicItemReport[]>([]);
  const [matches, setMatches] = useState<EnrichedMatchCandidate[]>([]);
  const [notifications, setNotifications] = useState<DetectiveNotification[]>([]);
  const [itemFilter, setItemFilter] = useState<'all' | 'lost' | 'found'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedMatchId, setSelectedMatchId] = useState<string | null>(null);
  const [statusBanner, setStatusBanner] = useState<string | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [scanning, setScanning] = useState(false);

  const loadAll = useCallback(async () => {
    try {
      const [metaData, reportList, matchList, notifList] = await Promise.all([
        fetchMeta(),
        fetchReports(),
        fetchMatches(),
        fetchNotifications()
      ]);
      setMeta(metaData);
      setReports(reportList);
      setMatches(matchList);
      setNotifications(notifList);
      setErrorBanner(null);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Unable to load Detective workspace.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  async function handleRunScan() {
    setScanning(true);
    setStatusBanner(null);
    try {
      const result = await triggerMatchScan();
      setMatches(result.matches);
      await loadAll();
      setStatusBanner(
        result.newMatchesCount > 0
          ? `Detective scan completed: ${result.newMatchesCount} new candidate match(es) found.`
          : 'Detective scan completed: all open reports are up to date.'
      );
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Match scan failed.');
    } finally {
      setScanning(false);
    }
  }

  async function handleReportCreated(message: string, newMatchesCount: number) {
    setStatusBanner(message);
    await loadAll();
    if (newMatchesCount > 0) {
      setActiveTab('matches');
    } else {
      setActiveTab('items');
    }
  }

  async function handleMarkRead(id: string) {
    const updated = await markNotificationRead(id);
    setNotifications((prev) => prev.map((n) => (n.id === id ? updated : n)));
  }

  function handleMatchUpdated(updated: EnrichedMatchCandidate) {
    setMatches((prev) => prev.map((m) => (m.id === updated.id ? updated : m)));
    void loadAll();
  }

  const unreadCount = notifications.filter((n) => !n.read).length;
  const selectedMatch = matches.find((m) => m.id === selectedMatchId) ?? null;

  const filteredReports = reports.filter((item) => {
    if (itemFilter !== 'all' && item.kind !== itemFilter) return false;
    if (!searchQuery.trim()) return true;
    const q = searchQuery.toLowerCase();
    return (
      item.title.toLowerCase().includes(q) ||
      item.description.toLowerCase().includes(q) ||
      item.locationDetail.toLowerCase().includes(q)
    );
  });

  return (
    <>
      <a href="#main-content" className="skip-link">
        Skip to main content
      </a>

      <header className="app-header">
        <div className="header-inner">
          <div>
            <h1 className="brand-title">
              <Search size={24} aria-hidden="true" />
              The Lost &amp; Found Detective
            </h1>
            <p className="brand-subtitle">
              AI-Powered Multimodal Matching, Ownership Verification &amp; Recovery Workflow
            </p>
          </div>
          <div className="status-pills" aria-label="System integration status">
            <span className="status-pill">
              <Sparkles size={14} aria-hidden="true" />
              {meta?.geminiConfigured ? 'Gemini Vision Active' : 'Smart Heuristic Fallback'}
            </span>
            <span className="status-pill">
              <ShieldCheck size={14} aria-hidden="true" />
              {meta?.storageBackend === 'gcs' ? 'Cloud Storage (GCS)' : 'Local Evidence Store'}
            </span>
          </div>
        </div>
      </header>

      <nav className="nav-bar" aria-label="Primary sections">
        <div className="nav-inner" role="tablist" aria-label="Detective workspace views">
          <button
            type="button"
            role="tab"
            id="tab-matches"
            aria-selected={activeTab === 'matches'}
            aria-controls="panel-matches"
            className="tab-btn"
            onClick={() => setActiveTab('matches')}
          >
            <ShieldCheck size={16} aria-hidden="true" />
            Detective Matches <span className="badge-count">{matches.length}</span>
          </button>

          <button
            type="button"
            role="tab"
            id="tab-report"
            aria-selected={activeTab === 'report'}
            aria-controls="panel-report"
            className="tab-btn"
            onClick={() => setActiveTab('report')}
          >
            <FilePlus2 size={16} aria-hidden="true" />
            Report Lost / Found
          </button>

          <button
            type="button"
            role="tab"
            id="tab-items"
            aria-selected={activeTab === 'items'}
            aria-controls="panel-items"
            className="tab-btn"
            onClick={() => setActiveTab('items')}
          >
            <Search size={16} aria-hidden="true" />
            All Items <span className="badge-count">{reports.length}</span>
          </button>

          <button
            type="button"
            role="tab"
            id="tab-notifications"
            aria-selected={activeTab === 'notifications'}
            aria-controls="panel-notifications"
            className="tab-btn"
            onClick={() => setActiveTab('notifications')}
          >
            <Bell size={16} aria-hidden="true" />
            Notifications {unreadCount > 0 && <span className="badge-count">{unreadCount}</span>}
          </button>
        </div>
      </nav>

      <main id="main-content" className="main-container">
        {statusBanner && (
          <div className="alert alert-success" role="status" aria-live="polite">
            {statusBanner}
          </div>
        )}
        {errorBanner && (
          <div className="alert alert-error" role="alert">
            {errorBanner}
          </div>
        )}

        {loading ? (
          <div className="card" role="status" aria-live="polite">
            Loading Lost &amp; Found Detective workspace...
          </div>
        ) : (
          <>
            {activeTab === 'matches' && (
              <div id="panel-matches" role="tabpanel" aria-labelledby="tab-matches">
                <div className="section-header">
                  <div>
                    <h2>Potential Matches &amp; Verification Cases</h2>
                    <p className="muted">
                      Inspect visual/semantic confidence, spatial-temporal alignment, and verify ownership safely.
                    </p>
                  </div>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => void handleRunScan()}
                    disabled={scanning}
                  >
                    <RefreshCw size={16} aria-hidden="true" />
                    {scanning ? 'Scanning...' : 'Run Detective Scan'}
                  </button>
                </div>

                {matches.length === 0 ? (
                  <div className="card">
                    <p className="muted" style={{ margin: 0 }}>
                      No matches detected yet. Submit a Lost or Found report to start detective analysis.
                    </p>
                  </div>
                ) : (
                  <div className="grid-cards">
                    {matches.map((match) => (
                      <article key={match.id} className="card">
                        <div className="tag-row">
                          <span className={`badge badge-${match.status}`}>
                            {match.status.replace('_', ' ')}
                          </span>
                          <span className="badge badge-found">{match.score}% Confidence</span>
                        </div>

                        <h3 className="card-title">{match.lostItem.title}</h3>
                        <p className="muted" style={{ margin: 0 }}>
                          Matched with Found: <strong>{match.foundItem.title}</strong>
                        </p>

                        <div className="score-bars" aria-label="Match confidence breakdown">
                          <div>
                            <div className="score-bar-label">
                              <span>Visual / AI</span>
                              <span>{match.scoreBreakdown.visualSemantic}%</span>
                            </div>
                            <div className="progress-track">
                              <div
                                className="progress-fill"
                                style={{ width: `${match.scoreBreakdown.visualSemantic}%` }}
                              />
                            </div>
                          </div>
                          <div>
                            <div className="score-bar-label">
                              <span>Location</span>
                              <span>{match.scoreBreakdown.location}%</span>
                            </div>
                            <div className="progress-track">
                              <div
                                className="progress-fill"
                                style={{ width: `${match.scoreBreakdown.location}%` }}
                              />
                            </div>
                          </div>
                          <div>
                            <div className="score-bar-label">
                              <span>Timeline</span>
                              <span>{match.scoreBreakdown.temporal}%</span>
                            </div>
                            <div className="progress-track">
                              <div
                                className="progress-fill"
                                style={{ width: `${match.scoreBreakdown.temporal}%` }}
                              />
                            </div>
                          </div>
                          <div>
                            <div className="score-bar-label">
                              <span>Category</span>
                              <span>{match.scoreBreakdown.category}%</span>
                            </div>
                            <div className="progress-track">
                              <div
                                className="progress-fill"
                                style={{ width: `${match.scoreBreakdown.category}%` }}
                              />
                            </div>
                          </div>
                        </div>

                        <p className="muted" style={{ margin: 0 }}>
                          {match.reasoning}
                        </p>

                        <button
                          type="button"
                          className="btn btn-primary"
                          style={{ marginTop: 'auto' }}
                          onClick={() => setSelectedMatchId(match.id)}
                        >
                          <ShieldCheck size={16} aria-hidden="true" />
                          {match.status === 'verified'
                            ? 'View Handoff Code'
                            : match.status === 'recovered'
                              ? 'View Closed Case'
                              : 'Inspect & Verify Ownership'}
                        </button>
                      </article>
                    ))}
                  </div>
                )}
              </div>
            )}

            {activeTab === 'report' && meta && (
              <div id="panel-report" role="tabpanel" aria-labelledby="tab-report">
                <ReportForm
                  zones={meta.zones}
                  categories={meta.categories}
                  onCreated={handleReportCreated}
                />
              </div>
            )}

            {activeTab === 'items' && (
              <div id="panel-items" role="tabpanel" aria-labelledby="tab-items">
                <div className="section-header">
                  <div>
                    <h2>Reported Lost &amp; Found Items</h2>
                    <p className="muted">
                      Private verification clues and personal contacts stay hidden until ownership is verified.
                    </p>
                  </div>
                  <div className="tag-row">
                    <label htmlFor="item-search" className="skip-link">
                      Search items
                    </label>
                    <input
                      id="item-search"
                      type="search"
                      placeholder="Search items or locations..."
                      aria-label="Search reported items"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      style={{
                        padding: '0.5rem 0.75rem',
                        borderRadius: '8px',
                        border: '1px solid #94a3b8'
                      }}
                    />
                    <select
                      aria-label="Filter by report type"
                      value={itemFilter}
                      onChange={(e) => setItemFilter(e.target.value as 'all' | 'lost' | 'found')}
                      style={{
                        padding: '0.5rem 0.75rem',
                        borderRadius: '8px',
                        border: '1px solid #94a3b8'
                      }}
                    >
                      <option value="all">All Reports</option>
                      <option value="lost">Lost Only</option>
                      <option value="found">Found Only</option>
                    </select>
                  </div>
                </div>

                <div className="grid-cards">
                  {filteredReports.map((item) => {
                    const zone = findZoneById(item.locationZone);
                    return (
                      <article key={item.id} className="card">
                        <div className="tag-row">
                          <span className={`badge badge-${item.kind}`}>{item.kind}</span>
                          <span className={`badge badge-${item.status}`}>{item.status}</span>
                        </div>

                        {item.imageUrl && (
                          <img
                            src={item.imageUrl}
                            alt={`${item.kind} item: ${item.title}`}
                            className="item-thumb"
                          />
                        )}

                        <h3 className="card-title">{item.title}</h3>
                        <p style={{ margin: 0 }}>{item.description}</p>

                        <p className="muted" style={{ margin: 0 }}>
                          <MapPin size={14} aria-hidden="true" /> {zone.name} — {item.locationDetail}
                        </p>
                        <p className="muted" style={{ margin: 0 }}>
                          <Clock size={14} aria-hidden="true" />{' '}
                          {new Date(item.occurredAt).toLocaleString()}
                        </p>
                        <p className="muted" style={{ margin: 0 }}>
                          <strong>AI Summary:</strong> {item.aiAnalysis.summary} (
                          {item.aiAnalysis.source})
                        </p>
                      </article>
                    );
                  })}
                </div>
              </div>
            )}

            {activeTab === 'notifications' && (
              <div id="panel-notifications" role="tabpanel" aria-labelledby="tab-notifications">
                <NotificationsPanel
                  notifications={notifications}
                  onMarkRead={handleMarkRead}
                  onOpenMatch={(matchId) => {
                    setSelectedMatchId(matchId);
                    setActiveTab('matches');
                  }}
                />
              </div>
            )}
          </>
        )}
      </main>

      {selectedMatch && (
        <MatchVerificationModal
          match={selectedMatch}
          onClose={() => setSelectedMatchId(null)}
          onUpdated={handleMatchUpdated}
        />
      )}

      <footer className="app-footer">
        The Lost &amp; Found Detective • Built for PromptWars × NIAT_KKH • Powered by Google Gemini &amp; Google Cloud Run
      </footer>
    </>
  );
}
