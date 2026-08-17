import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  POLICY_DEFINITIONS,
  POLICY_KEYS,
  dormantPolicies,
  effectivePolicies,
} from '../../../src/services/policy-service/policy-registry.js';

/**
 * ══════════════════════════════════════════════════════════════════════
 *  "Stored, validated, and read by nothing"
 * ══════════════════════════════════════════════════════════════════════
 *
 * `seed.ts` wrote eight policy rows. Six were read by nothing anywhere in
 * the product; a seventh — `reconciliation_date_tolerance_days` — appeared
 * in the source exactly once, inside a comment in `config/tax-policy.ts`
 * complaining that nothing read it, while `matching-engine.ts` hard-coded
 * the same number three lines from where it would have been used.
 *
 * The register fixes that by declaring, per key, whether a consumer exists.
 * A declaration is a claim, and a claim nobody checks is how the original
 * defect got in. So the first test below **scans the source for a reader**
 * and fails when the claim and the code disagree, in either direction.
 *
 * This is a source scan, and source scans are usually a bad idea. It earns
 * its place because the property being asserted — "somewhere in this
 * program, something reads this" — is not expressible any other way: a unit
 * test can only prove that a function works when called, never that
 * anything calls it. That is exactly the gap the defect lived in.
 */

const SRC = resolve(process.cwd(), 'src');

function sourceFiles(directory: string): string[] {
  const found: string[] = [];
  for (const entry of readdirSync(directory)) {
    const path = join(directory, entry);
    if (statSync(path).isDirectory()) {
      found.push(...sourceFiles(path));
    } else if (path.endsWith('.ts')) {
      found.push(path);
    }
  }
  return found;
}

/**
 * The whole policy module is excluded from the scan.
 *
 * It declares the keys, and it reads and writes them generically over the
 * register — so it mentions all eight by construction and would make every
 * one of them look consumed. A consumer is something OUTSIDE this module
 * that reaches for a specific value in order to do something specific.
 *
 * `routes/policy.ts` is deliberately NOT excluded. Its list and save
 * endpoints name no key at all (they go through the service generically),
 * so the only thing the scan can match there is the guidance endpoint's
 * call to a named reader — which is a real consumer at a published
 * boundary, not an artefact of the scan.
 */
const POLICY_MODULE = join('services', 'policy-service');

/**
 * The two spellings that count as reading a policy:
 *
 *   1. the key itself, or the register's constant for it — a consumer that
 *      goes to `findByKey` directly, like SubscriptionService, which
 *      predates this register;
 *   2. the typed reader named in the definition's `readVia` — the way every
 *      consumer written since should get at a value.
 */
function consumersOf(definition: { key: string; readVia?: string }): string[] {
  const constantName = Object.entries(POLICY_KEYS).find(([, v]) => v === definition.key)?.[0];
  const needles = [definition.key];
  if (constantName) needles.push(`POLICY_KEYS.${constantName}`);
  if (definition.readVia) needles.push(definition.readVia);

  return sourceFiles(SRC)
    .filter((path) => !path.includes(POLICY_MODULE))
    .filter((path) => {
      const text = readFileSync(path, 'utf8');
      return needles.some((needle) => text.includes(needle));
    })
    .map((path) => path.slice(SRC.length + 1));
}

