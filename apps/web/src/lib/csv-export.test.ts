import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { toCsv, downloadCsv } from './csv-export.js';

describe('toCsv', () => {
  it('joins headers and rows with commas and CRLF line endings', () => {
    const csv = toCsv(
      ['Code', 'Name', 'Debit'],
      [
        ['1100', 'Bank Account(s)', '500.00'],
        ['4400', 'Consulting Revenue', '0.00'],
      ],
    );
    expect(csv).toBe(
      'Code,Name,Debit\r\n1100,Bank Account(s),500.00\r\n4400,Consulting Revenue,0.00',
    );
  });

  it('quotes and escapes a cell containing a comma, quote, or newline', () => {
    const csv = toCsv(['Name'], [['Founder Capital, "Primary"'], ['Multi\nLine']]);
    expect(csv).toBe('Name\r\n"Founder Capital, ""Primary"""\r\n"Multi\nLine"');
  });

  it('performs no arithmetic — cells pass through exactly as given', () => {
    const csv = toCsv(['Amount'], [['1000.00'], ['-500.00']]);
    expect(csv).toContain('1000.00');
    expect(csv).toContain('-500.00');
  });
});

describe('downloadCsv', () => {
  const originalCreateObjectURL = URL.createObjectURL;
  const originalRevokeObjectURL = URL.revokeObjectURL;

  beforeEach(() => {
    URL.createObjectURL = vi.fn(() => 'blob:mock-url');
    URL.revokeObjectURL = vi.fn();
  });

  afterEach(() => {
    URL.createObjectURL = originalCreateObjectURL;
    URL.revokeObjectURL = originalRevokeObjectURL;
  });

  it('triggers a download with the given filename', () => {
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

    downloadCsv('trial-balance-2026-01-01.csv', ['Code'], [['1100']]);

    expect(URL.createObjectURL).toHaveBeenCalledOnce();
    expect(clickSpy).toHaveBeenCalledOnce();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:mock-url');

    clickSpy.mockRestore();
  });
});
