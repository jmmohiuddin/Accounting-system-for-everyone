import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '@/api';
import type {
  CloseChecklistItemDto,
  CloseRunDto,
  CloseVerificationResultDto,
  FiscalPeriodDto,
  YearEndRollforwardResultDto,
} from '@/api/endpoints/close.js';
import { ModeProvider, describeTier1Violations, findTier1Violations } from '@/mode';
import { PeriodClosePage } from './period-close-page.js';

const {
  listFiscalPeriodsMock,
  getChecklistMock,
  listCloseRunsMock,
  startCloseMock,
  completeChecklistItemMock,
  skipChecklistItemMock,
  postClosingEntriesMock,
  lockPeriodMock,
  reopenPeriodMock,
  listProposalsMock,
  getCurrentFiscalPeriodMock,
  openFiscalYearMock,
  rollForwardYearEndMock,
} = vi.hoisted(() => ({
  listFiscalPeriodsMock: vi.fn(),
  getCurrentFiscalPeriodMock: vi.fn(),
  getChecklistMock: vi.fn(),
  listCloseRunsMock: vi.fn(),
  startCloseMock: vi.fn(),
  completeChecklistItemMock: vi.fn(),
  skipChecklistItemMock: vi.fn(),
  postClosingEntriesMock: vi.fn(),
  lockPeriodMock: vi.fn(),
  reopenPeriodMock: vi.fn(),
  listProposalsMock: vi.fn(),
  openFiscalYearMock: vi.fn(),
  rollForwardYearEndMock: vi.fn(),
}));

// `verificationFromError` is deliberately NOT stubbed. Digging the three
// named checks out of a 422's `details` is precisely the behaviour these
// tests exist to pin down, and a stub would assert nothing about it.
vi.mock('@/api/endpoints/close.js', async () => {
  const actual = await vi.importActual<typeof import('@/api/endpoints/close.js')>(
    '@/api/endpoints/close.js',
  );
  return {
    verificationFromError: actual.verificationFromError,
    listFiscalPeriods: listFiscalPeriodsMock,
    getCurrentFiscalPeriod: getCurrentFiscalPeriodMock,
    getChecklist: getChecklistMock,
    listCloseRuns: listCloseRunsMock,
    startClose: startCloseMock,
    completeChecklistItem: completeChecklistItemMock,
    skipChecklistItem: skipChecklistItemMock,
    postClosingEntries: postClosingEntriesMock,
    lockPeriod: lockPeriodMock,
    reopenPeriod: reopenPeriodMock,
    openFiscalYear: openFiscalYearMock,
    rollForwardYearEnd: rollForwardYearEndMock,
  };
});

vi.mock('@/api/endpoints/adjustments.js', () => ({ listProposals: listProposalsMock }));

const PERIOD: FiscalPeriodDto = {
  id: '11111111-1111-1111-1111-111111111111',
  periodStart: '2026-08-01T00:00:00.000Z',
  periodEnd: '2026-08-31T00:00:00.000Z',
  // August 2026 is inside 2026–27, and is NOT its last period — the year ends
  // 30 June 2027 — so the year-end panel is correctly absent from every test
  // built on this fixture. `financialYearEnd()` below is the one that has it.
  periodType: 'MONTH',
  fiscalYear: 2026,
  status: 'CLOSING',
  closedAt: null,
  closedByFounderId: null,
  lockedAt: null,
  lockedByFounderId: null,
  reopenedAt: null,
  reopenReason: null,
};

/** The last period of financial year 2026–27 — the only shape that gets a
 * year-end panel. */
function financialYearEnd(overrides: Partial<FiscalPeriodDto> = {}): FiscalPeriodDto {
  return {
    ...PERIOD,
    id: '22222222-2222-2222-2222-222222222222',
    periodStart: '2027-06-01T00:00:00.000Z',
    periodEnd: '2027-06-30T00:00:00.000Z',
    status: 'CLOSED',
    ...overrides,
  };
}

function step(overrides: Partial<CloseChecklistItemDto> = {}): CloseChecklistItemDto {
  return {
    itemKey: 'RECONCILE_MONEY_LOCATIONS',
    label: 'Reconcile every money location against its statement',
    sequence: 0,
    status: 'PENDING',
    blockerReason: null,
    skipReason: null,
    completedAt: null,
    dependsOn: [],
    userCompletable: true,
    ...overrides,
  };
}

