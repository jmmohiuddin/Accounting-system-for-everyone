import type { Policy } from '@prisma/client';
import { describe, expect, it, vi } from 'vitest';
import { NotFoundError, ValidationError } from '../../../src/errors/AppError.js';
import type { PolicyRepository } from '../../../src/repositories/policy-repository/types.js';
import { PolicyServiceImpl } from '../../../src/services/policy-service/policy.service.js';
import { POLICY_KEYS } from '../../../src/services/policy-service/policy-registry.js';

/**
 * The Policy Service (FR-03, FR-04).
 *
 * Stubbed storage throughout. What is under test is not that Prisma can
 * write a row — it is what a legal value is, what a MISSING row means, and
 * what happens when a founder is offered a setting nothing reads. Those are
 * decisions, and a live database would only make them slower to state.
 */

function row(key: string, value: unknown, updatedAt = new Date('2026-08-01T00:00:00.000Z')) {
  return { key, value, updatedAt } as unknown as Policy;
}

function stubPolicies(rows: Policy[] = []): PolicyRepository & {
  upsert: ReturnType<typeof vi.fn>;
} {
  const store = new Map(rows.map((r) => [r.key, r]));
  return {
    findAll: vi.fn().mockImplementation(() => Promise.resolve([...store.values()])),
    findByKey: vi.fn().mockImplementation((key: string) => Promise.resolve(store.get(key) ?? null)),
    upsert: vi.fn().mockImplementation((key: string, value: unknown) => {
      const saved = row(key, value, new Date('2026-08-17T00:00:00.000Z'));
      store.set(key, saved);
      return Promise.resolve(saved);
    }),
  } as unknown as PolicyRepository & { upsert: ReturnType<typeof vi.fn> };
}