describe('the policy register', () => {
  it('finds the source tree it is meant to scan', () => {
    // A scan that silently matched nothing would report every setting as
    // dormant and pass the "no consumer" test for all of them. Prove the
    // scanner works before trusting anything it says.
    expect(sourceFiles(SRC).length).toBeGreaterThan(100);
  });

  it('every setting it offers is actually read by something', () => {
    // The claim `inEffect: true` means "changing this changes the product".
    // If it is set on a key nothing reads, a founder edits a number, is told
    // it saved, and nothing happens — the original defect, with a settings
    // screen on top making it look deliberate.
    const liars = effectivePolicies()
      .filter((definition) => consumersOf(definition).length === 0)
      .map((definition) => definition.key);

    expect(liars).toEqual([]);
  });

  it('every setting it withholds really is read by nothing', () => {
    // The other direction, and the one that keeps this file honest over
    // time. When somebody finally wires up the reserve floor, this fails
    // and tells them to stop hiding the setting from the founder.
    const readyToOffer = dormantPolicies()
      .filter((definition) => consumersOf(definition).length > 0)
      .map((definition) => `${definition.key} (read by ${consumersOf(definition).join(', ')})`);

    expect(readyToOffer).toEqual([]);
  });

  it('says HOW every live setting is read, so the claim can be checked at all', () => {
    // Without `readVia` the scan can only look for the raw key, and a
    // consumer that goes through a typed reader — which is how every
    // consumer written since this register should do it — would be
    // invisible to it. The check would then quietly weaken to "somebody
    // spelled the key somewhere".
    const unnamed = effectivePolicies()
      .filter((definition) => (definition.readVia ?? '').trim().length === 0)
      .map((definition) => definition.key);

    expect(unnamed).toEqual([]);
  });

  it('says why, for every setting it withholds', () => {
    // An omission with no stated reason is indistinguishable from an
    // oversight, and six months later nobody can tell which it was.
    const unexplained = dormantPolicies()
      .filter((definition) => (definition.notInEffectBecause ?? '').trim().length === 0)
      .map((definition) => definition.key);

    expect(unexplained).toEqual([]);
  });

  it('names the three settings that are live, and no others', () => {
    // Asserted by name so that turning a setting on is a deliberate edit to
    // this list rather than a side effect of touching the register.
    expect(effectivePolicies().map((definition) => definition.key)).toEqual([
      POLICY_KEYS.ASSET_CAPITALIZATION_THRESHOLD,
      POLICY_KEYS.RECONCILIATION_DATE_TOLERANCE_DAYS,
      POLICY_KEYS.SUBSCRIPTION_REMINDER_WINDOW_DAYS,
    ]);
  });

  it('gives every setting a label, a reason to care, and a stated effect', () => {
    for (const definition of POLICY_DEFINITIONS) {
      expect(definition.label.length, definition.key).toBeGreaterThan(0);
      expect(definition.help.length, definition.key).toBeGreaterThan(0);
      expect(definition.effect.length, definition.key).toBeGreaterThan(0);
      // `help` explains the idea, `effect` names what changes. A settings
      // screen where the two are the same sentence tells the founder what
      // the thing is and never what it does.
      expect(definition.effect, definition.key).not.toBe(definition.help);
    }
  });

  it('accepts its own defaults', () => {
    // A default that fails its own validator would mean every unconfigured
    // business runs on a value the product would refuse to save.
    for (const definition of POLICY_DEFINITIONS) {
      expect(() => definition.validate(definition.defaultValue), definition.key).not.toThrow();
    }
  });

  it('agrees with what the seed writes', () => {
    // `seed.ts` still inserts these rows, so its values are now a second
    // copy of the defaults above. Two copies that disagree would mean a
    // freshly seeded business and a never-configured one behave
    // differently, which is precisely the kind of difference nobody thinks
    // to look for.
    const seed = readFileSync(resolve(process.cwd(), 'prisma', 'seed.ts'), 'utf8');
    const policyBlock = seed.slice(seed.indexOf('const policies:'));

    for (const definition of POLICY_DEFINITIONS) {
      const match = policyBlock.match(
        // A nested object has to be matched before the single-line
        // alternative, or the `[^,\n]+` branch wins and captures `{`.
        new RegExp(`${definition.key}:\\s*(\\{[^}]*\\}|[^,\\n]+)`, 's'),
      );
      // A key the seed does not write is fine — the default covers it.
      if (!match) continue;

      const literal = match[1]!.trim();
      const expected = definition.defaultValue;
      if (typeof expected === 'string') {
        expect(literal, definition.key).toBe(`'${expected}'`);
      } else if (typeof expected === 'number' || typeof expected === 'boolean') {
        expect(literal, definition.key).toBe(String(expected));
      } else {
        // The weights object: compare the numbers it names, not its
        // formatting.
        for (const [name, weight] of Object.entries(expected)) {
          expect(literal, `${definition.key}.${name}`).toContain(`${name}: ${weight}`);
        }
      }
    }
  });

  it('keeps every key unique', () => {
    const keys = POLICY_DEFINITIONS.map((definition) => definition.key);
    expect(new Set(keys).size).toBe(keys.length);
  });
});
