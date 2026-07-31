import { describe, expect, it } from 'vitest';
import { getSubscriptionRenewalStatus } from './subscription-status.js';

const today = new Date('2026-08-01T12:00:00.000Z');

describe('getSubscriptionRenewalStatus', () => {
  it('is lapsed when nextRenewalDate is before today', () => {
    expect(getSubscriptionRenewalStatus('2026-07-31T00:00:00.000Z', 14, today)).toBe('lapsed');
  });

  it('is due-soon when nextRenewalDate is today', () => {
    expect(getSubscriptionRenewalStatus('2026-08-01T00:00:00.000Z', 14, today)).toBe('due-soon');
  });

  it('is due-soon when nextRenewalDate is within the reminder window', () => {
    expect(getSubscriptionRenewalStatus('2026-08-10T00:00:00.000Z', 14, today)).toBe('due-soon');
  });

  it('is due-soon at the exact edge of the reminder window', () => {
    expect(getSubscriptionRenewalStatus('2026-08-15T00:00:00.000Z', 14, today)).toBe('due-soon');
  });

  it('is normal just past the reminder window', () => {
    expect(getSubscriptionRenewalStatus('2026-08-16T00:00:00.000Z', 14, today)).toBe('normal');
  });

  it('is normal far in the future', () => {
    expect(getSubscriptionRenewalStatus('2027-01-01T00:00:00.000Z', 14, today)).toBe('normal');
  });
});