const BLOCKER =
  '2 money location(s) have no completed reconciliation covering 2026-08-01 to 2026-08-31: ' +
  'City Bank, Petty Cash.';

function verification(passed = true): CloseVerificationResultDto {
  return {
    passed,
    checkedAt: '2026-09-01T10:00:00.000Z',
    netIncome: '195398.00',
    distributions: '-40000.00',
    retainedEarningsChange: '155398.00',
    incomeSummaryBalance: '0.00',
    checks: [
      {
        id: 'income-summary-zero',
        name: 'Income Summary is back to zero',
        passed: true,
        message: 'Income Summary closed to 0.00 after the four entries.',
      },
      {
        id: 'retained-earnings-moved',
        name: 'Retained earnings moved by net income less distributions',
        passed: true,
        message: 'Retained earnings moved by 155398.00, matching 195398.00 less 40000.00.',
      },
    ],
  };
}

function run(overrides: Partial<CloseRunDto> = {}): CloseRunDto {
  return {
    id: 'run-1',
    fiscalPeriodId: PERIOD.id,
    status: 'IN_PROGRESS',
    startedAt: '2026-09-01T09:00:00.000Z',
    completedAt: null,
    startedByFounderId: 'founder-1',
    verification: null,
    ...overrides,
  };
}

/**
 * FR-146's answer, with the closing and opening figures EQUAL — which is what
 * "rolled forward" means when nothing is recorded. 110,000.00 is the figure
 * the API's own year-end test computes by hand from a closed year.
 */
function rollforward(overrides: Partial<YearEndRollforwardResultDto> = {}) {
  return {
    fiscalYear: 2026,
    nextFiscalYear: 2027,
    finalPeriod: financialYearEnd(),
    openedPeriods: [
      {
        ...financialYearEnd(),
        id: 'july-2027',
        periodStart: '2027-07-01T00:00:00.000Z',
        periodEnd: '2027-07-31T00:00:00.000Z',
        fiscalYear: 2027,
        status: 'OPEN' as const,
      },
    ],
    carryForward: {
      closingRetainedEarnings: '110000.00',
      openingRetainedEarnings: '110000.00',
      closingEquity: '670000.00',
      openingEquity: '670000.00',
    },
    entriesPosted: [],
    ...overrides,
  };
}

