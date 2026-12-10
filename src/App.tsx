import { useCallback, useEffect, useState } from 'react';
import {
  Bell,
  Clock,
  FilePlus2,
  HelpCircle,
  LayoutDashboard,
  LogOut,
  MapPin,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  UserCheck
} from 'lucide-react';
import { findZoneById } from '../shared/locations.js';
import type {
  DashboardSummary,
  DetectiveNotification,
  EnrichedMatchCandidate,
  PublicItemReport,
  PublicUser
} from '../shared/types.js';
import {
  fetchCurrentUser,
  fetchDashboard,
  fetchMeta,
  fetchReports,
  logoutSession,
  markNotificationRead,
  triggerMatchScan,
  type MetaResponse
} from './api.js';
import { AdminDashboard } from './components/AdminDashboard.tsx';
import { AuthScreen } from './components/AuthScreen.tsx';
import { HowItWorksPanel } from './components/HowItWorksPanel.tsx';
import { MatchVerificationModal } from './components/MatchVerificationModal.tsx';
import { NotificationsPanel } from './components/NotificationsPanel.tsx';
import { ReportForm } from './components/ReportForm.tsx';

type ActiveTab =
  | 'dashboard'
  | 'matches'
  | 'report'
  | 'items'
  | 'notifications'
  | 'about'
  | 'admin';

