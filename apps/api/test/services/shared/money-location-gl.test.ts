import { describe, it, expect } from 'vitest';
import { accountRoleForMoneyAccountType } from '../../../src/services/shared/money-location-gl.js';

describe('accountRoleForMoneyAccountType', () => {
  it('maps BANK to the BANK role', () => {
    expect(accountRoleForMoneyAccountType('BANK')).toBe('BANK');
  });
  // The one row where the two vocabularies disagree: the Money Location
  // type is WALLET, the GL role is MOBILE_WALLET. Asserted explicitly
  // because a copy-paste "fix" of that asymmetry would silently send every
  // wallet posting to an unbound role.
  it('maps WALLET to the MOBILE_WALLET role', () => {
    expect(accountRoleForMoneyAccountType('WALLET')).toBe('MOBILE_WALLET');
  });
  it('maps CASH to the CASH role', () => {
    expect(accountRoleForMoneyAccountType('CASH')).toBe('CASH');
  });
});
