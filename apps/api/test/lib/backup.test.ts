import { describe, expect, it } from 'vitest';
import { Prisma } from '@prisma/client';
import {
  countRowsPerTable,
  deserializeRow,
  serializeRow,
  TABLE_RESTORE_ORDER,
  type ExportedData,
} from '../../src/lib/backup.js';

/** Mimics the real round trip a row takes through a backup bundle:
 * serialize -> JSON.stringify (as writeEncryptedData does) -> JSON.parse
 * (as readEncryptedData does) -> deserialize. Decimal/Date/BigInt values
 * only survive this if they're correctly tagged -- a plain JSON.stringify
 * of a Decimal or a BigInt would silently lose type information (or, for
 * BigInt, throw outright), which is exactly the bug this format exists to
 * avoid for financial data. */
function roundTrip(row: Record<string, unknown>): Record<string, unknown> {
  const serialized = serializeRow(row);
  const wireFormat = JSON.parse(JSON.stringify(serialized)) as Record<string, unknown>;
  return deserializeRow(wireFormat);
}

describe('backup row serialization', () => {
  it('round-trips a Decimal (money amount) exactly, not through floating point', () => {
    const row = { amount: new Prisma.Decimal('12345.67') };
    const result = roundTrip(row);
    expect(result.amount).toBeInstanceOf(Prisma.Decimal);
    expect((result.amount as Prisma.Decimal).equals(new Prisma.Decimal('12345.67'))).toBe(true);
  });

  it('round-trips a Decimal with more precision than a float can hold safely', () => {
    const row = { amount: new Prisma.Decimal('0.1') };
    const result = roundTrip(row);
    // The classic 0.1 + 0.2 float trap -- proves this never touches Number.
    expect((result.amount as Prisma.Decimal).plus('0.2').toString()).toBe('0.3');
  });

  it('round-trips a Date', () => {
    const date = new Date('2026-08-10T12:34:56.789Z');
    const result = roundTrip({ createdAt: date });
    expect(result.createdAt).toBeInstanceOf(Date);
    expect((result.createdAt as Date).toISOString()).toBe(date.toISOString());
  });

  it('round-trips a BigInt (audit_events.sequence)', () => {
    const result = roundTrip({ sequence: 9007199254740993n });
    expect(typeof result.sequence).toBe('bigint');
    expect(result.sequence).toBe(9007199254740993n);
  });

  it('round-trips null values', () => {
    const result = roundTrip({ description: null, amount: new Prisma.Decimal('5.00') });
    expect(result.description).toBeNull();
  });

  it('round-trips a plain JSON column value (Policy.value / AuditEvent.payload) untouched', () => {
    const payload = {
      eventType: 'client.created',
      clientId: 'abc-123',
      nested: { flag: true, n: 3 },
    };
    const result = roundTrip({ payload });
    expect(result.payload).toEqual(payload);
  });

  it('round-trips a row with a mix of every type at once', () => {
    const row = {
      id: 'uuid-1',
      amount: new Prisma.Decimal('999.99'),
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
      sequence: 42n,
      metadata: { a: 1, b: [1, 2, 3] },
      note: null,
      active: true,
    };
    const result = roundTrip(row);
    expect(result.id).toBe('uuid-1');
    expect((result.amount as Prisma.Decimal).equals('999.99')).toBe(true);
    expect((result.createdAt as Date).toISOString()).toBe('2026-01-01T00:00:00.000Z');
    expect(result.sequence).toBe(42n);
    expect(result.metadata).toEqual({ a: 1, b: [1, 2, 3] });
    expect(result.note).toBeNull();
    expect(result.active).toBe(true);
  });
});

describe('TABLE_RESTORE_ORDER', () => {
  it('has no duplicate table names', () => {
    expect(new Set(TABLE_RESTORE_ORDER).size).toBe(TABLE_RESTORE_ORDER.length);
  });

  it('orders every table after every table it depends on', () => {
    // Ground-truthed against the live database's actual FK constraints
    // (see the comment above TABLE_RESTORE_ORDER in backup.ts) -- this
    // test just re-asserts the invariant the list exists to satisfy, so a
    // future edit that breaks the order fails loudly here instead of only
    // at restore time.
    const index = new Map(TABLE_RESTORE_ORDER.map((t, i) => [t, i]));
    const dependsOn: Record<string, string[]> = {
      accounts: ['founders'],
      refresh_tokens: ['founders'],
      deals: ['clients', 'founders'],
      entity_tags: ['tags'],
      bills: ['vendors', 'accounts', 'founders'],
      bill_lines: ['bills'],
      budgets: ['accounts', 'founders'],
      recurring_items: ['accounts', 'vendors', 'money_accounts', 'founders'],
      invoices: ['founders', 'accounts', 'clients', 'deals'],
      invoice_lines: ['invoices'],
      journal_entries: ['founders'],
      journal_lines: ['accounts', 'journal_entries', 'founders', 'money_accounts'],
      assets: ['founders', 'journal_entries'],
      office_expenses: ['founders', 'money_accounts', 'journal_entries'],
      payments: ['bills', 'money_accounts', 'journal_entries', 'founders'],
      receipts: ['money_accounts', 'invoices', 'founders', 'journal_entries'],
      recurring_item_renewals: ['founders', 'recurring_items', 'journal_entries'],
      statement_imports: ['founders', 'money_accounts'],
      statement_lines: ['statement_imports'],
      reconciliation_matches: ['founders', 'statement_lines', 'money_accounts', 'journal_lines'],
      reconciliation_reports: ['statement_imports', 'founders'],
      documents: ['founders'],
    };
    for (const [child, parents] of Object.entries(dependsOn)) {
      for (const parent of parents) {
        expect(index.get(child)!, `${child} must come after ${parent}`).toBeGreaterThan(
          index.get(parent)!,
        );
      }
    }
  });
});

describe('countRowsPerTable', () => {
  it('counts every table in TABLE_RESTORE_ORDER, defaulting to 0 for tables absent from the data', () => {
    const data: ExportedData = { founders: [{ id: '1' }, { id: '2' }] };
    const counts = countRowsPerTable(data);
    expect(counts.founders).toBe(2);
    expect(counts.clients).toBe(0);
    expect(Object.keys(counts)).toHaveLength(TABLE_RESTORE_ORDER.length);
  });
});