export default function App() {
  const [user, setUser] = useState<PublicUser | null>(null);
  const [authChecked, setAuthChecked] = useState(false);
  const [activeTab, setActiveTab] = useState<ActiveTab>('dashboard');
  const [meta, setMeta] = useState<MetaResponse | null>(null);
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [reports, setReports] = useState<PublicItemReport[]>([]);
  const [matches, setMatches] = useState<EnrichedMatchCandidate[]>([]);
  const [notifications, setNotifications] = useState<DetectiveNotification[]>([]);
  const [itemFilter, setItemFilter] = useState<'all' | 'lost' | 'found'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedMatchId, setSelectedMatchId] = useState<string | null>(null);
  const [statusBanner, setStatusBanner] = useState<string | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);

  const loadWorkspace = useCallback(async () => {
    try {
      const [dashboardData, allReports] = await Promise.all([fetchDashboard(), fetchReports()]);
      setSummary(dashboardData.summary);
      setReports(allReports);
      setMatches(dashboardData.matches);
      setNotifications(dashboardData.notifications);
      setErrorBanner(null);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Unable to load workspace.');
    }
  }, []);

  useEffect(() => {
    async function bootstrap() {
      try {
        const [metaData, currentUser] = await Promise.all([fetchMeta(), fetchCurrentUser()]);
        setMeta(metaData);
        setUser(currentUser);
      } catch (err) {
        setErrorBanner(err instanceof Error ? err.message : 'Unable to connect to server.');
      } finally {
        setAuthChecked(true);
      }
    }
    void bootstrap();
  }, []);

  useEffect(() => {
    if (user) {
      void loadWorkspace();
    }
  }, [user, loadWorkspace]);

  async function handleLogout() {
    await logoutSession();
    setUser(null);
    setSummary(null);
    setReports([]);
    setMatches([]);
    setNotifications([]);
    setActiveTab('dashboard');
  }

  async function handleRunScan() {
    setScanning(true);
    setStatusBanner(null);
    try {
      const result = await triggerMatchScan();
      await loadWorkspace();
      setStatusBanner(
        result.newMatchesCount > 0
          ? `Match Detective scan complete: ${result.newMatchesCount} new candidate match(es) found.`
          : 'Match Detective scan complete: no new candidate pairs above threshold.'
      );
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Match scan failed.');
    } finally {
      setScanning(false);
    }
  }

  async function handleReportCreated(message: string, newMatchesCount: number) {
    setStatusBanner(message);
    await loadWorkspace();
    setActiveTab(newMatchesCount > 0 ? 'matches' : 'dashboard');
  }

  async function handleMarkRead(id: string) {
    const updated = await markNotificationRead(id);
    setNotifications((prev) => prev.map((n) => (n.id === id ? updated : n)));
  }

  function handleMatchUpdated(updated: EnrichedMatchCandidate) {
    setMatches((prev) => prev.map((m) => (m.id === updated.id ? updated : m)));
    void loadWorkspace();
  }

  if (!authChecked) {
    return (
      <div className="auth-screen">
        <div className="auth-card" role="status">
          Initializing Lost &amp; Found Detective...
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <AuthScreen
        otpCapabilities={meta?.otpCapabilities ?? null}
        onAuthenticated={(authenticatedUser) => {
          setUser(authenticatedUser);
          setActiveTab('dashboard');
        }}
      />
    );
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
      item.locationDetail.toLowerCase().includes(q) ||
      item.color.toLowerCase().includes(q) ||
      item.brand.toLowerCase().includes(q)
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
              <Search size={22} aria-hidden="true" />
              The Lost &amp; Found Detective
            </h1>
            <p className="brand-subtitle">
              Multi-Agent Campus Recovery • Signed in as {user.fullName} ({user.role})
            </p>
          </div>
          <div className="status-pills">
            <span className="status-pill">
              <Sparkles size={14} aria-hidden="true" />
              {meta?.geminiConfigured ? 'Gemini Vision Active' : 'Gemini Unavailable (Manual Mode)'}
            </span>
            <span className="status-pill">
              <ShieldCheck size={14} aria-hidden="true" />
              {meta?.storageBackend === 'gcs' ? 'Cloud Storage (GCS)' : 'Local Storage'}
            </span>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => void handleLogout()}
            >
              <LogOut size={15} aria-hidden="true" /> Logout
            </button>
          </div>
        </div>
      </header>

      <nav className="nav-bar" aria-label="Primary sections">
        <div className="nav-inner" role="tablist" aria-label="Workspace navigation">
          <button
            type="button"
            role="tab"
            id="tab-dashboard"
            aria-selected={activeTab === 'dashboard'}
            className="tab-btn"
            onClick={() => setActiveTab('dashboard')}
          >
            <LayoutDashboard size={16} aria-hidden="true" /> Dashboard
          </button>

          <button
            type="button"
            role="tab"
            id="tab-matches"
            aria-selected={activeTab === 'matches'}
            className="tab-btn"
            onClick={() => setActiveTab('matches')}
          >
            <ShieldCheck size={16} aria-hidden="true" />
            Matches <span className="badge-count">{matches.length}</span>
          </button>

          <button
            type="button"
            role="tab"
            id="tab-report"
            aria-selected={activeTab === 'report'}
            className="tab-btn"
            onClick={() => setActiveTab('report')}
          >
            <FilePlus2 size={16} aria-hidden="true" /> Report Lost / Found
          </button>

          <button
            type="button"
            role="tab"
            id="tab-items"
            aria-selected={activeTab === 'items'}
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
            className="tab-btn"
            onClick={() => setActiveTab('notifications')}
          >
            <Bell size={16} aria-hidden="true" />
            Notifications {unreadCount > 0 && <span className="badge-count">{unreadCount}</span>}
          </button>

          <button
            type="button"
            role="tab"
            id="tab-about"
            aria-selected={activeTab === 'about'}
            className="tab-btn"
            onClick={() => setActiveTab('about')}
          >
            <HelpCircle size={16} aria-hidden="true" /> How It Works
          </button>

          {user.role === 'admin' && (
            <button
              type="button"
              role="tab"
              id="tab-admin"
              aria-selected={activeTab === 'admin'}
              className="tab-btn"
              onClick={() => setActiveTab('admin')}
            >
              <UserCheck size={16} aria-hidden="true" /> Admin Review
            </button>
          )}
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

        {activeTab === 'dashboard' && (
          <section aria-labelledby="dashboard-heading">
            <div className="section-header">
              <div>
                <h2 id="dashboard-heading">Student Recovery Dashboard</h2>
                <p className="muted">
                  Live database statistics. Any seeded sample entries are labeled{' '}
                  <strong>Demo Sample</strong>.
                </p>
              </div>
              <div className="tag-row">
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => setActiveTab('report')}
                >
                  <FilePlus2 size={16} aria-hidden="true" /> Report Lost / Found
                </button>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => void handleRunScan()}
                  disabled={scanning}
                >
                  <RefreshCw size={16} aria-hidden="true" />
                  {scanning ? 'Scanning...' : 'Run Match Scan'}
                </button>
              </div>
            </div>

            <div className="kpi-grid">
              <div className="kpi-card">
                <div className="kpi-value">{summary?.totalLostItems ?? 0}</div>
                <div className="kpi-label">Total Lost Items</div>
              </div>
              <div className="kpi-card">
                <div className="kpi-value">{summary?.totalFoundItems ?? 0}</div>
                <div className="kpi-label">Total Found Items</div>
              </div>
              <div className="kpi-card">
                <div className="kpi-value">{summary?.potentialMatches ?? 0}</div>
                <div className="kpi-label">Potential Matches</div>
              </div>
              <div className="kpi-card">
                <div className="kpi-value">{summary?.recoveredItems ?? 0}</div>
                <div className="kpi-label">Recovered Items</div>
              </div>
            </div>

            <div className="form-grid">
              <section className="card" aria-label="Recent campus activity">
                <h3 className="card-title">Recent Reported Activity</h3>
                {reports.slice(0, 4).map((item) => (
                  <div
                    key={item.id}
                    style={{
                      borderBottom: '1px solid var(--border)',
                      paddingBottom: '0.5rem'
                    }}
                  >
                    <div className="tag-row">
                      <span className={`badge badge-${item.kind}`}>{item.kind}</span>
                      {item.isDemo && <span className="badge badge-demo">Demo Sample</span>}
                      <strong>{item.title}</strong>
                    </div>
                    <span className="muted">
                      {findZoneById(item.locationZone).name} •{' '}
                      {new Date(item.occurredAt).toLocaleString()}
                    </span>
                  </div>
                ))}
              </section>

              <section className="card" aria-label="Recent notifications">
                <h3 className="card-title">Recent Notifications</h3>
                {notifications.length === 0 ? (
                  <p className="muted" style={{ margin: 0 }}>
                    No notifications yet. Submit a lost or found report to trigger detective agents.
                  </p>
                ) : (
                  notifications.slice(0, 4).map((n) => (
                    <div
                      key={n.id}
                      style={{
                        borderBottom: '1px solid var(--border)',
                        paddingBottom: '0.5rem'
                      }}
                    >
                      <strong>{n.title}</strong>
                      <p className="muted" style={{ margin: '0.15rem 0 0' }}>
                        {n.message}
                      </p>
                    </div>
                  ))
                )}
              </section>
            </div>
          </section>
        )}

        {activeTab === 'matches' && (
          <section aria-labelledby="matches-heading">
            <div className="section-header">
              <div>
                <h2 id="matches-heading">Potential Matches &amp; Verification Cases</h2>
                <p className="muted">
                  Attribute-based matching suggests candidates only; ownership requires private
                  verification and administrator approval.
                </p>
              </div>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => void handleRunScan()}
                disabled={scanning}
              >
                <RefreshCw size={16} aria-hidden="true" />
                {scanning ? 'Scanning...' : 'Run Match Scan'}
              </button>
            </div>

            {matches.length === 0 ? (
              <div className="card">
                <p className="muted" style={{ margin: 0 }}>
                  No candidate matches yet.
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
                      <span className="badge badge-found">{match.score}/100</span>
                      {match.isDemo && <span className="badge badge-demo">Demo Sample</span>}
                    </div>
                    <h3 className="card-title">{match.lostItem.title}</h3>
                    <p className="muted" style={{ margin: 0 }}>
                      Candidate Found Item: <strong>{match.foundItem.title}</strong>
                    </p>
                    <p className="muted" style={{ margin: 0 }}>
                      {match.explanation.summary}
                    </p>
                    <button
                      type="button"
                      className="btn btn-primary"
                      style={{ marginTop: 'auto' }}
                      onClick={() => setSelectedMatchId(match.id)}
                    >
                      <ShieldCheck size={16} aria-hidden="true" /> Inspect Match &amp; Verify
                    </button>
                  </article>
                ))}
              </div>
            )}
          </section>
        )}

        {activeTab === 'report' && meta && (
          <ReportForm
            zones={meta.zones}
            categories={meta.categories}
            geminiConfigured={meta.geminiConfigured}
            onCreated={handleReportCreated}
          />
        )}

        {activeTab === 'items' && (
          <section aria-labelledby="items-heading">
            <div className="section-header">
              <div>
                <h2 id="items-heading">Reported Campus Items</h2>
                <p className="muted">
                  Private contacts and verification clues remain hidden until an administrator
                  approves handover.
                </p>
              </div>
              <div className="tag-row">
                <input
                  type="search"
                  placeholder="Search items, colors, brands..."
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
                  aria-label="Filter report type"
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
              {filteredReports.map((item) => (
                <article key={item.id} className="card">
                  <div className="tag-row">
                    <span className={`badge badge-${item.kind}`}>{item.kind}</span>
                    <span className={`badge badge-${item.status}`}>
                      {item.status.replace('_', ' ')}
                    </span>
                    {item.isDemo && <span className="badge badge-demo">Demo Sample</span>}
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
                    <strong>Color / Brand:</strong> {item.color} • {item.brand || 'Unspecified'}
                  </p>
                  <p className="muted" style={{ margin: 0 }}>
                    <MapPin size={14} aria-hidden="true" />{' '}
                    {findZoneById(item.locationZone).name} — {item.locationDetail}
                  </p>
                  <p className="muted" style={{ margin: 0 }}>
                    <Clock size={14} aria-hidden="true" />{' '}
                    {new Date(item.occurredAt).toLocaleString()}
                  </p>
                  <p className="muted" style={{ margin: 0 }}>
                    <strong>AI Image Status ({item.aiAnalysis.status}):</strong>{' '}
                    {item.aiAnalysis.summary}
                  </p>
                </article>
              ))}
            </div>
          </section>
        )}

        {activeTab === 'notifications' && (
          <NotificationsPanel
            notifications={notifications}
            onMarkRead={handleMarkRead}
            onOpenMatch={(matchId) => {
              setSelectedMatchId(matchId);
              setActiveTab('matches');
            }}
          />
        )}

        {activeTab === 'about' && <HowItWorksPanel />}

        {activeTab === 'admin' && user.role === 'admin' && (
          <AdminDashboard onUpdated={loadWorkspace} />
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
        The Lost &amp; Found Detective • PromptWars × NIAT_KKH • Google Gemini &amp; Google Cloud
        Run Ready
      </footer>
    </>
  );
}
