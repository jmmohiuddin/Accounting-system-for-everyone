import { Prisma } from '@prisma/client';
import { ValidationError } from '../../errors/AppError.js';
import { journalPostingService } from '../journal-posting/journal-posting.service.js';
import type { JournalPostingService } from '../journal-posting/types.js';
import { accountResolver } from '../account-resolver/account-resolver.service.js';
import type { AccountResolver } from '../account-resolver/types.js';
import { balanceEngine } from '../balance-engine/balance-engine.service.js';
import type { BalanceEngine } from '../balance-engine/types.js';
import type {
  OpeningBalanceInput,
  OpeningBalanceLineInput,
  OpeningBalancePreview,
  OpeningBalanceResult,
  OpeningBalanceService,
} from './types.js';

export class OpeningBalanceServiceImpl implements OpeningBalanceService {
  constructor(
    private readonly posting: JournalPostingService = journalPostingService,
    private readonly resolver: AccountResolver = accountResolver,
    private readonly balances: BalanceEngine = balanceEngine,
  ) {}

  preview(lines: OpeningBalanceLineInput[]): OpeningBalancePreview {
    // Each refusal carries a `problem` discriminator on `details`, following
    // the same convention as ChartOfAccounts' `{ accountId, balance }`.
    //
    // This is the one screen where a business's entire history enters the
    // books, and these four rules are genuinely different failures with the
    // same shape. Without a discriminator the only thing telling them apart
    // is their sentence, so a test can only pin them by their copy — and one
    // generic "invalid input" throw would satisfy all four assertions at
    // once. The tag is what lets a caller, and a test, name WHICH rule
    // refused without depending on wording that is expected to change.
    if (lines.length === 0) {
      throw new ValidationError('Enter at least one opening balance before continuing.', {
        problem: 'NO_LINES',
      });
    }

    let totalDebit = new Prisma.Decimal(0);
    let totalCredit = new Prisma.Decimal(0);

    for (const [index, line] of lines.entries()) {
      const debit = new Prisma.Decimal(line.debit ?? 0);
      const credit = new Prisma.Decimal(line.credit ?? 0);
      const lineNumber = index + 1;

      if (debit.isNegative() || credit.isNegative()) {
        throw new ValidationError(
          `Line ${lineNumber}: an opening balance cannot be negative. Put the amount on the ` +
            'other side instead.',
          { problem: 'NEGATIVE_AMOUNT', line: lineNumber },
        );
      }
      if (debit.greaterThan(0) && credit.greaterThan(0)) {
        throw new ValidationError(
          `Line ${lineNumber}: give an opening balance on one side only, not on both.`,
          { problem: 'BOTH_SIDES', line: lineNumber },
        );
      }
      if (debit.isZero() && credit.isZero()) {
        throw new ValidationError(
          `Line ${lineNumber}: an opening balance of zero adds nothing — leave this one out.`,
          { problem: 'ZERO_AMOUNT', line: lineNumber },
        );
      }

      totalDebit = totalDebit.plus(debit);
      totalCredit = totalCredit.plus(credit);
    }

    const difference = totalDebit.minus(totalCredit);
    return {
      totalDebit: totalDebit.toFixed(2),
      totalCredit: totalCredit.toFixed(2),
      difference: difference.toFixed(2),
      balances: difference.isZero(),
      suspense: difference.isZero()
        ? null
        : {
            // The suspense line goes on whichever side is SHORT. Debits
            // exceeding credits means the entry needs a credit to balance.
            side: difference.greaterThan(0) ? 'CREDIT' : 'DEBIT',
            amount: difference.abs().toFixed(2),
          },
    };
  }

  async post(input: OpeningBalanceInput): Promise<OpeningBalanceResult> {
    const preview = this.preview(input.lines);

    const postedLines = input.lines.map((line) => ({
      accountId: line.accountId,
      debit: line.debit ?? '0',
      credit: line.credit ?? '0',
      ...(line.moneyAccountId ? { moneyAccountId: line.moneyAccountId } : {}),
    }));

    if (preview.suspense) {
      // FR-06 / AC-189: a business whose own prior books do not balance is
      // a real and common case, and refusing the migration outright would
      // leave the user with no way in. The difference goes to a CLEARLY
      // NAMED suspense account instead, so the books balance from day one
      // and the unexplained amount is visible, labelled, and waiting to be
      // resolved — rather than silently absorbed into equity where nobody
      // would ever find it.
      const suspense = await this.resolver.resolve('OPENING_BALANCE_SUSPENSE');
      postedLines.push({
        accountId: suspense.id,
        debit: preview.suspense.side === 'DEBIT' ? preview.suspense.amount : '0',
        credit: preview.suspense.side === 'CREDIT' ? preview.suspense.amount : '0',
      });
    }

    const entry = await this.posting.post({
      entryType: 'OPENING_BALANCE',
      entryDate: input.asOfDate,
      createdByFounderId: input.createdByFounderId,
      reason: 'Opening balances brought forward from the business’s previous records',
      sourceType: 'OPENING_BALANCE',
      lines: postedLines,
    });

    return {
      ...preview,
      journalEntryId: entry.id,
      referenceNumber: entry.referenceNumber,
      unresolvedTask: preview.suspense
        ? `Your opening balances were off by ${preview.suspense.amount}. That amount is sitting ` +
          'in Opening Balance Suspense until you find what it belongs to. Your books balance in ' +
          'the meantime, but this needs resolving before you rely on a Balance Sheet.'
        : null,
    };
  }

  async outstandingSuspense(): Promise<Prisma.Decimal> {
    const suspense = await this.resolver.resolve('OPENING_BALANCE_SUSPENSE');
    return this.balances.getAccountBalance(suspense.id);
  }
}

export const openingBalanceService = new OpeningBalanceServiceImpl();
