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
  it('renders semantic landmarks, skip link, and tab navigation', async () => {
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
              storageBackend: 'local'
            }),
            { status: 200 }
          );
        }
        if (url.includes('/api/reports')) {
          return new Response(JSON.stringify({ reports: [] }), { status: 200 });
        }
        if (url.includes('/api/matches')) {
          return new Response(JSON.stringify({ matches: [] }), { status: 200 });
        }
        if (url.includes('/api/notifications')) {
          return new Response(JSON.stringify({ notifications: [] }), { status: 200 });
        }
        return new Response('{}', { status: 404 });
      })
    );

    render(<App />);

    expect(screen.getByRole('link', { name: /skip to main content/i })).toBeInTheDocument();
    expect(screen.getByRole('banner')).toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: /primary sections/i })).toBeInTheDocument();
    expect(screen.getByRole('main')).toBeInTheDocument();
    expect(screen.getByRole('contentinfo')).toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /potential matches/i })).toBeInTheDocument();
    });

    expect(screen.getByRole('tab', { name: /detective matches/i })).toHaveAttribute(
      'aria-selected',
      'true'
    );
  });

  it('renders accessible labeled inputs for reporting lost or found items', () => {
    render(
      <ReportForm
        zones={CAMPUS_ZONES}
        categories={ITEM_CATEGORIES}
        onCreated={async () => {}}
      />
    );

    expect(screen.getByLabelText(/item name \/ summary/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/category/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/detailed description/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/campus location zone/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/exact spot/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/private verification clue/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /submit report to detective ai/i })).toBeEnabled();
  });
});
