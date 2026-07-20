import type { AuditEvent } from '@prisma/client';
import { generateId } from '../../lib/id.js';
import { AUDIT_CHAIN_GENESIS, computeAuditHash } from '../../lib/audit-hash.js';
import { NotFoundError } from '../../errors/AppError.js';
import { auditChainUnitOfWork } from '../../repositories/audit-chain-unit-of-work/audit-chain-unit-of-work.js';
import type { AuditChainUnitOfWork } from '../../repositories/audit-chain-unit-of-work/types.js';
import { auditEventRepository } from '../../repositories/audit-event-repository/audit-event.repository.js';
import type {
  AuditEventListFilters,
  AuditEventPage,
  AuditEventPaginationOptions,
  AuditEventRepository,
} from '../../repositories/audit-event-repository/types.js';
import type { AuditTrailService, RecordAuditEventInput } from './types.js';

export class AuditTrailServiceImpl implements AuditTrailService {
  constructor(
    private readonly unitOfWork: AuditChainUnitOfWork = auditChainUnitOfWork,
    private readonly reads: AuditEventRepository = auditEventRepository,
  ) {}

  async record(input: RecordAuditEventInput): Promise<AuditEvent> {
    return this.unitOfWork.runSerializable(async ({ auditEventRepository: repo }) => {
      const latest = await repo.findLatest();
      const sequence = (latest?.sequence ?? 0n) + 1n;
      const prevHash = latest?.hash ?? AUDIT_CHAIN_GENESIS;

      const hash = computeAuditHash(
        {
          sequence: sequence.toString(),
          eventType: input.eventType,
          entityType: input.entityType,
          entityId: input.entityId,
          founderId: input.founderId,
          payload: input.payload,
          occurredAt: input.occurredAt,
        },
        prevHash,
      );

      return repo.create({
        id: generateId(),
        sequence,
        eventType: input.eventType,
        entityType: input.entityType,
        entityId: input.entityId,
        founderId: input.founderId,
        payload: input.payload,
        occurredAt: new Date(input.occurredAt),
        requestId: input.requestId,
        correlationId: input.correlationId,
        // The DB column is null only for the genesis row -- the hash
        // above was still computed against AUDIT_CHAIN_GENESIS for that
        // row, never against a stored null.
        prevHash: latest ? prevHash : null,
        hash,
      });
    });
  }

  async list(
    filters: AuditEventListFilters = {},
    pagination: AuditEventPaginationOptions = {},
  ): Promise<AuditEventPage> {
    return this.reads.findMany(filters, pagination);
  }

  async getById(id: string): Promise<AuditEvent> {
    const event = await this.reads.findById(id);
    if (!event) {
      throw new NotFoundError(`Audit event ${id} does not exist`);
    }
    return event;
  }

  async listForEntity(entityType: string, entityId: string): Promise<AuditEvent[]> {
    const { events } = await this.reads.findMany({ entityType, entityId }, { limit: 200 });
    return events;
  }
}

export const auditTrailService = new AuditTrailServiceImpl();
