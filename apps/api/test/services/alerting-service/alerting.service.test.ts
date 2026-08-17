import type { AuditEvent } from '@prisma/client';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AlertingServiceImpl } from '../../../src/services/alerting-service/alerting.service.js';
import { NotFoundError } from '../../../src/errors/AppError.js';
import type {
  AuditTrailService,
  RecordAuditEventInput,
} from '../../../src/services/audit-trail-service/types.js';
import type { VerificationReportService } from '../../../src/services/verification-report-service/types.js';
import type { EventPublisher } from '../../../src/events/event-bus.js';
import type { NfosEvent } from '../../../src/events/catalog.js';

/**
 * Alerting (FR-194).
 *
 * The audit trail is stubbed with an append-only fake rather than a real
 * database, and that is a deliberate choice about what is under test. The
 * hash chain's own correctness has its own suite; what this service decides
 * is when to speak, when to stay quiet, and how an alert's state is read
 * back out of rows that can only ever be appended. A fake that enforces
 * exactly those two properties — append only, newest first — exercises
 * every one of those decisions, and does it without a migration.
 */

/** Append-only, newest-first, entityType-filtered — the three properties of
 * the real table this service actually depends on. Nothing here can update
 * or delete, so a test cannot accidentally prove a behaviour the real,
 * trigger-protected table would refuse. */
class FakeAuditTrail implements AuditTrailService {
  readonly rows: AuditEvent[] = [];
  private sequence = 0n;
  private nextId = 1;

  record(input: RecordAuditEventInput): Promise<AuditEvent> {
    this.sequence += 1n;
    const row = {
      id: `alert-row-${this.nextId++}`,
      sequence: this.sequence,
      eventType: input.eventType,
      entityType: input.entityType,
      entityId: input.entityId,
      founderId: input.founderId,
      payload: input.payload,
      occurredAt: new Date(input.occurredAt),
      requestId: input.requestId,
      correlationId: input.correlationId,
      prevHash: null,
      hash: `hash-${this.sequence}`,
      createdAt: new Date(input.occurredAt),
    } as unknown as AuditEvent;
    this.rows.push(row);
    return Promise.resolve(row);
  }

  list(filters: { entityType?: string } = {}) {
    const matching = this.rows.filter(
      (row) => !filters.entityType || row.entityType === filters.entityType,
    );
    return Promise.resolve({ events: [...matching].reverse(), nextCursor: null });
  }

  getById(): Promise<AuditEvent> {
    throw new Error('not used');
  }

  listForEntity(): Promise<AuditEvent[]> {
    throw new Error('not used');
  }
}

interface FindingStub {
  id: string;
  status: 'PASS' | 'FAIL' | 'WARNING';
}

function stubVerification(findings: FindingStub[] = []): VerificationReportService {
  const failed = findings.filter((finding) => finding.status === 'FAIL').length;
  const warnings = findings.filter((finding) => finding.status === 'WARNING').length;
  return {
    run: vi.fn().mockResolvedValue({
      generatedAt: '2026-09-01T00:00:00.000Z',
      overallStatus: failed > 0 ? 'FAIL' : warnings > 0 ? 'WARNING' : 'PASS',
      headline: '',
      summary: '',
      passed: findings.filter((finding) => finding.status === 'PASS').length,
      failed,
      warnings,
      findings: findings.map((finding) => ({
        ...finding,
        title: finding.id,
        plainLanguage: finding.id,
      })),
      limitations: [],
    }),
  } as unknown as VerificationReportService;
}

const FOUNDER = '00000000-0000-7000-8000-000000000001';

let published: NfosEvent[];
let trail: FakeAuditTrail;
let clock: Date;

const publisher: EventPublisher = {
  publish: (event) => {
    published.push(event);
  },
};

function build(findings: FindingStub[] = []): AlertingServiceImpl {
  return new AlertingServiceImpl(stubVerification(findings), trail, publisher, () => clock);
}

beforeEach(() => {
  published = [];
  trail = new FakeAuditTrail();
  clock = new Date('2026-09-01T02:00:00.000Z');
});