function renderPage(mode: 'SIMPLE' | 'ACCOUNTING' = 'ACCOUNTING') {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/close']}>
        <ModeProvider initialMode={mode}>
          <PeriodClosePage />
        </ModeProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

/** A 422 shaped exactly the way `IntegrityRuleViolationError` serialises —
 * the flattened sentence in `message`, the three named checks in
 * `details.verification` (`close.service.ts:361-371`, `:452-462`). */
function verificationFailure(failedCheckMessage: string): ApiError {
  return new ApiError(
    {
      error: {
        code: 'INTEGRITY_RULE_VIOLATION',
        message: `The checks we run at the end of the month did not pass. What did not add up: ${failedCheckMessage}`,
        requestId: 'req-422',
        details: {
          rule: 'TR-CLO-01',
          verification: {
            ...verification(false),
            checks: [
              {
                id: 'temporary-accounts-zero',
                name: 'Every temporary account is zero for the closed period (INV-15)',
                passed: true,
                message: 'All 14 temporary accounts are zero.',
              },
              {
                id: 'income-summary-zero',
                name: 'Income Summary is zero (TR-CLO-01)',
                passed: false,
                message: failedCheckMessage,
              },
              {
                id: 'retained-earnings-roll-forward',
                name: 'Change in retained earnings equals net income less distributions (INV-09)',
                passed: true,
                message: 'Retained earnings moved by 155398.00.',
              },
            ],
          },
        },
      },
    },
    422,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  listFiscalPeriodsMock.mockResolvedValue([PERIOD]);
  getCurrentFiscalPeriodMock.mockResolvedValue(PERIOD);
  listCloseRunsMock.mockResolvedValue([run()]);
  listProposalsMock.mockResolvedValue([]);
  getChecklistMock.mockResolvedValue([step()]);
  openFiscalYearMock.mockResolvedValue([]);
  rollForwardYearEndMock.mockResolvedValue(rollforward());
});

describe('PeriodClosePage', () => {
  it('FR-140: a blocked step names what it is waiting on, in the row, as text', async () => {
    // The whole value of the checklist is that it says what to go and fix.
    // "Reconcile every money location — Blocked", with nothing beside it,
    // tells a founder their close is stuck and gives them nothing to do
    // about it — which is worse than showing no checklist at all.
    getChecklistMock.mockResolvedValue([
      step({ status: 'BLOCKED', blockerReason: BLOCKER }),
      step({ itemKey: 'REVIEW_STATEMENTS', label: 'Review the statements', sequence: 1 }),
    ]);
    renderPage();

    await waitFor(() => expect(screen.getByText(BLOCKER)).toBeInTheDocument());
    expect(screen.getByText('Waiting on:')).toBeInTheDocument();
    expect(screen.getByText('Blocked')).toBeInTheDocument();
  });

  it('FR-147: a close that fails verification shows why, and shows no success state', async () => {
    // Verification runs INSIDE the posting transaction, so a failure rolls
    // the four closing entries back and arrives as an error. The screen
    // must never let the two outcomes overlap: a founder who reads "closed"
    // beside a failed check will believe the period is closed when the
    // ledger says it is not.
    getChecklistMock.mockResolvedValue([
      step({
        itemKey: 'POST_CLOSING_ENTRIES',
        label: 'Post the closing entries',
        userCompletable: false,
      }),
    ]);
    postClosingEntriesMock.mockRejectedValue(
      new ApiError(
        {
          error: {
            code: 'INTEGRITY_RULE_VIOLATION',
            message: 'Income Summary did not return to zero: 1250.00 remains.',
            requestId: 'req-1',
          },
        },
        409,
      ),
    );
    renderPage();

    const button = await screen.findByRole('button', { name: 'Post the closing entries' });
    await userEvent.click(button);

    await waitFor(() =>
      expect(
        screen.getByText('Income Summary did not return to zero: 1250.00 remains.'),
      ).toBeInTheDocument(),
    );
    expect(
      screen.getByText('The close did not go through — nothing was recorded'),
    ).toBeInTheDocument();
    expect(screen.queryByText(/verified before it was allowed to stand/)).not.toBeInTheDocument();
  });

  it('FR-147: a close that passes names every check in words, not by colour alone', async () => {
    getChecklistMock.mockResolvedValue([
      step({
        itemKey: 'POST_CLOSING_ENTRIES',
        label: 'Post the closing entries',
        userCompletable: false,
      }),
    ]);
    postClosingEntriesMock.mockResolvedValue({
      closeRun: run({ status: 'COMPLETED' }),
      fiscalPeriod: { ...PERIOD, status: 'CLOSED' },
      entries: [],
      netIncome: '195398.00',
      distributions: '-40000.00',
      verification: verification(),
    });
    renderPage();

    await userEvent.click(await screen.findByRole('button', { name: 'Post the closing entries' }));

    await waitFor(() =>
      expect(screen.getByText('Income Summary is back to zero')).toBeInTheDocument(),
    );
    expect(
      screen.getByText('Retained earnings moved by net income less distributions'),
    ).toBeInTheDocument();
    // A-03/D6: the word, always. A green tick beside a check means nothing
    // on a black-and-white printout.
    expect(screen.getAllByText('Passed').length).toBeGreaterThan(1);
    // N-03: money taken out is parenthesised, never signed, on a figure.
    expect(screen.getByText('(৳ 40,000.00)')).toBeInTheDocument();
  });

  it('a skipped step never reads as one that was performed', async () => {
    // The schema keeps SKIPPED distinct from COMPLETE precisely so a close
    // that skipped a step cannot be mistaken for one that did it. The
    // shared Checklist has no "skipped" state, so the word has to be
    // carried by the copy instead.
    getChecklistMock.mockResolvedValue([
      step({
        status: 'SKIPPED',
        skipReason: 'This account was closed mid-month and has no statement.',
        completedAt: '2026-09-01T09:30:00.000Z',
      }),
    ]);
    renderPage();

    await waitFor(() =>
      expect(
        screen.getByText('Reconcile every money location against its statement — skipped'),
      ).toBeInTheDocument(),
    );
    expect(
      screen.getByText('Skipped. Reason: This account was closed mid-month and has no statement.'),
    ).toBeInTheDocument();
  });

  it('FR-144: reopening refuses without a reason, and says so on the field', async () => {
    // FR-144 requires a mandatory reason recorded in the audit trail. A
    // field error is inline and re-readable while the user fixes it (F-04),
    // and it is associated with the field programmatically, not merely
    // placed near it (A-11).
    listFiscalPeriodsMock.mockResolvedValue([{ ...PERIOD, status: 'CLOSED' }]);
    getChecklistMock.mockResolvedValue([step({ status: 'COMPLETE' })]);
    renderPage();

    await userEvent.click(await screen.findByRole('button', { name: 'Reopen the period' }));

    const field = screen.getByLabelText('Why are you reopening it?');
    await waitFor(() => expect(field).toHaveAttribute('aria-invalid', 'true'));
    expect(field.getAttribute('aria-describedby')).toContain('reopen-reason-hint');
    expect(reopenPeriodMock).not.toHaveBeenCalled();
  });

  it('V-01: in Simple mode it refuses rather than rendering the engine’s own wording', async () => {
    // The step labels and blocker sentences are generated by the SERVER in
    // accounting vocabulary — "Review the adjusted trial balance", "debits
    // X against credits Y". There is no honest client-side paraphrase, so
    // the screen refuses and the mode switch is the way through (§2.4).
    getChecklistMock.mockResolvedValue([
      step({
        label: 'Review the adjusted trial balance',
        status: 'BLOCKED',
        blockerReason: BLOCKER,
      }),
    ]);
    const { container } = renderPage('SIMPLE');

    expect(await screen.findByText('This one is written for bookkeepers')).toBeInTheDocument();
    const violations = findTier1Violations(container);
    expect(violations, describeTier1Violations(violations)).toEqual([]);
  });

  it('FR-147, first run: names WHICH check failed, not just that something did', async () => {
    // The three checks are separate in the engine because they fail for
    // different reasons and are fixed in different places — a temporary
    // account still carrying a balance is a different job from Income
    // Summary not clearing. The flattened message sentence alone tells a
    // founder that something did not add up and never which, so the checks
    // are read out of the 422's `details` and each one is named.
    getChecklistMock.mockResolvedValue([
      step({
        itemKey: 'POST_CLOSING_ENTRIES',
        label: 'Post the closing entries',
        userCompletable: false,
      }),
    ]);
    postClosingEntriesMock.mockRejectedValue(
      verificationFailure(
        '3200 Income Summary still holds 1250.00 — the clearing account did not clear.',
      ),
    );
    renderPage();

    await userEvent.click(await screen.findByRole('button', { name: 'Post the closing entries' }));

    await waitFor(() =>
      expect(screen.getByText('Which of the checks did not pass')).toBeInTheDocument(),
    );
    expect(screen.getByText('Income Summary is zero (TR-CLO-01)')).toBeInTheDocument();
    expect(
      screen.getByText(
        '3200 Income Summary still holds 1250.00 — the clearing account did not clear.',
      ),
    ).toBeInTheDocument();
    // The two that DID pass are named too — knowing what held is how a
    // founder narrows down what to go and fix.
    expect(
      screen.getByText('Every temporary account is zero for the closed period (INV-15)'),
    ).toBeInTheDocument();
    expect(screen.queryByText(/verified before it was allowed to stand/)).not.toBeInTheDocument();
  });

  it('FR-147, second run: verification is surfaced again at the lock, not remembered from earlier', async () => {
    // The lock re-runs TR-CLO-01 rather than trusting the earlier pass,
    // because adjusting entries can legitimately land in between — a
    // CLOSING period accepts them — and the lock is the point of no
    // return. So the lock has its own failure to report, and reporting the
    // earlier success instead would be showing a stale verdict at exactly
    // the moment it stops being true.
    getChecklistMock.mockResolvedValue([
      step({ itemKey: 'LOCK_PERIOD', label: 'Lock the period', userCompletable: false }),
    ]);
    lockPeriodMock.mockRejectedValue(
      verificationFailure('Retained earnings moved by 150000.00 — off by 5398.00.'),
    );
    renderPage();

    await userEvent.click(await screen.findByRole('button', { name: 'Lock the period' }));

    await waitFor(() =>
      expect(
        screen.getByText('The period was not locked — nothing was changed'),
      ).toBeInTheDocument(),
    );
    expect(screen.getByText('Which of the checks did not pass')).toBeInTheDocument();
    expect(
      screen.getByText('Retained earnings moved by 150000.00 — off by 5398.00.'),
    ).toBeInTheDocument();
  });

  it('a lock refused for unfinished steps lists them, rather than showing a generic failure', async () => {
    // `lockPeriod` refuses with exactly the outstanding steps
    // (`close.service.ts:413-424`), flattened into one semicolon-joined
    // sentence. That sentence is the authority and is shown — but a wall
    // of semicolons is not a list anyone can work through.
    //
    // The refusal only happens when the SERVER disagrees with what this
    // screen was showing: the lock button is offered exactly when the
    // screen believes the earlier steps are settled. That is why the
    // failure re-reads the checklist — a blocker that reappeared has to
    // replace the stale one, or the screen would show a refusal beside a
    // checklist claiming everything is done.
    const settled = [
      step({ status: 'COMPLETE', completedAt: '2026-09-01T09:10:00.000Z' }),
      step({
        itemKey: 'REVIEW_STATEMENTS',
        label: 'Review the statements for the period',
        sequence: 1,
        status: 'COMPLETE',
        completedAt: '2026-09-01T09:20:00.000Z',
      }),
      step({
        itemKey: 'LOCK_PERIOD',
        label: 'Lock the period',
        sequence: 2,
        userCompletable: false,
      }),
    ];
    const regressed = [
      settled[0]!,
      step({
        itemKey: 'REVIEW_STATEMENTS',
        label: 'Review the statements for the period',
        sequence: 1,
        status: 'BLOCKED',
        blockerReason: 'An adjusting entry landed after the statements were reviewed.',
      }),
      settled[2]!,
    ];
    getChecklistMock.mockResolvedValueOnce(settled).mockResolvedValue(regressed);
    lockPeriodMock.mockRejectedValue(
      new ApiError(
        {
          error: {
            code: 'CONFLICT',
            message:
              'The close checklist is not finished. Outstanding: Review the statements for the ' +
              'period (An adjusting entry landed after the statements were reviewed.)',
            requestId: 'req-3',
          },
        },
        409,
      ),
    );
    renderPage();

    await userEvent.click(await screen.findByRole('button', { name: 'Lock the period' }));

    await waitFor(() => expect(screen.getByText('Still to do first')).toBeInTheDocument());
    const outstanding = screen.getByText('Still to do first').parentElement;
    expect(outstanding?.textContent).toContain('Review the statements for the period');
    expect(outstanding?.textContent).toContain(
      'An adjusting entry landed after the statements were reviewed.',
    );
    // LOCK_PERIOD is never listed as a thing blocking the lock — the
    // service filters itself out, and so does this.
    expect(outstanding?.textContent).not.toContain('Lock the period');
  });

  it('opens on the period containing today when the URL does not say which', async () => {
    // A founder arriving at Period Close almost always means the month
    // they are in. The API answers that question directly, so the screen
    // asks rather than assuming the first row is the right one.
    const july = {
      ...PERIOD,
      id: '22222222-2222-2222-2222-222222222222',
      periodStart: '2026-07-01T00:00:00.000Z',
      periodEnd: '2026-07-31T00:00:00.000Z',
    };
    listFiscalPeriodsMock.mockResolvedValue([july, PERIOD]);
    getCurrentFiscalPeriodMock.mockResolvedValue(PERIOD);
    renderPage();

    await waitFor(() => expect(screen.getByLabelText('Period')).toHaveValue(PERIOD.id));
  });

  it('falls back to the newest period when no fiscal period covers today', async () => {
    // A 404 from `current` is an ANSWER — "no period covers today" is a
    // real state of the books — so it must not surface as an error box on
    // a screen that is otherwise working.
    getCurrentFiscalPeriodMock.mockRejectedValue(
      new ApiError(
        { error: { code: 'NOT_FOUND', message: 'No fiscal period covers today', requestId: 'r' } },
        404,
      ),
    );
    renderPage();

    await waitFor(() => expect(screen.getByLabelText('Period')).toHaveValue(PERIOD.id));
    expect(screen.queryByText("Couldn't load this")).not.toBeInTheDocument();
  });

  it('offers to start a close when the period has never had one', async () => {
    // "No close yet" and "a close with nothing in it" are different
    // situations, and the service says so with a 404 rather than an empty
    // list. An empty checklist here would read as a close with no steps.
    getChecklistMock.mockRejectedValue(
      new ApiError(
        {
          error: {
            code: 'NOT_FOUND',
            message: 'No close has been started for fiscal period',
            requestId: 'req-2',
          },
        },
        404,
      ),
    );
    renderPage();

    expect(
      await screen.findByRole('button', { name: 'Start closing this period' }),
    ).toBeInTheDocument();
  });

  // ── FR-01 / FR-146: opening a financial year ──────────────────────────

  it('offers to open a financial year even when no period exists at all', async () => {
    // The state the product could not previously get out of. With no fiscal
    // period, every other control on this screen is inert and nothing else
    // anywhere creates one — so if this panel were inside the workspace, a
    // business whose seeded year had ended would be permanently stuck.
    listFiscalPeriodsMock.mockResolvedValue([]);
    getCurrentFiscalPeriodMock.mockResolvedValue(null);
    renderPage();

    expect(await screen.findByRole('button', { name: 'Open this year' })).toBeEnabled();
    expect(screen.getByText(/There are no periods yet/)).toBeInTheDocument();
  });

  it('spells the full range back, so 2030 cannot be mistaken for 2030–31', async () => {
    const user = userEvent.setup();
    listFiscalPeriodsMock.mockResolvedValue([]);
    getCurrentFiscalPeriodMock.mockResolvedValue(null);
    renderPage();

    const field = await screen.findByLabelText('Year');
    await user.clear(field);
    await user.type(field, '2030');

    // A financial year is labelled by the year it STARTS in, which is not
    // what most people assume from a single number on a form.
    expect(screen.getByText('1 July 2030 to 30 June 2031')).toBeInTheDocument();
  });

  it('opens the year at the granularity chosen, and says what it created', async () => {
    const user = userEvent.setup();
    listFiscalPeriodsMock.mockResolvedValue([]);
    getCurrentFiscalPeriodMock.mockResolvedValue(null);
    openFiscalYearMock.mockResolvedValue([
      { ...PERIOD, periodStart: '2030-07-01T00:00:00.000Z', periodEnd: '2030-09-30T00:00:00.000Z' },
      {
        ...PERIOD,
        id: 'q4',
        periodStart: '2031-04-01T00:00:00.000Z',
        periodEnd: '2031-06-30T00:00:00.000Z',
      },
    ]);
    renderPage();

    const field = await screen.findByLabelText('Year');
    await user.clear(field);
    await user.type(field, '2030');
    await user.selectOptions(screen.getByLabelText('Close every'), 'QUARTER');
    await user.click(screen.getByRole('button', { name: 'Open this year' }));

    // The year crosses as a NUMBER, not the string the field holds — the API
    // schema rejects a string, and a screen that sent one would fail at the
    // last possible moment for no reason the user could see.
    await waitFor(() => expect(openFiscalYearMock).toHaveBeenCalledWith(2030, 'QUARTER'));
    expect(await screen.findByText(/Opened 2 periods/)).toBeInTheDocument();
  });

  it('refuses a year that is not four digits, and says so in the field', async () => {
    const user = userEvent.setup();
    listFiscalPeriodsMock.mockResolvedValue([]);
    getCurrentFiscalPeriodMock.mockResolvedValue(null);
    renderPage();

    const field = await screen.findByLabelText('Year');
    await user.clear(field);
    await user.type(field, '203');
    await user.click(screen.getByRole('button', { name: 'Open this year' }));

    expect(
      await screen.findByText('Enter the four-digit year the financial year starts in.'),
    ).toBeInTheDocument();
    expect(openFiscalYearMock).not.toHaveBeenCalled();
  });

  // ── FR-146: year-end ──────────────────────────────────────────────────

  it('shows year-end only on the last period of a financial year', async () => {
    // August 2026 is inside 2026–27 and does not end it. Offering "finish the
    // year" on an ordinary month would invite a founder to open next year
    // ten months early, from figures the remaining months are about to change.
    renderPage();
    await screen.findByLabelText('Period');
    expect(screen.queryByRole('heading', { name: 'Year-end' })).not.toBeInTheDocument();

    const june = financialYearEnd();
    listFiscalPeriodsMock.mockResolvedValue([june]);
    getCurrentFiscalPeriodMock.mockResolvedValue(june);
    renderPage();

    expect(await screen.findByRole('heading', { name: 'Year-end' })).toBeInTheDocument();
  });

  it('will not finish a year whose last period is still open', async () => {
    const june = financialYearEnd({ status: 'OPEN' });
    listFiscalPeriodsMock.mockResolvedValue([june]);
    getCurrentFiscalPeriodMock.mockResolvedValue(june);
    renderPage();

    await screen.findByRole('heading', { name: 'Year-end' });
    expect(
      screen.getByRole('button', { name: 'Finish the year and open the next one' }),
    ).toBeDisabled();
    // Disabled with the reason beside it, never disabled in silence.
    expect(screen.getByText(/Close this period first/)).toBeInTheDocument();
  });

  it('shows the carried-forward figure as the SAME number on both sides', async () => {
    // The whole of FR-146 on screen. Year-end records nothing, and the way a
    // founder can see that for themselves is the closing balance and the
    // opening balance being one figure printed twice. If these ever differ,
    // something posted an opening entry and doubled a year's profit.
    const user = userEvent.setup();
    const june = financialYearEnd();
    listFiscalPeriodsMock.mockResolvedValue([june]);
    getCurrentFiscalPeriodMock.mockResolvedValue(june);
    renderPage();

    await user.click(
      await screen.findByRole('button', { name: 'Finish the year and open the next one' }),
    );

    await waitFor(() => expect(rollForwardYearEndMock).toHaveBeenCalledWith(june.id));

    const retainedEarnings = (await screen.findByRole('row', { name: /Retained earnings/ }))
      .textContent!;
    // Grouped the Bangladeshi way by `formatMoney` — 1,10,000.00, not
    // 110,000.00 — which is the app's convention and not this test's to
    // second-guess.
    expect(retainedEarnings).toContain('1,10,000.00');
    // Twice, in the same row: end of 2026 and start of 2027. Equal is the
    // assertion; the value is only how equality is observed.
    expect(retainedEarnings.match(/1,10,000\.00/g)).toHaveLength(2);

    expect(screen.getByText(/2027–28 is open — 1 period/)).toBeInTheDocument();
    expect(screen.getByText(/nothing was recorded/)).toBeInTheDocument();
  });

  it('reports a refused year-end without claiming anything changed', async () => {
    const user = userEvent.setup();
    const june = financialYearEnd();
    listFiscalPeriodsMock.mockResolvedValue([june]);
    getCurrentFiscalPeriodMock.mockResolvedValue(june);
    rollForwardYearEndMock.mockRejectedValue(
      new ApiError(
        {
          error: {
            code: 'CONFLICT',
            message: '3 period(s) of financial year 2026–27 are not closed yet.',
            requestId: 'req-409',
          },
        },
        409,
      ),
    );
    renderPage();

    await user.click(
      await screen.findByRole('button', { name: 'Finish the year and open the next one' }),
    );

    expect(
      await screen.findByText('3 period(s) of financial year 2026–27 are not closed yet.'),
    ).toBeInTheDocument();
    expect(screen.getByText(/nothing was changed/i)).toBeInTheDocument();
  });

  // ── FR-144: a reopened period says so ─────────────────────────────────

  it('shows that a period has been reopened, and why', async () => {
    // Before the row carried these, the only record was an audit event
    // nothing on screen read — so a set of figures that had been reported and
    // then changed looked identical to one closed once and left alone.
    const reopened = {
      ...PERIOD,
      status: 'OPEN' as const,
      reopenedAt: '2026-10-02T11:00:00.000Z',
      reopenReason: 'The September contractor invoice was missed',
    };
    listFiscalPeriodsMock.mockResolvedValue([reopened]);
    getCurrentFiscalPeriodMock.mockResolvedValue(reopened);
    renderPage();

    expect(
      await screen.findByText(
        /Reopened 2 October 2026 — The September contractor invoice was missed/,
      ),
    ).toBeInTheDocument();
  });
});
