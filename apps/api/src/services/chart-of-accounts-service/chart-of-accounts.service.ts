import type { AccountType } from '@prisma/client';
import { NotFoundError } from '../../errors/AppError.js';
import { accountRepository } from '../../repositories/account-repository/account.repository.js';
import type { AccountRepository } from '../../repositories/account-repository/types.js';
import type { AccountSummary, ChartOfAccountsService } from './types.js';

export class ChartOfAccountsServiceImpl implements ChartOfAccountsService {
  constructor(private readonly accounts: AccountRepository = accountRepository) {}

  async list(filter?: { type?: AccountType }): Promise<AccountSummary[]> {
    return this.accounts.findMany({ type: filter?.type, includeArchived: true });
  }

  async getByCode(code: string): Promise<AccountSummary> {
    const account = await this.accounts.findByCode(code);
    if (!account) {
      throw new NotFoundError(`Account ${code} does not exist in the Chart of Accounts`);
    }
    return account;
  }

  async isPostable(code: string): Promise<boolean> {
    const account = await this.accounts.findByCode(code);
    return account !== null && account.archivedAt === null;
  }
}

export const chartOfAccountsService = new ChartOfAccountsServiceImpl();
