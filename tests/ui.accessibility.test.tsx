// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CAMPUS_ZONES, ITEM_CATEGORIES } from '../shared/locations.js';
import App from '../src/App.tsx';
import { ReportForm } from '../src/components/ReportForm.tsx';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('Lost & Found Detective UI & Accessibility', () => {
  it('requires authentication on the initial screen when no user session exists', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('/api/meta')) {
          return new Response(
            JSON.stringify({
              zones: CAMPUS_ZONES,
              categories: ITEM_CATEGORIES,
              geminiConfigured: false,
              storageBackend: 'local',
              otpCapabilities: {
                emailOtpConfigured: false,
                smsOtpConfigured: false,
                emailSetupHint: 'Configure SMTP',
                smsSetupHint: 'Configure Twilio'
              }
            }),
            { status: 200 }
          );
        }
        if (url.includes('/api/auth/me')) {
          return new Response(JSON.stringify({ user: null }), { status: 200 });
        }
        return new Response('{}', { status: 404 });
      })
    );

    render(<App />);

    await waitFor(() => {
      expect(
        screen.getByRole('heading', { name: /sign in to campus workspace/i })
      ).toBeInTheDocument();
    });

    expect(screen.getByLabelText(/college email/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/password/i)).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /register/i })).toBeInTheDocument();
  });

  it('renders accessible dashboard landmarks when authenticated', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('/api/meta')) {
          return new Response(
            JSON.stringify({
              zones: CAMPUS_ZONES,
              categories: ITEM_CATEGORIES,
              geminiConfigured: false,
              storageBackend: 'local',
              otpCapabilities: {
                emailOtpConfigured: false,
                smsOtpConfigured: false,
                emailSetupHint: 'Configure SMTP',
                smsSetupHint: 'Configure Twilio'
              }
            }),
            { status: 200 }
          );
        }
        if (url.includes('/api/auth/me')) {
          return new Response(
            JSON.stringify({
              user: {
                id: 'u1',
                fullName: 'Test Student',
                collegeEmail: 'test@college.edu',
                studentId: 'NIAT-1',
                mobileNumber: '+919999999999',
                role: 'student',
                createdAt: '2026-12-10T10:00:00.000Z',
                updatedAt: '2026-12-10T10:00:00.000Z'
              }
            }),
            { status: 200 }
          );
        }
        if (url.includes('/api/dashboard')) {
          return new Response(
            JSON.stringify({
              summary: {
                totalLostItems: 1,
                totalFoundItems: 2,
                potentialMatches: 1,
                recoveredItems: 0,
                pendingAdminApprovals: 0,
                demoCount: 3
              },
              recentItems: [],
              matches: [],
              notifications: []
            }),
            { status: 200 }
          );
        }
        if (url.includes('/api/reports')) {
          return new Response(JSON.stringify({ reports: [] }), { status: 200 });
        }
        return new Response('{}', { status: 404 });
      })
    );

    render(<App />);

    await waitFor(() => {
      expect(
        screen.getByRole('heading', { name: /student recovery dashboard/i })
      ).toBeInTheDocument();
    });

    expect(screen.getByRole('link', { name: /skip to main content/i })).toBeInTheDocument();
    expect(screen.getByRole('banner')).toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: /primary sections/i })).toBeInTheDocument();
    expect(screen.getByRole('main')).toBeInTheDocument();
    expect(screen.getByRole('contentinfo')).toBeInTheDocument();
  });

  it('renders accessible labeled inputs for reporting lost or found items', () => {
    render(
      <ReportForm
        zones={CAMPUS_ZONES}
        categories={ITEM_CATEGORIES}
        geminiConfigured={false}
        onCreated={async () => {}}
      />
    );

    expect(screen.getByLabelText(/item name/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/category/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/primary color/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/brand \/ model/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/description/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/contact preference/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /submit report/i })).toBeEnabled();
  });
});
