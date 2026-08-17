import { describe, it, expect } from 'vitest';
import { toAccountSummaryDto } from '../../src/api-contracts/account.js';
import { makeAccount } from '../helpers/account-fixture.js';

describe('toAccountSummaryDto', () => {
  it('passes through a non-equity account with equitySubtype and founderId null', () => {
    const dto = toAccountSummaryDto(
      makeAccount({ id: 'a1', code: '1100', name: 'Bank Account(s)', type: 'ASSET' }),
    );
    expect(dto.equitySubtype).toBeNull();
    expect(dto.founderId).toBeNull();
  });

  it('passes through a founder equity account with equitySubtype and founderId set', () => {
    const dto = toAccountSummaryDto(
      makeAccount({
        id: 'a2',
        code: '3100',
        name: 'Founder Capital — Abul Bashar Maruf',
        type: 'EQUITY',
        equitySubtype: 'CAPITAL',
        founderId: 'f1',
      }),
    );
    expect(dto.equitySubtype).toBe('CAPITAL');
    expect(dto.founderId).toBe('f1');
  });
});
