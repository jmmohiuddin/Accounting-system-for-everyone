import type { Policy } from '@prisma/client';

/**
 * Persistence for the Policy aggregate -- founder-configurable key/value
 * parameters (Development Specification §7). No current Service Layer
 * consumer as of Phase 1B (only the independent verification layer reads
 * policies today, deliberately outside this repository -- see
 * src/verification/balance-utils.ts's own file comment on why it never
 * shares code with the production path). Built ahead of need, the same way
 * the API contracts layer was built ahead of Phase 1C.
 */
export interface PolicyRepository {
  findAll(): Promise<Policy[]>;
  findByKey(key: string): Promise<Policy | null>;
}
