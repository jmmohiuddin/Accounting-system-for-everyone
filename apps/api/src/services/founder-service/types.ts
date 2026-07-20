import type { FounderEquityBalance } from '../balance-engine/types.js';

export interface FounderSummary {
  id: string;
  name: string;
  /** Architecture SEC-02 — surfaced so the frontend can show enrollment
   * status without a second request; owned by the Auth Service, this is a
   * read-only projection of it. */
  mfaEnabled: boolean;
}

/**
 * A founder's full equity picture — thin wrapper over Balance Engine's
 * FounderEquityBalance, kept as its own type here so callers depend on
 * Founder Service's contract, not Balance Engine's internals directly.
 */
export type FounderProfile = FounderEquityBalance;

/**
 * Read-only. Founder identity itself has no create/update/archive path in
 * Phase 1A — exactly two rows exist, seeded once (Architecture SEC-01).
 * Auth fields (password, MFA) belong to the future Founder Login feature,
 * not this service.
 */
export interface FounderService {
  listFounders(): Promise<FounderSummary[]>;
  getFounderById(id: string): Promise<FounderSummary>;
  getFounderProfile(id: string): Promise<FounderProfile>;
}
