import { describe, it, expect } from 'vitest';
import {
  RecordExpenseSchema,
  RecordIncomeSchema,
  RecordTransferSchema,
  RecordAssetConversionSchema,
  RecordSubscriptionPaymentSchema,
  RecordVendorPaymentSchema,
  RecordClientPaymentSchema,
  InvestCapitalSchema,
  ReturnCapitalSchema,
  WithdrawProfitSchema,
} from '../../../src/services/transaction-engine/schemas.js';

const VALID_UUID = '018f4d3a-1234-7abc-8def-0123456789ab';
const VALID_UUID_2 = '018f4d3a-5678-7abc-8def-0123456789cd';

describe('RecordExpenseSchema', () => {
  it('accepts a well-formed expense', () => {
    const result = RecordExpenseSchema.safeParse({
      categoryAccountCode: '6200',
      amount: '3500.00',
      moneyAccountId: VALID_UUID,
      createdByFounderId: VALID_UUID,
    });
    expect(result.success).toBe(true);
  });

  it('rejects a zero or negative amount', () => {
    expect(
      RecordExpenseSchema.safeParse({
        categoryAccountCode: '6200',
        amount: '0.00',
        moneyAccountId: VALID_UUID,
        createdByFounderId: VALID_UUID,
      }).success,
    ).toBe(false);
    expect(
      RecordExpenseSchema.safeParse({
        categoryAccountCode: '6200',
        amount: '-5.00',
        moneyAccountId: VALID_UUID,
        createdByFounderId: VALID_UUID,
      }).success,
    ).toBe(false);
  });

  it('rejects more than 2 decimal places', () => {
    expect(
      RecordExpenseSchema.safeParse({
        categoryAccountCode: '6200',
        amount: '10.999',
        moneyAccountId: VALID_UUID,
        createdByFounderId: VALID_UUID,
      }).success,
    ).toBe(false);
  });

  it('rejects a malformed moneyAccountId', () => {
    expect(
      RecordExpenseSchema.safeParse({
        categoryAccountCode: '6200',
        amount: '10.00',
        moneyAccountId: 'not-a-uuid',
        createdByFounderId: VALID_UUID,
      }).success,
    ).toBe(false);
  });
});

describe('RecordIncomeSchema', () => {
  it('accepts a well-formed income record', () => {
    const result = RecordIncomeSchema.safeParse({
      revenueAccountCode: '4100',
      amount: '80000.00',
      moneyAccountId: VALID_UUID,
      createdByFounderId: VALID_UUID,
    });
    expect(result.success).toBe(true);
  });
});

describe('RecordTransferSchema', () => {
  it('accepts a transfer between two different money locations', () => {
    const result = RecordTransferSchema.safeParse({
      fromMoneyAccountId: VALID_UUID,
      toMoneyAccountId: VALID_UUID_2,
      amount: '20000.00',
      createdByFounderId: VALID_UUID,
    });
    expect(result.success).toBe(true);
  });

  it('rejects transferring a money location to itself', () => {
    const result = RecordTransferSchema.safeParse({
      fromMoneyAccountId: VALID_UUID,
      toMoneyAccountId: VALID_UUID,
      amount: '20000.00',
      createdByFounderId: VALID_UUID,
    });
    expect(result.success).toBe(false);
  });
});

describe('RecordAssetConversionSchema', () => {
  it('requires a non-empty description', () => {
    expect(
      RecordAssetConversionSchema.safeParse({
        amount: '90000.00',
        moneyAccountId: VALID_UUID,
        createdByFounderId: VALID_UUID,
        description: '',
      }).success,
    ).toBe(false);
  });

  it('accepts a well-formed asset conversion', () => {
    const result = RecordAssetConversionSchema.safeParse({
      amount: '90000.00',
      moneyAccountId: VALID_UUID,
      createdByFounderId: VALID_UUID,
      description: 'Laptop',
    });
    expect(result.success).toBe(true);
  });
});

describe('founder equity action schemas (Invest/Return/Withdraw)', () => {
  const validInput = {
    founderId: VALID_UUID,
    amount: '100000.00',
    moneyAccountId: VALID_UUID_2,
    createdByFounderId: VALID_UUID,
  };

  it('InvestCapitalSchema accepts a well-formed contribution', () => {
    expect(InvestCapitalSchema.safeParse(validInput).success).toBe(true);
  });

  it('ReturnCapitalSchema accepts the same shape', () => {
    expect(ReturnCapitalSchema.safeParse(validInput).success).toBe(true);
  });

  it('WithdrawProfitSchema accepts the same shape', () => {
    expect(WithdrawProfitSchema.safeParse(validInput).success).toBe(true);
  });

  it('rejects a missing founderId', () => {
    const withoutFounder: Record<string, unknown> = { ...validInput };
    delete withoutFounder.founderId;
    expect(InvestCapitalSchema.safeParse(withoutFounder).success).toBe(false);
  });
});

describe('RecordSubscriptionPaymentSchema (Business Layer wrapper)', () => {
  it('accepts a well-formed subscription payment and defaults categoryAccountCode to 6200', () => {
    const result = RecordSubscriptionPaymentSchema.safeParse({
      subscriptionName: 'GitHub',
      amount: '2500.00',
      moneyAccountId: VALID_UUID,
      createdByFounderId: VALID_UUID,
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.categoryAccountCode).toBe('6200');
    }
  });

  it('allows overriding the default category code', () => {
    const result = RecordSubscriptionPaymentSchema.safeParse({
      subscriptionName: 'Custom Tool',
      categoryAccountCode: '6400',
      amount: '1000.00',
      moneyAccountId: VALID_UUID,
      createdByFounderId: VALID_UUID,
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.categoryAccountCode).toBe('6400');
    }
  });

  it('rejects a missing subscriptionName', () => {
    const result = RecordSubscriptionPaymentSchema.safeParse({
      amount: '2500.00',
      moneyAccountId: VALID_UUID,
      createdByFounderId: VALID_UUID,
    });
    expect(result.success).toBe(false);
  });
});

describe('RecordVendorPaymentSchema (Business Layer wrapper)', () => {
  it('accepts a well-formed vendor payment', () => {
    const result = RecordVendorPaymentSchema.safeParse({
      vendorName: 'ABC Hosting',
      categoryAccountCode: '6100',
      amount: '15000.00',
      moneyAccountId: VALID_UUID,
      createdByFounderId: VALID_UUID,
    });
    expect(result.success).toBe(true);
  });

  it('rejects a missing vendorName', () => {
    const result = RecordVendorPaymentSchema.safeParse({
      categoryAccountCode: '6100',
      amount: '15000.00',
      moneyAccountId: VALID_UUID,
      createdByFounderId: VALID_UUID,
    });
    expect(result.success).toBe(false);
  });
});

describe('RecordClientPaymentSchema (Business Layer wrapper)', () => {
  it('accepts a well-formed client payment', () => {
    const result = RecordClientPaymentSchema.safeParse({
      clientName: 'Acme Corp',
      revenueAccountCode: '4100',
      amount: '80000.00',
      moneyAccountId: VALID_UUID,
      createdByFounderId: VALID_UUID,
    });
    expect(result.success).toBe(true);
  });

  it('rejects a missing clientName', () => {
    const result = RecordClientPaymentSchema.safeParse({
      revenueAccountCode: '4100',
      amount: '80000.00',
      moneyAccountId: VALID_UUID,
      createdByFounderId: VALID_UUID,
    });
    expect(result.success).toBe(false);
  });
});
