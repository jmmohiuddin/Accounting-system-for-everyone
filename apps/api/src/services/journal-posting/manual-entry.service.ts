import type { Account, AccountRole } from '@prisma/client';
import { ValidationError } from '../../errors/AppError.js';
import { accountRepository } from '../../repositories/account-repository/account.repository.js';
import { moneyAccountRepository } from '../../repositories/money-account-repository/money-account.repository.js';
import type { AccountRepository } from '../../repositories/account-repository/types.js';
import type { MoneyAccountRepository } from '../../repositories/money-account-repository/types.js';
import { journalPostingService } from './journal-posting.service.js';
import type { JournalEntryWithLines, JournalLineInput, JournalPostingService } from './types.js';

/**
 * FR-40 — the manual, multi-line journal entry.
 *
 * Every other posting path in this system is a FIXED SHAPE: an expense is
 * always "debit a category, credit a Money Location", an invoice is always
 * "debit Accounts Receivable, credit revenue". Eight such actions exist and
 * between them they anticipate eight things. An accountant closing a set of
 * books has to be able to record the ninth — a compound entry, a
 * reclassification, a correction the fixed actions cannot express — or the
 * product is not a general ledger.
 *
 * This service is that ninth path, and it is the ONLY place in the codebase
 * where the caller decides what the lines are. That makes it the one route
 * whose validation has to be spelled out rather than implied by its shape,
 * because nothing about the input constrains it.
 *
 * ── A1: it is not a second gateway ──────────────────────────────────────
 *
 * Everything below is input validation. The write itself is
 * `JournalPostingService.post()`, exactly as it is for the Transaction
 * Engine, the Close Engine and every register — this class holds no Prisma
 * client, opens no transaction and knows nothing about journal_lines. The
 * database triggers remain the authority for every rule they cover; the
 * checks here exist to reject a bad entry with a sentence a person can act
 * on, one layer before Postgres rejects it with a trigger message.
 *
 * ── Why the entry type is MANUAL_JOURNAL ───────────────────────────────
 *
 * Because a hand-written entry is its own kind of thing, and until
 * 20260817150000 the ledger had no way to say so.
 *
 * This posted as FORMAL_EQUITY_ADJUSTMENT before that migration, for a
 * reason that was real: a manual entry may touch ANY account, including an
 * EQUITY one, and Trigger 2 (BR-24, the Equity Change Rule) refuses a line
 * on an EQUITY account unless its parent entry is on a fixed allow-list.
 * Of the six members that list then had, five name a specific mechanism
 * this product already has its own action for, so posting under one of them
 * would make the journal claim a capital contribution happened when it did
 * not. FORMAL_EQUITY_ADJUSTMENT was the only one left.
 *
 * The cost was a permanent mislabel. An entry debiting Prepayments and
 * crediting Bank touches no equity at all, and the journal called it a
 * Formal Equity Adjustment — in a record that is IMMUTABLE (Trigger 5), so
 * it could never be corrected afterwards. MANUAL_JOURNAL is now the
 * seventh member of that allow-list and this posts under it.
 *
 * The type is uniform rather than conditional on whether a line happens to
 * touch equity — a conditional type would mean adding one equity line to an
 * otherwise ordinary entry silently changes what the journal says the entry
 * WAS, which is a surprise nobody could predict from the screen.
 *
 * ── One thing MANUAL_JOURNAL deliberately does NOT do ──────────────────
 *
 * Trigger 3's two EQUITY floors — WD-02's Profit Share floor and BR-25's
 * Capital Return cap — are scoped to PROFIT_WITHDRAWAL and CAPITAL_RETURN
 * and do NOT bind this type. That is a recorded product decision, not an
 * oversight: see `20260817150000_manual_journal_entry_type/migration.sql`
 * step 3, which states the reasoning, the alternative reading, and exactly
 * what to change if the alternative is preferred.
 *
 * Trigger 3's MONEY floor (BR-19) is a different rule and DOES bind this
 * type, like every other. A manual entry cannot spend money that is not
 * there.
 */

/** The three Money Location roles. A line on one of these accounts IS
 * cash moving, and INV-10 (verification check
 * `cash-ties-to-money-locations`) holds only while the GL side and the
 * Money Location side name each other on every such line. */