describe('PolicyServiceImpl', () => {
  describe('reading', () => {
    it('falls back to the shipped default when no row exists', async () => {
      // A missing row must never mean "no setting". A database seeded
      // before a key existed has to behave exactly like one seeded after
      // it, or the same product behaves differently depending on when it
      // was installed.
      const service = new PolicyServiceImpl(stubPolicies([]));

      expect(await service.getReconciliationDateToleranceDays()).toBe(3);
      expect(await service.getAssetCapitalizationThreshold()).toBe('50000.00');
    });

    it('prefers the stored value over the default', async () => {
      const service = new PolicyServiceImpl(
        stubPolicies([row(POLICY_KEYS.RECONCILIATION_DATE_TOLERANCE_DAYS, 7)]),
      );

      expect(await service.getReconciliationDateToleranceDays()).toBe(7);
    });

    it('falls back rather than throwing when a stored row is malformed', async () => {
      // Genuinely reachable: `seed.ts` writes these rows directly and a
      // support engineer can edit one by hand. Throwing here would take out
      // the settings screen — the one place a founder could put it right.
      const service = new PolicyServiceImpl(
        stubPolicies([row(POLICY_KEYS.RECONCILIATION_DATE_TOLERANCE_DAYS, 'three')]),
      );

      expect(await service.getReconciliationDateToleranceDays()).toBe(3);
    });

    it('refuses a key that is not a setting this product has', async () => {
      // Not an empty setting — a bug in the caller. Inventing storage for
      // an unregistered key would recreate the untyped bag the register
      // replaced.
      const service = new PolicyServiceImpl(stubPolicies([]));

      await expect(service.getValue('made_up_key')).rejects.toBeInstanceOf(NotFoundError);
    });
  });

  describe('listing for the settings screen', () => {
    it('offers only the settings something actually reads', async () => {
      // The defect this module exists to remove. Six of the eight seeded
      // policies were read by nothing; offering them would promise
      // behaviour the product does not have.
      const service = new PolicyServiceImpl(stubPolicies([]));

      expect((await service.listSettings()).map((s) => s.key)).toEqual([
        POLICY_KEYS.ASSET_CAPITALIZATION_THRESHOLD,
        POLICY_KEYS.RECONCILIATION_DATE_TOLERANCE_DAYS,
        POLICY_KEYS.SUBSCRIPTION_REMINDER_WINDOW_DAYS,
      ]);
    });

    it('says what each setting changes, not only what it is', async () => {
      // A founder who changes a number and cannot tell whether anything
      // happened will not change another one.
      for (const setting of await new PolicyServiceImpl(stubPolicies([])).listSettings()) {
        expect(setting.effect.length, setting.key).toBeGreaterThan(0);
        expect(setting.effect, setting.key).not.toBe(setting.help);
      }
    });

    it('distinguishes never set from set to the default', async () => {
      // Two different facts. `updatedAt: null` says nobody has ever chosen
      // this value; a timestamp says somebody looked at it and decided.
      const service = new PolicyServiceImpl(
        stubPolicies([row(POLICY_KEYS.RECONCILIATION_DATE_TOLERANCE_DAYS, 3)]),
      );
      const settings = await service.listSettings();

      const tolerance = settings.find(
        (s) => s.key === POLICY_KEYS.RECONCILIATION_DATE_TOLERANCE_DAYS,
      )!;
      const threshold = settings.find((s) => s.key === POLICY_KEYS.ASSET_CAPITALIZATION_THRESHOLD)!;

      expect(tolerance.updatedAt).not.toBeNull();
      expect(tolerance.customised).toBe(false);
      expect(threshold.updatedAt).toBeNull();
    });

    it('marks a value that differs from the shipped default', async () => {
      const service = new PolicyServiceImpl(
        stubPolicies([row(POLICY_KEYS.RECONCILIATION_DATE_TOLERANCE_DAYS, 7)]),
      );
      const settings = await service.listSettings();

      expect(
        settings.find((s) => s.key === POLICY_KEYS.RECONCILIATION_DATE_TOLERANCE_DAYS)!.customised,
      ).toBe(true);
    });
  });

  describe('writing', () => {
    it('stores a valid value', async () => {
      const policies = stubPolicies([]);
      const service = new PolicyServiceImpl(policies);

      const saved = await service.setValue(POLICY_KEYS.RECONCILIATION_DATE_TOLERANCE_DAYS, 5);

      expect(saved.value).toBe(5);
      expect(policies.upsert).toHaveBeenCalledWith(
        POLICY_KEYS.RECONCILIATION_DATE_TOLERANCE_DAYS,
        5,
      );
    });

    it('normalises a money value so two spellings of one amount cannot both exist', async () => {
      // "50000" and "50000.00" are the same threshold. Storing both would
      // give the same setting two renderings, and a founder comparing two
      // screens would have to work out that they agree.
      const policies = stubPolicies([]);
      const service = new PolicyServiceImpl(policies);

      const saved = await service.setValue(POLICY_KEYS.ASSET_CAPITALIZATION_THRESHOLD, '75000');

      expect(saved.value).toBe('75000.00');
      expect(policies.upsert).toHaveBeenCalledWith(
        POLICY_KEYS.ASSET_CAPITALIZATION_THRESHOLD,
        '75000.00',
      );
    });

    it('keeps a money threshold a string, never a number', async () => {
      // Implementation rule 3. A JSON number is an IEEE-754 double, and a
      // threshold that quietly loses precision is a threshold nobody can
      // audit. Rejected at the boundary rather than coerced, so a client
      // sending a number is told, not silently corrected.
      const service = new PolicyServiceImpl(stubPolicies([]));

      await expect(
        service.setValue(POLICY_KEYS.ASSET_CAPITALIZATION_THRESHOLD, 75000),
      ).rejects.toBeInstanceOf(ValidationError);
    });

    it('rejects a tolerance outside the range that means anything', async () => {
      const service = new PolicyServiceImpl(stubPolicies([]));

      await expect(
        service.setValue(POLICY_KEYS.RECONCILIATION_DATE_TOLERANCE_DAYS, 400),
      ).rejects.toBeInstanceOf(ValidationError);
      await expect(
        service.setValue(POLICY_KEYS.RECONCILIATION_DATE_TOLERANCE_DAYS, 1.5),
      ).rejects.toBeInstanceOf(ValidationError);
    });

    it('accepts a tolerance of zero, which is a real choice', async () => {
      // "Same calendar day or nothing" is what a business whose money moves
      // instantly actually wants. A guard written with `||` instead of `??`
      // would turn this back into three and nobody would see it.
      const service = new PolicyServiceImpl(stubPolicies([]));

      const saved = await service.setValue(POLICY_KEYS.RECONCILIATION_DATE_TOLERANCE_DAYS, 0);

      expect(saved.value).toBe(0);
    });

    it('refuses to save a setting nothing reads yet', async () => {
      // A founder who sets a reserve floor and is told it was saved has
      // been told the business will hold money back. Nothing will. Failing
      // loudly is the only honest answer until a consumer exists.
      const policies = stubPolicies([]);
      const service = new PolicyServiceImpl(policies);

      await expect(service.setValue(POLICY_KEYS.RESERVE_FLOOR_AMOUNT, '1000.00')).rejects.toThrow(
        /cannot be set yet/,
      );
      expect(policies.upsert).not.toHaveBeenCalled();
    });

    it('refuses a key that is not a setting at all', async () => {
      const service = new PolicyServiceImpl(stubPolicies([]));

      await expect(service.setValue('made_up_key', 1)).rejects.toBeInstanceOf(NotFoundError);
    });

    it('explains a rejection in the founder’s own terms', async () => {
      // These messages reach a settings form directly. "Expected number,
      // received string" is a message for whoever wrote the code.
      const service = new PolicyServiceImpl(stubPolicies([]));

      await expect(
        service.setValue(POLICY_KEYS.ASSET_CAPITALIZATION_THRESHOLD, 'lots'),
      ).rejects.toThrow(/The equipment threshold is not a valid amount/);
      await expect(
        service.setValue(POLICY_KEYS.RECONCILIATION_DATE_TOLERANCE_DAYS, 45),
      ).rejects.toThrow(/must be between 0 and 30 days/);
    });
  });

  describe('capitalise-or-expense guidance (FR-111)', () => {
    it('suggests the equipment register at or above the threshold', async () => {
      const service = new PolicyServiceImpl(stubPolicies([]));

      const guidance = await service.getCapitalisationGuidance('60000.00');

      expect(guidance.recommendation).toBe('EQUIPMENT_REGISTER');
      expect(guidance.threshold).toBe('50000.00');
    });

    it('treats a purchase for exactly the threshold as at the threshold', async () => {
      // `>=`, not `>`. A threshold reads to everyone as "this much or
      // more", and a purchase for exactly the figure the founder typed
      // falling on the wrong side of their own line destroys trust in the
      // suggestion faster than being wrong would.
      const service = new PolicyServiceImpl(stubPolicies([]));

      expect((await service.getCapitalisationGuidance('50000.00')).recommendation).toBe(
        'EQUIPMENT_REGISTER',
      );
      expect((await service.getCapitalisationGuidance('49999.99')).recommendation).toBe(
        'RUNNING_COST',
      );
    });

    it('follows the founder’s own threshold, not a constant', async () => {
      // The point of FR-04. The same purchase gets a different
      // recommendation in a business that set a different line.
      const service = new PolicyServiceImpl(
        stubPolicies([row(POLICY_KEYS.ASSET_CAPITALIZATION_THRESHOLD, '10000.00')]),
      );

      const guidance = await service.getCapitalisationGuidance('12000.00');

      expect(guidance.recommendation).toBe('EQUIPMENT_REGISTER');
      expect(guidance.threshold).toBe('10000.00');
    });

    it('always gives a reason, on both answers', async () => {
      // FR-111: "presented as a recommendation with the reason — never as a
      // hard rule". A verdict with no reason is a rule with extra steps.
      const service = new PolicyServiceImpl(stubPolicies([]));

      for (const amount of ['100.00', '900000.00']) {
        const guidance = await service.getCapitalisationGuidance(amount);
        expect(guidance.reason.length, amount).toBeGreaterThan(0);
      }
    });

    it('rejects an amount that is not one', async () => {
      const service = new PolicyServiceImpl(stubPolicies([]));

      await expect(service.getCapitalisationGuidance('abc')).rejects.toBeInstanceOf(
        ValidationError,
      );
      await expect(service.getCapitalisationGuidance('-1.00')).rejects.toBeInstanceOf(
        ValidationError,
      );
    });
  });
});
