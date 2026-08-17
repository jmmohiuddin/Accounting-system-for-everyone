import { describe, expect, it, vi } from 'vitest';
import { AlertingServiceImpl } from '../../../src/services/alerting-service/alerting.service.js';
import { AuditTrailServiceImpl } from '../../../src/services/audit-trail-service/audit-trail.service.js';
import { PrismaAuditEventRepository } from '../../../src/repositories/audit-event-repository/audit-event.repository.js';
import type { AuditChainUnitOfWork } from '../../../src/repositories/audit-chain-unit-of-work/types.js';
import type { VerificationReportService } from '../../../src/services/verification-report-service/types.js';
import type { EventPublisher } from '../../../src/events/event-bus.js';
import { getSeededFounders, isLiveDatabaseAvailable, withRollback } from '../../helpers/db-test.js';

/**
 * The alert record, against a REAL `audit_events` table.
 *
 * `alerting.service.test.ts` proves the decisions — when to speak, when to
 * stay quiet, how state is derived — against an in-memory fake, which is
 * this project's convention for a service unit test. What a fake can never
 * prove is the assumption the whole design rests on: that this record fits
 * in the existing table with **no migration**.
 *
 * Three column-level facts have to hold, and every one of them is a way the
 * design could be quietly wrong:
 *
 *   `eventType`  a plain String, so a new kind of record needs no enum
 *                change (the schema's own comment promises this)
 *   `entityId`   nullable — a raise names no entity, it IS the entity
 *   `founderId`  nullable — a check failed; nobody did it
 *
 * If any of those were wrong the unit tests would still pass and the
 * feature would fail the first time it fired in production, which is the
 * worst possible place to find out.
 *
 * The chain's SERIALIZABLE unit of work is replaced with one that runs the
 * same callback against the rollback transaction's own client — not to
 * avoid the isolation level, but because `withRollback` already holds a
 * SERIALIZABLE transaction open and Prisma cannot nest a second one inside
 * it. The repository, the hash computation and the INSERT are all the real
 * ones.
 */

const dbAvailable = await isLiveDatabaseAvailable();

function stubVerification(failedIds: string[]): VerificationReportService {
  return {
    run: vi.fn().mockResolvedValue({
      generatedAt: '2026-09-01T00:00:00.000Z',
      overallStatus: failedIds.length > 0 ? 'FAIL' : 'PASS',
      headline: '',
      summary: '',
      passed: 8,
      failed: failedIds.length,
      warnings: 0,
      findings: failedIds.map((id) => ({ id, status: 'FAIL', title: id, plainLanguage: id })),
      limitations: [],
    }),
  } as unknown as VerificationReportService;
}

const silentPublisher: EventPublisher = { publish: () => undefined };

describe.skipIf(!dbAvailable)('the alert record fits the existing audit trail', () => {
  it('writes a raise with no founder and no entity, and reads it back', async () => {
    await withRollback(async (tx) => {
      const reads = new PrismaAuditEventRepository(tx);
      const unitOfWork: AuditChainUnitOfWork = {
        runSerializable: (fn) => fn({ auditEventRepository: reads }),
      };
      const trail = new AuditTrailServiceImpl(unitOfWork, reads);
      const service = new AlertingServiceImpl(
        stubVerification(['money-balances-agree']),
        trail,
        silentPublisher,
        () => new Date('2026-09-01T02:00:00.000Z'),
      );

      const outcome = await service.checkVerification();
      expect(outcome.raised).not.toBeNull();

      const row = await tx.auditEvent.findUniqueOrThrow({ where: { id: outcome.raised!.id } });
      expect(row.eventType).toBe('alert.raised');
      expect(row.entityType).toBe('alert');
      expect(row.entityId).toBeNull();
      expect(row.founderId).toBeNull();
      // Hash-chained like every other row in the table — the alert is
      // tamper-evident for free, which is the reason for reusing this
      // table rather than adding one.
      expect(row.hash).toMatch(/^[0-9a-f]{64}$/);

      // And it is findable by the same filter the service queries with.
      const [alert] = await service.listAlerts();
      expect(alert!.id).toBe(outcome.raised!.id);
      expect(alert!.status).toBe('OPEN');
      expect(alert!.failedCheckIds).toEqual(['money-balances-agree']);
    });
  });

  it('records an acknowledgement as a second row naming the founder, never an edit', async () => {
    await withRollback(async (tx) => {
      const founders = await getSeededFounders(tx);
      const reads = new PrismaAuditEventRepository(tx);
      const unitOfWork: AuditChainUnitOfWork = {
        runSerializable: (fn) => fn({ auditEventRepository: reads }),
      };
      const trail = new AuditTrailServiceImpl(unitOfWork, reads);
      const service = new AlertingServiceImpl(
        stubVerification(['money-balances-agree']),
        trail,
        silentPublisher,
        () => new Date('2026-09-01T02:00:00.000Z'),
      );

      const { raised } = await service.checkVerification();
      const before = await tx.auditEvent.findUniqueOrThrow({ where: { id: raised!.id } });

      await service.acknowledge(raised!.id, founders.mohiuddin.id);

      // The raise is untouched. The table is immutable by trigger, so an
      // implementation that tried to update it would fail loudly — this
      // asserts the design never asks it to.
      const after = await tx.auditEvent.findUniqueOrThrow({ where: { id: raised!.id } });
      expect(after).toEqual(before);

      const ack = await tx.auditEvent.findFirstOrThrow({
        where: { eventType: 'alert.acknowledged', entityId: raised!.id },
      });
      expect(ack.founderId).toBe(founders.mohiuddin.id);
      expect(Number(ack.sequence)).toBeGreaterThan(Number(before.sequence));

      const [alert] = await service.listAlerts();
      expect(alert!.status).toBe('ACKNOWLEDGED');
      expect(alert!.acknowledgedByFounderId).toBe(founders.mohiuddin.id);
    });
  });

  it('survives a restart — a new service instance reads the same state back', async () => {
    // The whole reason the record is durable rather than an in-memory
    // broadcast: somebody arriving on Monday asks what fired over the
    // weekend, from a process that was not running when it fired.
    await withRollback(async (tx) => {
      const reads = new PrismaAuditEventRepository(tx);
      const unitOfWork: AuditChainUnitOfWork = {
        runSerializable: (fn) => fn({ auditEventRepository: reads }),
      };
      const trail = new AuditTrailServiceImpl(unitOfWork, reads);
      const build = (failedIds: string[]) =>
        new AlertingServiceImpl(
          stubVerification(failedIds),
          trail,
          silentPublisher,
          () => new Date('2026-09-01T02:00:00.000Z'),
        );

      const { raised } = await build(['money-balances-agree']).checkVerification();

      const freshInstance = build([]);
      const [alert] = await freshInstance.listAlerts();
      expect(alert!.id).toBe(raised!.id);
      expect(alert!.title).toBe(raised!.title);
      expect(alert!.body).toBe(raised!.body);
    });
  });
});
