import { Prisma } from '@prisma/client';

/**
 * Balance computation, done TWO independent ways and cross-checked, for
 * every figure the verification framework reports. This is deliberate:
 * Architecture §1 promises "every taka has exactly one financial truth,"
 * and the only way a verification layer can back that promise is to never
 * trust a single code path's arithmetic — Prisma's aggregate API and a raw
 * SQL SUM must agree, or the check itself is the finding.
 *
 * Every function here is typed against Prisma.TransactionClient rather
 * than PrismaClient — the full client structurally satisfies that
 * (narrower) type, so production callers (the CLI reports) are unaffected,
 * but it also lets the Financial Invariant Test Suite pass a live `tx`
 * inside a not-yet-committed test transaction, which is how those tests
 * observe a deliberately-corrupted state before it gets rolled back.
 */

type QueryClient = Prisma.TransactionClient;

export interface CrossCheckedBalance {
  value: Prisma.Decimal;
  /** True only if the Prisma aggregate and the raw SQL computation agree exactly. */
  consistent: boolean;
  viaAggregate: Prisma.Decimal;
  viaRawSql: Prisma.Decimal;
}

async function sumViaAggregate(
  prisma: QueryClient,
  where: Prisma.JournalLineWhereInput,
): Promise<{ debit: Prisma.Decimal; credit: Prisma.Decimal }> {
  const result = await prisma.journalLine.aggregate({
    where,
    _sum: { debit: true, credit: true },
  });
  return {
    debit: result._sum.debit ?? new Prisma.Decimal(0),
    credit: result._sum.credit ?? new Prisma.Decimal(0),
  };
}

/**
 * Money Location balance = SUM(debit) - SUM(credit) (asset normal balance).
 * Never allowed to be negative (BR-19) — that's Trigger 3's job at write
 * time; this function only reports what the ledger currently says.
 */
export async function computeMoneyAccountBalance(
  prisma: QueryClient,
  moneyAccountId: string,
): Promise<CrossCheckedBalance> {
  const { debit, credit } = await sumViaAggregate(prisma, { moneyAccountId });
  const viaAggregate = debit.minus(credit);

  const rawResult = await prisma.$queryRaw<{ balance: Prisma.Decimal | null }[]>`
    SELECT COALESCE(SUM(debit) - SUM(credit), 0)::numeric(18,2) AS balance
    FROM journal_lines
    WHERE money_account_id = ${moneyAccountId}::uuid
  `;
  const viaRawSql = rawResult[0]?.balance ?? new Prisma.Decimal(0);

  return {
    value: viaAggregate,
    consistent: viaAggregate.equals(viaRawSql),
    viaAggregate,
    viaRawSql,
  };
}

/** ASSET and EXPENSE accounts are debit-normal; everything else (LIABILITY,
 * EQUITY, REVENUE, OTHER) is credit-normal — standard double-entry
 * convention, not an N-FOS-specific rule. */
function isDebitNormal(accountType: string): boolean {
  return accountType === 'ASSET' || accountType === 'EXPENSE';
}

/**
 * Account balance in its own normal-balance sign: debit - credit for
 * debit-normal types (ASSET, EXPENSE), credit - debit for credit-normal
 * types (LIABILITY, EQUITY, REVENUE, OTHER). Used for Capital and Profit
 * Share accounts (Architecture §6.2) as well as general Chart of Accounts
 * balances.
 */
export async function computeAccountBalance(
  prisma: QueryClient,
  accountId: string,
): Promise<CrossCheckedBalance> {
  const account = await prisma.account.findUniqueOrThrow({ where: { id: accountId } });
  const debitNormal = isDebitNormal(account.type);

  const { debit, credit } = await sumViaAggregate(prisma, { accountId });
  const viaAggregate = debitNormal ? debit.minus(credit) : credit.minus(debit);

  const rawResult = await prisma.$queryRaw<{ balance: Prisma.Decimal | null }[]>`
    SELECT COALESCE(SUM(${debitNormal ? Prisma.sql`debit - credit` : Prisma.sql`credit - debit`}), 0)::numeric(18,2) AS balance
    FROM journal_lines
    WHERE account_id = ${accountId}::uuid
  `;
  const viaRawSql = rawResult[0]?.balance ?? new Prisma.Decimal(0);

  return {
    value: viaAggregate,
    consistent: viaAggregate.equals(viaRawSql),
    viaAggregate,
    viaRawSql,
  };
}

export interface FounderEquitySnapshot {
  founderId: string;
  founderName: string;
  capital: CrossCheckedBalance;
  profitShare: CrossCheckedBalance;
  /** "What I Actually Own" (Architecture §6.2) — Capital + Profit Share.
   * No Loan Balance yet (Founder Loan is a Phase 1+ business feature, not
   * built as of Phase 1A) — this will extend once that exists. */
  totalEquity: Prisma.Decimal;
}

/**
 * Computes a founder's Capital and Profit Share balances by locating their
 * two per-founder accounts (Architecture §2.4: one CAPITAL, one
 * PROFIT_SHARE, both tagged with this founder's id) and balancing each
 * independently — never assuming the schema seeded them correctly; a
 * missing account is itself something the Ledger Verification Engine's
 * orphan/reference checks would catch.
 */
export async function computeFounderEquity(
  prisma: QueryClient,
  founderId: string,
): Promise<FounderEquitySnapshot> {
  const founder = await prisma.founder.findUniqueOrThrow({ where: { id: founderId } });

  const capitalAccount = await prisma.account.findFirst({
    where: { founderId, equitySubtype: 'CAPITAL' },
  });
  const profitShareAccount = await prisma.account.findFirst({
    where: { founderId, equitySubtype: 'PROFIT_SHARE' },
  });

  if (!capitalAccount || !profitShareAccount) {
    throw new Error(
      `Founder ${founder.name} (${founderId}) is missing a Capital or Profit Share account — ` +
        'the Chart of Accounts seed did not complete correctly for this founder.',
    );
  }

  const capital = await computeAccountBalance(prisma, capitalAccount.id);
  const profitShare = await computeAccountBalance(prisma, profitShareAccount.id);

  return {
    founderId,
    founderName: founder.name,
    capital,
    profitShare,
    totalEquity: capital.value.plus(profitShare.value),
  };
}

/** Sum of debits and credits across ALL journal lines — used for the
 * system-wide "Total Debit == Total Credit" invariant. */
export async function computeSystemWideTotals(
  prisma: QueryClient,
): Promise<{ totalDebit: Prisma.Decimal; totalCredit: Prisma.Decimal }> {
  const { debit, credit } = await sumViaAggregate(prisma, {});
  return { totalDebit: debit, totalCredit: credit };
}