const MONEY_LOCATION_ROLES: readonly AccountRole[] = ['CASH', 'BANK', 'MOBILE_WALLET'];

function isMoneyLocationAccount(account: Account): boolean {
  return account.systemRole !== null && MONEY_LOCATION_ROLES.includes(account.systemRole);
}

export interface ManualJournalLineInput {
  accountId: string;
  debit?: string;
  credit?: string;
  moneyAccountId?: string;
  founderId?: string;
}

export interface PostManualJournalEntryInput {
  entryDate?: Date;
  /** Required, not optional — see the entry-type note in this file's
   * header. Architecture EQ-01 makes a reason mandatory for
   * FORMAL_EQUITY_ADJUSTMENT, and this entry has no other field that says
   * what it was for. */
  reason: string;
  createdByFounderId: string;
  lines: ManualJournalLineInput[];
}

export interface ManualJournalEntryService {
  post(input: PostManualJournalEntryInput): Promise<JournalEntryWithLines>;
}

export class ManualJournalEntryServiceImpl implements ManualJournalEntryService {
  constructor(
    private readonly accounts: AccountRepository = accountRepository,
    private readonly moneyAccounts: MoneyAccountRepository = moneyAccountRepository,
    private readonly posting: JournalPostingService = journalPostingService,
  ) {}

  async post(input: PostManualJournalEntryInput): Promise<JournalEntryWithLines> {
    // V-01 (TRD §5.1): at least two lines. A record says where the money
    // came from AND where it went; one line says half of that and cannot
    // balance. `JournalPostingService.validateLines` still only rejects
    // ZERO lines (its own comment explains why it is deliberately left
    // behind a queued database-level trigger), so on this route — the one
    // route where a caller chooses the line count — the rule is enforced
    // here as well as in the request schema.
    if (input.lines.length < 2) {
      throw new ValidationError(
        `This record has ${input.lines.length === 1 ? 'only one line' : 'no lines'}. Every ` +
          'record needs at least two — one for where the money came from and one for where ' +
          'it went.',
        { rule: 'V-01' },
      );
    }

    const lines: JournalLineInput[] = [];
    for (const [index, line] of input.lines.entries()) {
      // 1-based: the user counts the rows on their screen from one, and the
      // number is only in the message so they can find the row. Same
      // convention as `validateLines`.
      const lineNumber = index + 1;
      const account = await this.accounts.findById(line.accountId);
      if (!account) {
        throw new ValidationError(
          `Line ${lineNumber}: that account does not exist (${line.accountId}). It may have ` +
            'been removed since this screen loaded. Refresh and try again.',
        );
      }
      if (account.archivedAt) {
        throw new ValidationError(
          `Line ${lineNumber}: ${account.code} ${account.name} has been retired, so nothing ` +
            'new can be recorded against it. Choose the account that replaced it.',
        );
      }

      await this.validateOwnerAttribution(lineNumber, line, account);
      await this.validateMoneyAttribution(lineNumber, line, account);

      lines.push({
        accountId: line.accountId,
        debit: line.debit,
        credit: line.credit,
        moneyAccountId: line.moneyAccountId,
        founderId: line.founderId,
      });
    }

    return this.posting.post({
      // See this file's header for why this type, and why it is uniform.
      entryType: 'MANUAL_JOURNAL',
      entryDate: input.entryDate,
      createdByFounderId: input.createdByFounderId,
      reason: input.reason,
      lines,
    });
  }

