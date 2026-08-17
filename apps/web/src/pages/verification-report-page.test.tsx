import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { ModeProvider } from '@/mode';
import { describeTier1Violations, findTier1Violations } from '@/mode';
import type { VerificationReportDto } from '@/api/endpoints/verification.js';
import { VerificationReportPage } from './verification-report-page.js';

const { getVerificationReportMock } = vi.hoisted(() => ({ getVerificationReportMock: vi.fn() }));
vi.mock('@/api/endpoints/verification.js', () => ({
  getVerificationReport: getVerificationReportMock,
}));

/** The four sentences the service states on EVERY run (AC-078, FR-63),
 * copied verbatim from `verification-report.service.ts` so a test that
 * asserts they are on screen is asserting the real ones. */
const LIMITATIONS = [
  'These checks prove your records are internally consistent — that they add up and hold together.',
  'They cannot tell whether a transaction was recorded against the wrong customer, supplier or category.',
  'They cannot tell whether a transaction was left out entirely, or entered twice.',
  'They cannot tell whether an amount you typed matches the receipt it came from.',
];

function report(overrides: Partial<VerificationReportDto> = {}): VerificationReportDto {
  return {
    generatedAt: '2026-09-17T10:00:00.000Z',
    overallStatus: 'PASS',
    headline: 'Your books are internally consistent.',
    summary:
      'All 9 checks passed. Everything you have recorded adds up, balances, and can be traced back to where it came from.',
    passed: 9,
    failed: 0,
    warnings: 0,
    findings: [
      {
        id: 'money-account-balances-consistent',
        status: 'PASS',
        title: 'Your money balances agree with your records',
        plainLanguage:
          'Each bank, wallet and cash balance equals the sum of everything recorded against it, computed two independent ways.',
      },
    ],
    limitations: LIMITATIONS,
    ...overrides,
  };
}

function renderPage(mode: 'SIMPLE' | 'ACCOUNTING' = 'SIMPLE') {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/verification']}>
        <ModeProvider initialMode={mode}>
          <VerificationReportPage />
        </ModeProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('VerificationReportPage', () => {
  it('FR-193: answers the question in one sentence, in the backend’s own words', async () => {
    getVerificationReportMock.mockResolvedValue(report());
    renderPage();

    await waitFor(() =>
      expect(screen.getByText('Your books are internally consistent.')).toBeInTheDocument(),
    );
    expect(screen.getByRole('heading', { name: 'Are my books OK?' })).toBeInTheDocument();
  });

  it('AC-078 / FR-63: states what it CANNOT tell you even when everything passed', async () => {
    // The pass case is the one that matters. A limitations panel that only
    // appeared alongside a failure would let a clean report imply more than
    // it proved, on exactly the run where the reader is most likely to
    // stop reading.
    getVerificationReportMock.mockResolvedValue(report({ overallStatus: 'PASS', failed: 0 }));
    renderPage();

    await waitFor(() => expect(screen.getByText(LIMITATIONS[0]!)).toBeInTheDocument());
    for (const limitation of LIMITATIONS) {
      expect(screen.getByText(limitation)).toBeInTheDocument();
    }
  });

  it('states what cannot be caught on a failing run too', async () => {
    getVerificationReportMock.mockResolvedValue(
      report({
        overallStatus: 'FAIL',
        headline: 'Something in your books does not add up.',
        passed: 8,
        failed: 1,
        findings: [
          {
            id: 'system-wide-debits-equal-credits',
            status: 'FAIL',
            title: 'Your books balance as a whole',
            plainLanguage:
              'Taken as a whole, your books do not balance. This is the broadest check there is.',
          },
        ],
      }),
    );
    renderPage();

    await waitFor(() =>
      expect(screen.getByText('Something in your books does not add up.')).toBeInTheDocument(),
    );
    expect(screen.getByText(LIMITATIONS[3]!)).toBeInTheDocument();
  });

  it('C-03 / D6: a failed check carries the word, not only the colour', async () => {
    getVerificationReportMock.mockResolvedValue(
      report({
        overallStatus: 'FAIL',
        failed: 1,
        findings: [
          {
            id: 'no-negative-cash',
            status: 'FAIL',
            title: 'No money location has gone below zero',
            plainLanguage: 'At least one money location has gone below zero.',
          },
        ],
      }),
    );
    renderPage();

    await waitFor(() => expect(screen.getAllByText('Needs fixing').length).toBeGreaterThan(0));
  });

  it('a WARNING is not shown as a pass', async () => {
    getVerificationReportMock.mockResolvedValue(
      report({
        overallStatus: 'WARNING',
        passed: 8,
        warnings: 1,
        findings: [
          {
            id: 'no-negative-cash',
            status: 'WARNING',
            title: 'No money location has gone below zero',
            plainLanguage: 'One money location dipped below zero on 3 September.',
          },
        ],
      }),
    );
    renderPage();

    await waitFor(() => expect(screen.getAllByText('Worth a look').length).toBeGreaterThan(0));
    expect(screen.queryByText('Passed')).toBeInTheDocument(); // the counts label, not a verdict
  });

  it('A-07: the verdict sits in a live region, so it is announced and not only shown', async () => {
    getVerificationReportMock.mockResolvedValue(report());
    const { container } = renderPage();

    await waitFor(() =>
      expect(screen.getByText('Your books are internally consistent.')).toBeInTheDocument(),
    );
    const live = container.querySelector('[aria-live="polite"]');
    expect(live).not.toBeNull();
    expect(live!.textContent).toContain('Your books are internally consistent.');
  });

  it('asking again re-runs the check rather than serving the last answer', async () => {
    getVerificationReportMock.mockClear();
    getVerificationReportMock.mockResolvedValue(report());
    const user = userEvent.setup();
    renderPage();

    await waitFor(() =>
      expect(screen.getByText('Your books are internally consistent.')).toBeInTheDocument(),
    );
    expect(getVerificationReportMock).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('button', { name: 'Check again' }));
    await waitFor(() => expect(getVerificationReportMock).toHaveBeenCalledTimes(2));
  });

  it('§7.3: the timestamp is absolute and carries its timezone, never "2 hours ago"', async () => {
    getVerificationReportMock.mockResolvedValue(report());
    renderPage();

    await waitFor(() =>
      expect(screen.getByText(/17 September 2026 at 10:00 UTC/)).toBeInTheDocument(),
    );
  });

  it('V-01: no Tier 1 term reaches a Simple-mode reader', async () => {
    // This page is reachable in Simple mode, so the fourteen hard-banned
    // terms may not appear anywhere on it — heading, status words, button
    // labels or the backend prose it renders. The check walks the rendered
    // DOM rather than the source, because V-01b only accepts absence.
    getVerificationReportMock.mockResolvedValue(report());
    const { container } = renderPage('SIMPLE');

    await waitFor(() =>
      expect(screen.getByText('Your books are internally consistent.')).toBeInTheDocument(),
    );
    const violations = findTier1Violations(container);
    expect(violations, describeTier1Violations(violations)).toHaveLength(0);
  });

  it('renders a real failure instead of an empty page when the check cannot run', async () => {
    getVerificationReportMock.mockRejectedValue(new Error('network'));
    renderPage();

    await waitFor(() => expect(screen.getByText("Couldn't load this")).toBeInTheDocument());
  });
});
