import { describe, it, expect } from 'vitest';
import { glCodeForMoneyAccountType } from '../../../src/services/shared/money-location-gl.js';

describe('glCodeForMoneyAccountType', () => {
  it('maps BANK to 1100', () => {
    expect(glCodeForMoneyAccountType('BANK')).toBe('1100');
  });
  it('maps WALLET to 1120', () => {
    expect(glCodeForMoneyAccountType('WALLET')).toBe('1120');
  });
  it('maps CASH to 1150', () => {
    expect(glCodeForMoneyAccountType('CASH')).toBe('1150');
  });
});
