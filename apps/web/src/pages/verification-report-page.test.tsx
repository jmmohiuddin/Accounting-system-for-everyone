import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ModeProvider } from '@/mode';
import { describeTier1Violations, findTier1Violations } from '@/mode';
import type { AlertDto } from '@/api/endpoints/alerts.js';
import type { VerificationReportDto } from '@/api/endpoints/verification.js';
import { VerificationReportPage } from './verification-report-page.js';

const { getVerificationReportMock } = vi.hoisted(() => ({ getVerificationReportMock: vi.fn() }));
vi.mock('@/api/endpoints/verification.js', () => ({
  getVerificationReport: getVerificationReportMock,
}));

/**
 * FR-194's alerts share this page, because an alert's own `actionHref` is
 * `/verification` — this is the screen it sends a founder to.
 *
 * Mocked to EMPTY by default rather than left unmocked: an unstubbed SDK
 * call would reach `fetch` and make every unrelated assertion below depend
 * on how jsdom happens to fail it. Empty is also the honest default for the
 * pre-existing tests, none of which are about alerts.
 */
const { listAlertsMock, acknowledgeAlertMock, listFoundersMock } = vi.hoisted(() => ({
  listAlertsMock: vi.fn(),
  acknowledgeAlertMock: vi.fn(),
  listFoundersMock: vi.fn(),
}));
vi.mock('@/api/endpoints/alerts.js', () => ({
  listAlerts: listAlertsMock,
  acknowledgeAlert: acknowledgeAlertMock,
}));
vi.mock('@/api', async () => {
  const actual = await vi.importActual<typeof import('@/api')>('@/api');
  return { ...actual, foundersApi: { ...actual.foundersApi, listFounders: listFoundersMock } };
});

const FOUNDER_ID = '00000000-0000-7000-8000-000000000001';

function alert(overrides: Partial<AlertDto> = {}): AlertDto {
  return {
    id: 'a1b2c3d4-0000-7000-8000-000000000001',
    kind: 'INTEGRITY_CHECK_FAILED',
    severity: 'CRITICAL',
    status: 'OPEN',
    fingerprint: 'system-wide-debits-equal-credits',
    title: '1 safety check on your books failed',
    body:
      'A check that proves your records add up did not pass. Until it is resolved, treat every ' +
      'figure and every report in this app as unreliable — including any you have already sent ' +
      'to someone. Open the checks screen to read which one failed and what it means.',
    actionLabel: 'See what failed',
    actionHref: '/verification',
    failed: 1,
    warnings: 0,
    failedCheckIds: ['system-wide-debits-equal-credits'],
    detectedAt: '2026-09-17T02:00:00.000Z',
    raisedAt: '2026-09-17T02:00:00.000Z',
    acknowledgedAt: null,
    acknowledgedByFounderId: null,
    resolvedAt: null,
    ...overrides,
  };
}

