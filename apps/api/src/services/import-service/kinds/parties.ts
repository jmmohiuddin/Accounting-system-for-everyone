import { Prisma } from '@prisma/client';
import { generateId } from '../../../lib/id.js';
import type { ImportWriteContext } from '../../../repositories/import-unit-of-work/types.js';
import { issue, parseAmount } from '../csv.js';
import type {
  ApplyContext,
  ApplyOutcome,
  ColumnSpec,
  ImportKind,
  ImportKindHandler,
  PlannedRow,
  RowIssue,
} from '../types.js';

/**
 * Customers and vendors (FR-200's "customers, vendors").
 *
 * One handler, built twice. The two aggregates are the same shape — FR-80
 * made Vendor parity with Client deliberately, down to `paymentTermDays`
 * and `creditLimit` — so two hand-written handlers would be two places to
 * fix the same bug, and would drift on exactly the thing that matters
 * least and is noticed last: which columns each one accepts.
 *
 * ── Why a duplicate name is a WARNING and not an error ─────────────────
 *
 * §33 requires the importer to be forgiving, and a business genuinely can
 * have two customers called "Rahman Traders". Refusing the file would mean
 * a founder editing a name they have no reason to change, to satisfy a rule
 * the product does not otherwise have — nothing in this system requires a
 * party name to be unique. So the row is imported and the collision is
 * REPORTED, which is the behaviour that leaves the user in control: they
 * can see it in the dry-run and take the row out if it was a mistake.
 *
 * A blank name is a hard error, because a party with no name cannot be
 * found on any screen afterwards.
 */

export interface PartyRow {
  rowNumber: number;
  name: string;
  companyName: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  notes: string | null;
  paymentTermDays: number | null;
  creditLimit: Prisma.Decimal | null;
}

const PARTY_COLUMNS: readonly ColumnSpec[] = [
  {
    field: 'name',
    label: 'Name',
    required: true,
    aliases: [
      'customer',
      'customer name',
      'client',
      'client name',
      'vendor',
      'vendor name',
      'supplier',
      'supplier name',
      'party',
      'contact',
    ],
  },
  {
    field: 'companyName',
    label: 'Company',
    required: false,
    aliases: [
      'company',
      'company name',
      'business',
      'business name',
      'organisation',
      'organization',
    ],
  },
  {
    field: 'phone',
    label: 'Phone',
    required: false,
    aliases: ['mobile', 'telephone', 'tel', 'contact number', 'phone number'],
  },
  { field: 'email', label: 'Email', required: false, aliases: ['e mail', 'email address', 'mail'] },
  {
    field: 'address',
    label: 'Address',
    required: false,
    aliases: ['billing address', 'street', 'location'],
  },
  {
    field: 'paymentTermDays',
    label: 'Days to pay',
    required: false,
    aliases: ['payment terms', 'payment term days', 'terms', 'net days', 'credit days', 'due days'],
  },
  {
    field: 'creditLimit',
    label: 'Credit limit',
    required: false,
    aliases: ['limit', 'credit limit amount', 'max credit'],
  },
  { field: 'notes', label: 'Notes', required: false, aliases: ['note', 'comments', 'remarks'] },
];

/** Present-but-unparseable optional data is a WARNING and the value is
 * dropped, never guessed. §33's "forgiving" cashes out here: a malformed
 * phone number must not stop two hundred good rows, and a phone number the
 * importer invented would be worse than none. */
function optional(raw: string): string | null {
  return raw ? raw : null;
}

