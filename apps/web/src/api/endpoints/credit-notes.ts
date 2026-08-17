import { request } from '../http.js';

/**
 * Credit notes against an invoice — FR-74 (bad debt written off) and
 * FR-77 (a return, or a discount given after the fact).
 *
 * The backend for this is complete and, until now, had no reader:
 * `POST /invoices/:id/credit-notes` (apps/api/src/routes/accrual.ts) posts
 * the entry atomically, and `client-due-service/accrual-posting.ts` routes
 * a write-off to BAD_DEBT_EXPENSE. What that endpoint does NOT have is a
 * partner that lists what has already been issued, which is why
 * `listCreditNotes` below is the API gap named in this task's report.
 *
 * ── Why the types are declared here and not imported ────────────────────
 *
 * `CreditNoteDto` lives in `apps/api/src/api-contracts/credit-note.ts`,
 * deliberately: its own docblock says it was put there rather than in
 * `@nfos/shared` because "nothing in apps/web consumes a credit note yet,
 * and adding the type there is a one-line move the moment a screen needs
 * one". A screen now needs one, so that move is the second half of the gap.
 * The shape below is copied verbatim from that file and must be deleted in
 * favour of the `@nfos/shared` import once the move happens — it is
 * duplicated on purpose and only until then, because apps/web must never
 * import out of apps/api.
 *
 * Not yet exported from `src/api/index.ts` — serialised through the team
 * lead; the line to add is in this task's report.
 */

/**
 * The three reasons an invoice is reduced without money moving, and they
 * are three different accounting facts rather than three labels:
 *
 * - `BAD_DEBT_WRITE_OFF` — they are not going to pay. The cost lands in
 *   Bad Debt Expense.
 * - `SALES_RETURN` — they sent the work back. Revenue is reversed.
 * - `SALES_DISCOUNT` — you agreed to take less. Revenue is reduced.
 */
export type CreditNoteKind = 'BAD_DEBT_WRITE_OFF' | 'SALES_RETURN' | 'SALES_DISCOUNT';

export interface CreditNoteDto {
  id: string;
  invoiceId: string;
  noteDate: string;
  amount: string;
  kind: CreditNoteKind;
  reason: string;
  journalEntryId: string;
  createdByFounderId: string;
  createdAt: string;
}

export interface RecordCreditNoteInputDto {
  amount: string;
  kind: CreditNoteKind;
  /** Mandatory, and never a dropdown label. A credit note permanently
   * reduces what a customer owes and the reason is the only record of why. */
  reason: string;
  /** YYYY-MM-DD; defaults to today server-side. */
  noteDate?: string;
}

/** Exists today. Posts its entry atomically — the note and the entry both
 * happen or neither does. */
export function recordCreditNote(
  invoiceId: string,
  input: RecordCreditNoteInputDto,
): Promise<CreditNoteDto> {
  return request<CreditNoteDto>(`/invoices/${invoiceId}/credit-notes`, {
    method: 'POST',
    body: input,
  });
}

/** **Does not exist yet.** See the module docblock. */
export function listCreditNotes(invoiceId: string): Promise<CreditNoteDto[]> {
  return request<CreditNoteDto[]>(`/invoices/${invoiceId}/credit-notes`);
}
