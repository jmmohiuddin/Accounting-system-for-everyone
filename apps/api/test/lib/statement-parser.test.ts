import { describe, expect, it } from 'vitest';
import { parseStatementCsv } from '../../src/lib/statement-parser.js';
import { ValidationError } from '../../src/errors/AppError.js';

const SIGNED_MAPPING = {
  dateColumn: 'Date',
  amountColumn: 'Amount',
  descriptionColumn: 'Description',
  referenceColumn: 'Reference',
};

describe('parseStatementCsv', () => {
  it('parses a signed-amount CSV into lines with the correct sign convention', () => {
    const csv = [
      'Date,Amount,Description,Reference',
      '2026-07-01,500.00,Client payment,TXN-1',
      '2026-07-02,-120.50,Office supplies,',
    ].join('\n');

    const lines = parseStatementCsv(csv, SIGNED_MAPPING);
    expect(lines).toHaveLength(2);
    expect(lines[0]?.amount.toFixed(2)).toBe('500.00');
    expect(lines[0]?.externalReference).toBe('TXN-1');
    expect(lines[1]?.amount.toFixed(2)).toBe('-120.50');
    expect(lines[1]?.externalReference).toBeNull();
  });

  it('strips currency symbols and thousand separators from amounts', () => {
    const csv = ['Date,Amount,Description', '2026-07-01,"৳1,234.56",Deposit'].join('\n');
    const lines = parseStatementCsv(csv, {
      dateColumn: 'Date',
      amountColumn: 'Amount',
      descriptionColumn: 'Description',
    });
    expect(lines[0]?.amount.toFixed(2)).toBe('1234.56');
  });

  it('computes a signed amount from separate debit/credit columns', () => {
    const csv = [
      'Date,Debit,Credit,Description',
      '2026-07-01,,500.00,Deposit',
      '2026-07-02,200.00,,Withdrawal',
    ].join('\n');
    const lines = parseStatementCsv(csv, {
      dateColumn: 'Date',
      debitColumn: 'Debit',
      creditColumn: 'Credit',
      descriptionColumn: 'Description',
    });
    expect(lines[0]?.amount.toFixed(2)).toBe('500.00');
    expect(lines[1]?.amount.toFixed(2)).toBe('-200.00');
  });

  it('rejects a mapping with neither amountColumn nor debit+credit columns', () => {
    expect(() =>
      parseStatementCsv('Date,Description\n2026-07-01,x', {
        dateColumn: 'Date',
        descriptionColumn: 'Description',
      } as never),
    ).toThrow(ValidationError);
  });

  it('rejects a non-ISO date', () => {
    const csv = ['Date,Amount,Description', '07/01/2026,500.00,x'].join('\n');
    expect(() => parseStatementCsv(csv, SIGNED_MAPPING)).toThrow(/YYYY-MM-DD/);
  });

  it('rejects an unparseable amount', () => {
    const csv = ['Date,Amount,Description', '2026-07-01,not-a-number,x'].join('\n');
    expect(() => parseStatementCsv(csv, SIGNED_MAPPING)).toThrow(ValidationError);
  });

  it('external reference is null, not empty string, when the column is blank', () => {
    const csv = ['Date,Amount,Description,Reference', '2026-07-01,500.00,x,'].join('\n');
    const lines = parseStatementCsv(csv, SIGNED_MAPPING);
    expect(lines[0]?.externalReference).toBeNull();
  });
});