  /**
   * A line and the account it sits on must agree about whose money it is —
   * both naming the same owner, or neither naming one.
   *
   * This is the `owner-attribution-consistent` verification check (Ledger
   * Verification #6, INV-06) stated as an input rule, and it is the check
   * a general-purpose posting route is most likely to break, because the
   * eight fixed actions each set `founderId` from their own known shape and
   * a hand-written line sets whatever the caller typed.
   *
   * Both halves matter and they fail differently:
   *
   *  - An owner's account with NO owner on the line: the trial balance
   *    counts the money and every owner-scoped read omits it. The books
   *    balance and the owner's capital reads low, which is the worst class
   *    of defect this system can have — wrong, and quiet.
   *  - An owner on a line whose account belongs to someone else (or to
   *    nobody): an account-scoped read and an owner-scoped read of the same
   *    posting credit different people.
   *
   * Requiring exact equality also removes the need to check that
   * `founderId` names a real founder: the only value that can pass is the
   * account's own `founder_id`, which is already a foreign key.
   */
  private async validateOwnerAttribution(
    lineNumber: number,
    line: ManualJournalLineInput,
    account: Account,
  ): Promise<void> {
    const lineOwner = line.founderId ?? null;
    const accountOwner = account.founderId ?? null;
    if (lineOwner === accountOwner) return;

    if (accountOwner !== null && lineOwner === null) {
      throw new ValidationError(
        `Line ${lineNumber}: ${account.code} ${account.name} belongs to one specific owner, so ` +
          'this line has to say which owner it is for. Without that, the money counts in the ' +
          "business totals but disappears from that owner's own position.",
        {
          rule: 'INV-06',
          line: lineNumber,
          accountId: account.id,
          expectedFounderId: accountOwner,
        },
      );
    }
    if (accountOwner === null) {
      throw new ValidationError(
        `Line ${lineNumber}: ${account.code} ${account.name} is not any one owner's account, so ` +
          "this line must not name an owner. Naming one here would show up in that person's own " +
          'position as money the account itself says belongs to the business.',
        { rule: 'INV-06', line: lineNumber, accountId: account.id, expectedFounderId: null },
      );
    }
    throw new ValidationError(
      `Line ${lineNumber}: ${account.code} ${account.name} belongs to a different owner than ` +
        'the one named on this line. Pick that owner, or pick the account that belongs to the ' +
        'owner you meant.',
      { rule: 'INV-06', line: lineNumber, accountId: account.id, expectedFounderId: accountOwner },
    );
  }

  /**
   * The same shape of rule for cash: a line on a Cash/Bank/Wallet GL
   * account must say WHICH Money Location, and a line naming a Money
   * Location must sit on one of those accounts.
   *
   * This is verification check #5, `cash-ties-to-money-locations` (INV-10),
   * stated as an input rule, and both halves are reachable from here for
   * exactly the reason the owner rule is: the fixed actions set
   * `moneyAccountId` themselves, a hand-written line does not. A cash line
   * with no location is money the Balance Sheet counts and no Money
   * Location holds; a location on a non-cash line is money a Money Location
   * holds and no Balance Sheet cash line reports.
   *
   * Note the Money Location itself is checked to exist here rather than
   * left to the foreign key: an unknown id would otherwise surface as an
   * unrecognised database error with a 500, which is the wrong answer to a
   * mistyped request.
   */
  private async validateMoneyAttribution(
    lineNumber: number,
    line: ManualJournalLineInput,
    account: Account,
  ): Promise<void> {
    const isCashAccount = isMoneyLocationAccount(account);

    if (isCashAccount && !line.moneyAccountId) {
      throw new ValidationError(
        `Line ${lineNumber}: ${account.code} ${account.name} is a money location account, so ` +
          'this line has to say which money location the money moved through.',
        { rule: 'INV-10', line: lineNumber, accountId: account.id },
      );
    }
    if (!isCashAccount && line.moneyAccountId) {
      throw new ValidationError(
        `Line ${lineNumber}: ${account.code} ${account.name} does not hold money, so this line ` +
          'must not name a money location. Use the cash, bank or wallet account for the side ' +
          'of this record where the money actually moved.',
        { rule: 'INV-10', line: lineNumber, accountId: account.id },
      );
    }

    if (!line.moneyAccountId) return;

    const moneyAccount = await this.moneyAccounts.findById(line.moneyAccountId);
    if (!moneyAccount) {
      throw new ValidationError(
        `Line ${lineNumber}: that money location does not exist (${line.moneyAccountId}). It ` +
          'may have been removed since this screen loaded. Refresh and try again.',
      );
    }
    if (moneyAccount.archivedAt) {
      throw new ValidationError(
        `Line ${lineNumber}: ${moneyAccount.name} has been closed, so nothing new can move ` +
          'through it.',
      );
    }
  }
}

export const manualJournalEntryService = new ManualJournalEntryServiceImpl();
