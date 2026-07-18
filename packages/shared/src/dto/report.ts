import type { IsoDateString, MoneyString } from '../common.js';
import type { AccountType, JournalEntryType } from '../enums.js';

export interface TrialBalanceLineDto {
  accountCode: string;
  accountName: string;
  type: AccountType;
  debitBalance: MoneyString;
  creditBalance: MoneyString;
}

export interface TrialBalanceDto {
  asOf: IsoDateString;
  lines: TrialBalanceLineDto[];
  totalDebit: MoneyString;
  totalCredit: MoneyString;
  balanced: boolean;
}

export interface FounderEquityStatementLineDto {
  date: IsoDateString;
  referenceNumber: string;
  entryType: JournalEntryType;
  amount: MoneyString;
  runningBalance: MoneyString;
}

export interface FounderEquityStatementDto {
  founderId: string;
  founderName: string;
  capitalEntries: FounderEquityStatementLineDto[];
  profitShareEntries: FounderEquityStatementLineDto[];
  closingCapital: MoneyString;
  closingProfitShare: MoneyString;
}
