import { Bell, Check } from 'lucide-react';
import type { DetectiveNotification } from '../../shared/types.js';

interface NotificationsPanelProps {
  notifications: DetectiveNotification[];
  onMarkRead: (id: string) => Promise<void>;
  onOpenMatch: (matchId: string) => void;
}

export function NotificationsPanel({
  notifications,
  onMarkRead,
  onOpenMatch
}: NotificationsPanelProps) {
  return (
    <section aria-labelledby="notifications-heading">
      <div className="section-header">
        <div>
          <h2 id="notifications-heading">Detective Notifications</h2>
          <p className="muted">
            Real-time alerts for match discoveries, ownership challenges, and handoff authorizations.
          </p>
        </div>
      </div>

      {notifications.length === 0 ? (
        <div className="card">
          <p className="muted" style={{ margin: 0 }}>
            No notifications yet.
          </p>
        </div>
      ) : (
        <div className="grid-cards" aria-live="polite">
          {notifications.map((notif) => (
            <article
              key={notif.id}
              className="card"
              style={{
                borderColor: notif.read ? 'var(--border)' : 'var(--primary)'
              }}
            >
              <div className="tag-row">
                <span className={`badge badge-${notif.severity}`}>
                  <Bell size={12} aria-hidden="true" /> {notif.severity.replace('_', ' ')}
                </span>
                <span className="badge badge-open">{notif.recipientRole}</span>
                {!notif.read && <span className="badge badge-found">Unread</span>}
              </div>

              <h3 className="card-title">{notif.title}</h3>
              <p style={{ margin: 0 }}>{notif.message}</p>
              <p className="muted" style={{ margin: 0 }}>
                For <strong>{notif.recipientName}</strong> •{' '}
                {new Date(notif.createdAt).toLocaleString()}
              </p>

              <div className="tag-row" style={{ marginTop: 'auto' }}>
                {notif.matchId && (
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => onOpenMatch(notif.matchId!)}
                  >
                    Inspect Case
                  </button>
                )}
                {!notif.read && (
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => void onMarkRead(notif.id)}
                  >
                    <Check size={15} aria-hidden="true" /> Mark Read
                  </button>
                )}
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