describe('AlertingService', () => {
  describe('raising', () => {
    it('raises an alert for a failure that previously reached nobody', async () => {
      // Before this, a failed integrity check reached a person through one
      // thing: a red GitHub Actions run. FR-176 put it on the dashboard,
      // which reaches the founder who is looking at the dashboard. This is
      // the path to the one who is not.
      const outcome = await build([{ id: 'ledger-balances', status: 'FAIL' }]).checkVerification();

      expect(outcome.booksAreSound).toBe(false);
      expect(outcome.raised).not.toBeNull();
      expect(outcome.raised!.status).toBe('OPEN');
      expect(outcome.raised!.failed).toBe(1);
      expect(outcome.raised!.failedCheckIds).toEqual(['ledger-balances']);
    });

    it('writes the durable record BEFORE it publishes the event', async () => {
      // The bus is explicitly best-effort — asynchronous, no replay,
      // failures logged and dropped. That is right for a "go re-fetch"
      // signal and wrong for the record of a failed integrity check. If the
      // event went first, a subscriber could be handed an id that names
      // nothing, and a crash between the two would leave an alert that was
      // announced and never stored.
      const service = build([{ id: 'ledger-balances', status: 'FAIL' }]);
      const publishedIds: string[] = [];
      const recordingPublisher: EventPublisher = {
        publish: (event) => {
          // At publish time the row must already be there to look up.
          publishedIds.push(
            trail.rows.some((row) => row.id === (event.payload as { alertId?: string }).alertId)
              ? 'row-exists'
              : 'row-missing',
          );
        },
      };
      const withRecordingPublisher = new AlertingServiceImpl(
        stubVerification([{ id: 'ledger-balances', status: 'FAIL' }]),
        trail,
        recordingPublisher,
        () => clock,
      );
      await withRecordingPublisher.checkVerification();
      void service;

      expect(publishedIds).toEqual(['row-exists']);
    });

    it('publishes ids and bare facts, never the alert’s prose', async () => {
      // Payload discipline §2.4. A channel fetches the record; an event is
      // a signal, and prose duplicated into one is a second copy of a
      // serious message that can drift from the first.
      await build([{ id: 'ledger-balances', status: 'FAIL' }]).checkVerification();

      const raised = published.find((event) => event.eventType === 'alert.raised')!;
      expect(Object.keys(raised.payload as object).sort()).toEqual([
        'alertId',
        'fingerprint',
        'kind',
        'severity',
      ]);
    });

    it('says nothing at all when the books are sound', async () => {
      const outcome = await build([{ id: 'ledger-balances', status: 'PASS' }]).checkVerification();

      expect(outcome.booksAreSound).toBe(true);
      expect(outcome.raised).toBeNull();
      expect(published).toEqual([]);
    });

    it('does not alert on a warning, which the dashboard already carries', async () => {
      // A severity used for everything stops meaning anything, and a
      // channel that can wake somebody must be reserved for the case where
      // waking them is right. FR-176's panel still shows the warning.
      const outcome = await build([
        { id: 'unusual-round-numbers', status: 'WARNING' },
      ]).checkVerification();

      expect(outcome.raised).toBeNull();
      expect(outcome.booksAreSound).toBe(true);
    });
  });

  describe('not becoming wallpaper', () => {
    it('does not raise the same failure a second time', async () => {
      // The failure this rule prevents: the same broken check shouts every
      // night, the reader learns to dismiss the channel, and the one night
      // it says something new they dismiss that too.
      const service = build([{ id: 'ledger-balances', status: 'FAIL' }]);

      const first = await service.checkVerification();
      clock = new Date('2026-09-02T02:00:00.000Z');
      const second = await service.checkVerification();

      expect(first.raised).not.toBeNull();
      expect(second.raised).toBeNull();
      expect(second.alreadyKnown!.id).toBe(first.raised!.id);
      expect((await service.listAlerts()).length).toBe(1);
    });

    it('reports a suppressed repeat differently from a clean run', async () => {
      // `booksAreSound: false, raised: null` alone reads as nothing having
      // happened, which is the opposite of the truth. A caller — a job, a
      // CLI, a screen — has to be able to tell "still broken, already told
      // you" from "fine".
      const service = build([{ id: 'ledger-balances', status: 'FAIL' }]);
      await service.checkVerification();
      const second = await service.checkVerification();

      expect(second.booksAreSound).toBe(false);
      expect(second.alreadyKnown).not.toBeNull();
    });

    it('stays quiet about a failure that has been acknowledged', async () => {
      // Acknowledging silences a failure until it goes away and comes back
      // — not until tomorrow. An acknowledgement that expired overnight
      // would be a button that does nothing.
      const service = build([{ id: 'ledger-balances', status: 'FAIL' }]);
      const first = await service.checkVerification();
      await service.acknowledge(first.raised!.id, FOUNDER);

      const second = await service.checkVerification();

      expect(second.raised).toBeNull();
      expect(second.alreadyKnown!.status).toBe('ACKNOWLEDGED');
    });

    it('still raises a DIFFERENT failure while an old one is acknowledged', async () => {
      // Being told about a new problem is never suppressed by having seen
      // an old one. The fingerprint is built from WHICH checks failed, so a
      // different check is a different alert.
      const service = build([{ id: 'ledger-balances', status: 'FAIL' }]);
      const first = await service.checkVerification();
      await service.acknowledge(first.raised!.id, FOUNDER);

      const later = new AlertingServiceImpl(
        stubVerification([{ id: 'money-balances-agree', status: 'FAIL' }]),
        trail,
        publisher,
        () => clock,
      );
      const outcome = await later.checkVerification();

      expect(outcome.raised).not.toBeNull();
      expect(outcome.raised!.failedCheckIds).toEqual(['money-balances-agree']);
      // And the one that is no longer failing is closed rather than left
      // standing as a permanent, untrue warning.
      expect(outcome.resolved.map((alert) => alert.id)).toEqual([first.raised!.id]);
    });

    it('treats two checks failing as a different situation from one', async () => {
      const service = build([{ id: 'a', status: 'FAIL' }]);
      const first = await service.checkVerification();

      const worse = new AlertingServiceImpl(
        stubVerification([
          { id: 'a', status: 'FAIL' },
          { id: 'b', status: 'FAIL' },
        ]),
        trail,
        publisher,
        () => clock,
      );
      const outcome = await worse.checkVerification();

      expect(outcome.raised).not.toBeNull();
      expect(outcome.raised!.fingerprint).not.toBe(first.raised!.fingerprint);
    });

    it('raises again after the failure has gone away and come back', async () => {
      // A recurring fault is news every time it recurs. Resolution is what
      // re-arms the alert, and it is recorded rather than inferred.
      const failing = build([{ id: 'ledger-balances', status: 'FAIL' }]);
      const first = await failing.checkVerification();

      const clean = new AlertingServiceImpl(
        stubVerification([{ id: 'ledger-balances', status: 'PASS' }]),
        trail,
        publisher,
        () => clock,
      );
      const cleared = await clean.checkVerification();

      const again = await failing.checkVerification();

      expect(cleared.resolved.map((alert) => alert.id)).toEqual([first.raised!.id]);
      expect(again.raised).not.toBeNull();
      expect(again.raised!.id).not.toBe(first.raised!.id);
    });
  });

  describe('acknowledgement', () => {
    it('records who said they had seen it, and when', async () => {
      const service = build([{ id: 'ledger-balances', status: 'FAIL' }]);
      const { raised } = await service.checkVerification();
      clock = new Date('2026-09-01T09:30:00.000Z');

      const acknowledged = await service.acknowledge(raised!.id, FOUNDER);

      expect(acknowledged.status).toBe('ACKNOWLEDGED');
      expect(acknowledged.acknowledgedByFounderId).toBe(FOUNDER);
      expect(acknowledged.acknowledgedAt!.toISOString()).toBe('2026-09-01T09:30:00.000Z');
    });

    it('survives being read back — the status is derived from the rows, not held in memory', async () => {
      // The whole point of a durable record: somebody arriving on Monday
      // asks what fired over the weekend and gets an answer, from a process
      // that was not running when it fired.
      const service = build([{ id: 'ledger-balances', status: 'FAIL' }]);
      const { raised } = await service.checkVerification();
      await service.acknowledge(raised!.id, FOUNDER);

      const freshService = new AlertingServiceImpl(
        stubVerification(),
        trail,
        publisher,
        () => clock,
      );
      const [alert] = await freshService.listAlerts();

      expect(alert!.status).toBe('ACKNOWLEDGED');
      expect(alert!.acknowledgedByFounderId).toBe(FOUNDER);
    });

    it('never edits the raise — an acknowledgement is a new row', async () => {
      // The trail is append-only and hash-chained. If acknowledging mutated
      // the original row, the record of the failure could be altered by the
      // person it was about, which is the one thing the chain exists to
      // make impossible.
      const service = build([{ id: 'ledger-balances', status: 'FAIL' }]);
      const { raised } = await service.checkVerification();
      const raiseRow = { ...trail.rows.find((row) => row.id === raised!.id)! };

      await service.acknowledge(raised!.id, FOUNDER);

      expect(trail.rows.find((row) => row.id === raised!.id)).toEqual(raiseRow);
      expect(trail.rows).toHaveLength(2);
      expect(trail.rows[1]!.eventType).toBe('alert.acknowledged');
      expect(trail.rows[1]!.entityId).toBe(raised!.id);
    });

    it('is idempotent — saying "seen" twice is not an error', async () => {
      // Someone who taps Seen twice has said the same true thing twice, and
      // an error there would be the product arguing with them about it.
      const service = build([{ id: 'ledger-balances', status: 'FAIL' }]);
      const { raised } = await service.checkVerification();

      const first = await service.acknowledge(raised!.id, FOUNDER);
      const second = await service.acknowledge(raised!.id, FOUNDER);

      expect(second.acknowledgedAt).toEqual(first.acknowledgedAt);
      expect(trail.rows.filter((row) => row.eventType === 'alert.acknowledged')).toHaveLength(1);
    });

    it('can still acknowledge something that has since been fixed', async () => {
      // "I saw that this happened" is worth recording about a failure that
      // has gone away — it is the sentence an auditor asks for.
      const service = build([{ id: 'ledger-balances', status: 'FAIL' }]);
      const { raised } = await service.checkVerification();
      const clean = new AlertingServiceImpl(
        stubVerification([{ id: 'ledger-balances', status: 'PASS' }]),
        trail,
        publisher,
        () => clock,
      );
      await clean.checkVerification();

      const acknowledged = await service.acknowledge(raised!.id, FOUNDER);

      expect(acknowledged.status).toBe('ACKNOWLEDGED');
      expect(acknowledged.resolvedAt).not.toBeNull();
    });

    it('refuses an id that names no alert', async () => {
      const service = build();
      await expect(service.acknowledge('not-an-alert', FOUNDER)).rejects.toBeInstanceOf(
        NotFoundError,
      );
    });
  });

  describe('reading them back', () => {
    it('filters by state so a screen can show only what is still open', async () => {
      const service = build([{ id: 'a', status: 'FAIL' }]);
      const first = await service.checkVerification();
      const clean = new AlertingServiceImpl(stubVerification(), trail, publisher, () => clock);
      await clean.checkVerification();
      const again = await service.checkVerification();

      expect((await service.listAlerts({ status: 'OPEN' })).map((a) => a.id)).toEqual([
        again.raised!.id,
      ]);
      expect((await service.listAlerts({ status: 'RESOLVED' })).map((a) => a.id)).toEqual([
        first.raised!.id,
      ]);
    });

    it('returns them newest first', async () => {
      const service = build([{ id: 'a', status: 'FAIL' }]);
      const first = await service.checkVerification();
      const clean = new AlertingServiceImpl(stubVerification(), trail, publisher, () => clock);
      await clean.checkVerification();
      const second = await service.checkVerification();

      expect((await service.listAlerts()).map((alert) => alert.id)).toEqual([
        second.raised!.id,
        first.raised!.id,
      ]);
    });

    it('keeps the counts the alert was raised with, not today’s', async () => {
      // An alert read six weeks later must still say what it said at the
      // time. Re-rendering it against the current ledger would rewrite
      // history every time somebody opened the list.
      const service = build([
        { id: 'a', status: 'FAIL' },
        { id: 'b', status: 'WARNING' },
      ]);
      await service.checkVerification();

      const [alert] = await service.listAlerts();
      expect(alert!.failed).toBe(1);
      expect(alert!.warnings).toBe(1);
      expect(alert!.detectedAt).toBe('2026-09-01T02:00:00.000Z');
    });
  });

  describe('the words it sends (V-01)', () => {
    it('writes an alert a non-accountant can act on, with no banned term in it', async () => {
      // An alert reaches whoever is on the receiving end and there is no
      // mode switch on an email. These strings are written once here so a
      // screen and a channel can never describe the same failure
      // differently, which makes this the one place to check them.
      const banned =
        /\b(debits?|credits?|journals?|ledgers?|posted|posting|accruals?|double[- ]entry|trial balances?)\b/i;

      const { raised } = await build([
        { id: 'ledger-balances', status: 'FAIL' },
      ]).checkVerification();

      expect(banned.test(raised!.title), raised!.title).toBe(false);
      expect(banned.test(raised!.body), raised!.body).toBe(false);
      expect(banned.test(raised!.actionLabel), raised!.actionLabel).toBe(false);
      // And it says where to go. An alert that names a problem without a
      // route to it is a nag.
      expect(raised!.actionHref.startsWith('/')).toBe(true);
    });

    it('agrees with itself about how many checks failed', async () => {
      const { raised } = await build([
        { id: 'a', status: 'FAIL' },
        { id: 'b', status: 'FAIL' },
      ]).checkVerification();

      expect(raised!.title).toContain('2 safety checks');
    });
  });
});
