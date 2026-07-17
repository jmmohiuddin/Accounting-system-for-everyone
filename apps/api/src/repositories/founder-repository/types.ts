import type { Founder } from '@prisma/client';

/**
 * Persistence for the Founder aggregate. Deliberately contains no rule
 * about how many founders may exist (Architecture SEC-01's "exactly two,
 * ever") or what a founder's derived equity is -- those are Service Layer
 * concerns (Equity Engine, Balance Engine). This repository only reads and
 * writes rows.
 */
export interface FounderRepository {
  /** All founders, ordered by name -- exactly the ordering every current
   * caller already depends on. */
  findAll(): Promise<Founder[]>;
  findById(id: string): Promise<Founder | null>;
}
