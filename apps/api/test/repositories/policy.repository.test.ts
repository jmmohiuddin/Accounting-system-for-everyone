import { describe, it, expect } from 'vitest';
import { isLiveDatabaseAvailable, withRollback } from '../helpers/db-test.js';
import { PrismaPolicyRepository } from '../../src/repositories/policy-repository/policy.repository.js';

/**
 * No current Service Layer consumer (see the interface's own file
 * comment) — this is the only live-database coverage PolicyRepository
 * has, proving it correctly reads the seeded key/value policies
 * (Development Specification §7) rather than asserting anything about
 * how a future service will use it.
 */
const dbAvailable = await isLiveDatabaseAvailable();

describe.skipIf(!dbAvailable)('PrismaPolicyRepository (live database)', () => {
  it('findAll returns the 8 seeded default policies', async () => {
    await withRollback(async (tx) => {
      const repo = new PrismaPolicyRepository(tx);
      const policies = await repo.findAll();
      expect(policies).toHaveLength(8);
      expect(policies.map((p) => p.key)).toContain('expense_receipt_threshold');
      expect(policies.map((p) => p.key)).toContain('subscription_reminder_window_days');
    });
  });

  it('findByKey returns the matching row with its decimal-string value, null for an unknown key', async () => {
    await withRollback(async (tx) => {
      const repo = new PrismaPolicyRepository(tx);
      const found = await repo.findByKey('expense_receipt_threshold');
      // Monetary policy values are stored as decimal-string literals, never
      // native JSON numbers (implementation rule 3) — proves the repository
      // returns the raw JSON value unmodified, no float coercion anywhere
      // in this read path.
      expect(found?.value).toBe('5000.00');

      const missing = await repo.findByKey('does_not_exist');
      expect(missing).toBeNull();
    });
  });
});