beforeEach(() => {
  listAlertsMock.mockReset().mockResolvedValue([]);
  acknowledgeAlertMock.mockReset();
  listFoundersMock
    .mockReset()
    .mockResolvedValue([{ id: FOUNDER_ID, name: 'Mohiuddin', mfaEnabled: true }]);
});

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

  /**
   * ══════════════════════════════════════════════════════════════════════
   *  FR-194 — the acknowledgement.
   * ══════════════════════════════════════════════════════════════════════
   *
   * An alert nobody can dismiss becomes wallpaper: it shouts every night,
   * the reader learns to ignore the channel, and the one night it carries
   * something new they ignore that too. The whole fingerprint mechanism on
   * the server exists to prevent that, and it is inert until a person can
   * press something.
   */
  describe('alerts', () => {
    it('lets a founder say they have seen it, and records who', async () => {
      listAlertsMock.mockResolvedValue([alert()]);
      acknowledgeAlertMock.mockImplementation(async (id: string) => {
        listAlertsMock.mockResolvedValue([
          alert({
            id,
            status: 'ACKNOWLEDGED',
            acknowledgedAt: '2026-09-17T09:30:00.000Z',
            acknowledgedByFounderId: FOUNDER_ID,
          }),
        ]);
        return alert({ id, status: 'ACKNOWLEDGED' });
      });
      getVerificationReportMock.mockResolvedValue(report());
      const user = userEvent.setup();
      renderPage();

      await user.click(await screen.findByRole('button', { name: 'I have seen this' }));

      await waitFor(() => expect(screen.getByText('Seen')).toBeInTheDocument());
      expect(acknowledgeAlertMock).toHaveBeenCalledWith(alert().id);
      // Who and when, not just that it happened — an acknowledgement whose
      // author is unrecorded answers half the question an auditor asks.
      expect(
        screen.getByText(/Seen by Mohiuddin 17 September 2026 at 09:30 UTC/),
      ).toBeInTheDocument();
    });

    it('offers no button once it has been acknowledged', async () => {
      listAlertsMock.mockResolvedValue([
        alert({
          status: 'ACKNOWLEDGED',
          acknowledgedAt: '2026-09-17T09:30:00.000Z',
          acknowledgedByFounderId: FOUNDER_ID,
        }),
      ]);
      getVerificationReportMock.mockResolvedValue(report());
      renderPage();

      await screen.findByText('Seen');
      expect(screen.queryByRole('button', { name: 'I have seen this' })).not.toBeInTheDocument();
    });

    it('says out loud that saying "seen" is not a fix', async () => {
      // The failure this copy prevents: a founder presses the button,
      // reads it as having dealt with the problem, and the books stay
      // broken. Acknowledging silences the alert, not the fault.
      listAlertsMock.mockResolvedValue([alert()]);
      getVerificationReportMock.mockResolvedValue(report());
      renderPage();

      await screen.findByRole('button', { name: 'I have seen this' });
      expect(
        screen.getByText(/it does not fix the problem, and the check will keep failing/),
      ).toBeInTheDocument();
    });

    it('keeps an alert on screen after the failure was fixed', async () => {
      // The whole argument for a durable record is somebody arriving on
      // Monday asking what fired over the weekend. An alert that vanished
      // the moment it was fixed answers that with silence, and silence is
      // indistinguishable from nothing having happened.
      listAlertsMock.mockResolvedValue([
        alert({ status: 'RESOLVED', resolvedAt: '2026-09-17T06:00:00.000Z' }),
      ]);
      getVerificationReportMock.mockResolvedValue(report());
      renderPage();

      await screen.findByText('Fixed since');
      expect(screen.getByText(/Fixed by 17 September 2026 at 06:00 UTC/)).toBeInTheDocument();
      // And it can still be acknowledged: "I saw that this happened" is
      // worth recording about a fault that has since gone away.
      expect(screen.getByRole('button', { name: 'I have seen this' })).toBeInTheDocument();
    });

    it('shows nothing at all when nothing has ever been raised', async () => {
      // Silence has to be a reachable state. A panel that always has
      // something in it is one a founder learns to scroll past.
      listAlertsMock.mockResolvedValue([]);
      getVerificationReportMock.mockResolvedValue(report());
      renderPage();

      await screen.findByText('Your books are internally consistent.');
      expect(
        screen.queryByRole('heading', { name: /What we have told you about/ }),
      ).not.toBeInTheDocument();
    });

    it('still shows the alert when the integrity run itself fails', async () => {
      // The two are independent reads on purpose. The run walks every
      // invariant in the ledger; an alert somebody needs to acknowledge
      // must not be hidden behind it being slow or broken — least of all
      // when the thing that broke may be the same thing the alert is about.
      listAlertsMock.mockResolvedValue([alert()]);
      getVerificationReportMock.mockRejectedValue(new Error('network'));
      renderPage();

      await screen.findByText("Couldn't load this");
      expect(screen.getByRole('button', { name: 'I have seen this' })).toBeInTheDocument();
    });

    it('shows the acknowledgement even when the founder’s name cannot be looked up', async () => {
      // A separate, independently-failing read. A name we cannot resolve
      // must never suppress the record that somebody saw it.
      listFoundersMock.mockRejectedValue(new Error('offline'));
      listAlertsMock.mockResolvedValue([
        alert({
          status: 'ACKNOWLEDGED',
          acknowledgedAt: '2026-09-17T09:30:00.000Z',
          acknowledgedByFounderId: FOUNDER_ID,
        }),
      ]);
      getVerificationReportMock.mockResolvedValue(report());
      renderPage();

      const seen = await screen.findByText('Seen');
      expect(seen).toBeInTheDocument();
      expect(screen.getByText(/Seen 17 September 2026 at 09:30 UTC/)).toBeInTheDocument();
    });

    it('renders the server’s own words, not a paraphrase of them', async () => {
      // The same prose a delivery channel will one day send. Re-wording it
      // here would put a second, unswept copy of a serious message in the
      // product and let a screen and an email disagree about the same
      // failure.
      listAlertsMock.mockResolvedValue([alert()]);
      getVerificationReportMock.mockResolvedValue(report());
      renderPage();

      const heading = await screen.findByRole('heading', { name: /What we have told you about/ });
      const section = heading.closest('section')!;
      expect(within(section).getByText(alert().title)).toBeInTheDocument();
      expect(within(section).getByText(alert().body)).toBeInTheDocument();
    });

    it('V-01: an alert on screen carries no Tier 1 term', async () => {
      // §13.3 names notifications explicitly, and an alert is written to be
      // read outside this app where there is no mode switch at all. Every
      // state is rendered: raised, acknowledged and resolved.
      getVerificationReportMock.mockResolvedValue(report());

      for (const state of [
        alert(),
        alert({
          status: 'ACKNOWLEDGED',
          acknowledgedAt: '2026-09-17T09:30:00.000Z',
          acknowledgedByFounderId: FOUNDER_ID,
        }),
        alert({ status: 'RESOLVED', resolvedAt: '2026-09-17T06:00:00.000Z' }),
      ]) {
        listAlertsMock.mockResolvedValue([state]);
        const { container, unmount } = renderPage('SIMPLE');
        await screen.findByRole('heading', { name: /What we have told you about/ });

        const violations = findTier1Violations(container);
        expect(violations, describeTier1Violations(violations)).toHaveLength(0);
        unmount();
      }
    });
  });
});