function buildHandler(config: {
  kind: ImportKind;
  noun: string;
  description: string;
  create: (
    ctx: ImportWriteContext,
    data: {
      id: string;
      name: string;
      companyName?: string | null;
      phone?: string | null;
      email?: string | null;
      address?: string | null;
      notes?: string | null;
      paymentTermDays?: number;
      creditLimit?: Prisma.Decimal | null;
    },
  ) => Promise<unknown>;
  existingNames: (ctx: ImportWriteContext) => Promise<string[]>;
}): ImportKindHandler<PartyRow> {
  return {
    kind: config.kind,
    description: config.description,
    columns: PARTY_COLUMNS,

    parseRow(raw, rowNumber) {
      const issues: RowIssue[] = [];
      const name = raw.name ?? '';
      if (!name) {
        issues.push(
          issue(
            rowNumber,
            'name',
            `Every ${config.noun} needs a name — without one this row could never be found again.`,
          ),
        );
      }

      let paymentTermDays: number | null = null;
      const termsRaw = raw.paymentTermDays ?? '';
      if (termsRaw) {
        const parsed = Number(termsRaw);
        if (!Number.isInteger(parsed) || parsed < 0 || parsed > 365) {
          issues.push(
            issue(
              rowNumber,
              'paymentTermDays',
              `"${termsRaw}" is not a number of days between 0 and 365. This row will be ` +
                'imported with the usual terms instead.',
              'WARNING',
            ),
          );
        } else {
          paymentTermDays = parsed;
        }
      }

      let creditLimit: Prisma.Decimal | null = null;
      const limitRaw = raw.creditLimit ?? '';
      if (limitRaw) {
        const parsed = parseAmount(limitRaw, rowNumber, 'creditLimit');
        if (parsed.issue) {
          issues.push({
            ...parsed.issue,
            severity: 'WARNING',
            message: `${parsed.issue.message} This row will be imported with no agreed limit.`,
          });
        } else if (parsed.amount!.isNegative()) {
          issues.push(
            issue(
              rowNumber,
              'creditLimit',
              'A credit limit cannot be negative. This row will be imported with no agreed limit.',
              'WARNING',
            ),
          );
        } else {
          creditLimit = parsed.amount!;
        }
      }

      const email = optional(raw.email ?? '');
      if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
        issues.push(
          issue(
            rowNumber,
            'email',
            `"${email}" does not look like an email address. The row will be imported without it.`,
            'WARNING',
          ),
        );
      }

      if (issues.some((item) => item.severity === 'ERROR')) return { issues };

      return {
        issues,
        row: {
          rowNumber,
          name,
          companyName: optional(raw.companyName ?? ''),
          phone: optional(raw.phone ?? ''),
          // Dropped rather than stored when it failed the check above — the
          // warning already told the user, and storing a value the importer
          // has just called malformed would make the warning a lie.
          email: email && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) ? email : null,
          address: optional(raw.address ?? ''),
          notes: optional(raw.notes ?? ''),
          paymentTermDays,
          creditLimit,
        },
      };
    },

    async validate(rows, ctx) {
      const issues: RowIssue[] = [];
      const existing = new Set(
        (await config.existingNames(ctx)).map((name) => name.trim().toLowerCase()),
      );
      const seen = new Map<string, number>();

      for (const row of rows) {
        const key = row.name.trim().toLowerCase();
        if (existing.has(key)) {
          issues.push(
            issue(
              row.rowNumber,
              'name',
              `You already have a ${config.noun} called "${row.name}". This row will be imported ` +
                'as a second one. Take it out of the file if it is the same one.',
              'WARNING',
            ),
          );
        }
        const firstSeenAt = seen.get(key);
        if (firstSeenAt !== undefined) {
          issues.push(
            issue(
              row.rowNumber,
              'name',
              `"${row.name}" also appears on row ${firstSeenAt} of this file. Both will be ` +
                'imported unless you take one out.',
              'WARNING',
            ),
          );
        } else {
          seen.set(key, row.rowNumber);
        }
      }
      return issues;
    },

    describe(row): PlannedRow {
      return {
        rowNumber: row.rowNumber,
        action: 'CREATE',
        summary: `Add ${config.noun} ${row.name}`,
        values: {
          name: row.name,
          companyName: row.companyName ?? '',
          phone: row.phone ?? '',
          email: row.email ?? '',
          address: row.address ?? '',
          paymentTermDays: row.paymentTermDays === null ? '' : String(row.paymentTermDays),
          creditLimit: row.creditLimit ? row.creditLimit.toFixed(2) : '',
          notes: row.notes ?? '',
        },
      };
    },

    async apply(rows, ctx, _context: ApplyContext): Promise<ApplyOutcome> {
      for (const row of rows) {
        await config.create(ctx, {
          id: generateId(),
          name: row.name,
          companyName: row.companyName,
          phone: row.phone,
          email: row.email,
          address: row.address,
          notes: row.notes,
          // Omitted, not nulled, when the file said nothing: the column
          // default (15 days) is the product's answer to "no terms agreed",
          // and passing an explicit value would override it with the same
          // number for a different reason.
          ...(row.paymentTermDays === null ? {} : { paymentTermDays: row.paymentTermDays }),
          // `null` here means NO LIMIT AGREED, which the repository's own
          // comment is explicit is different from a limit of zero. A blank
          // cell means the former.
          creditLimit: row.creditLimit,
        });
      }
      return { createdCount: rows.length, journalEntryIds: [] };
    },
  };
}

export const clientsHandler = buildHandler({
  kind: 'CLIENTS',
  noun: 'customer',
  description:
    'One row per customer. Only the name is required; everything else fills in the customer ' +
    'record and can be edited afterwards.',
  create: (ctx, data) => ctx.clientRepository.create(data),
  existingNames: async (ctx) =>
    (await ctx.clientRepository.findMany({ includeArchived: true })).map((client) => client.name),
});

export const vendorsHandler = buildHandler({
  kind: 'VENDORS',
  noun: 'supplier',
  description:
    'One row per supplier. Only the name is required; everything else fills in the supplier ' +
    'record and can be edited afterwards.',
  create: (ctx, data) => ctx.vendorRepository.create(data),
  existingNames: async (ctx) =>
    (await ctx.vendorRepository.findMany({ includeArchived: true })).map((vendor) => vendor.name),
});
