import type { CreditNote, CreditNoteKind } from '@prisma/client';
import { toIsoString, toMoneyString } from './common.js';

/**
 * Wire shape for a CreditNote (FR-74, FR-77, AC-105a, AC-109).
 *
 * Defined HERE rather than in `@nfos/shared` alongside the other DTO
 * interfaces, deliberately: nothing in apps/web consumes a credit note yet,
 * and `@nfos/shared` is the contract the web SDK imports directly. Adding
 * the type there is a one-line move the moment a screen needs it; putting
 * it there first would publish an interface with no reader.
 *
 * `amount` is a fixed 2dp STRING like every other money field crossing this
 * boundary (Architecture §31) — never a JSON number.
 */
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

export function toCreditNoteDto(creditNote: CreditNote): CreditNoteDto {
  return {
    id: creditNote.id,
    invoiceId: creditNote.invoiceId,
    noteDate: toIsoString(creditNote.noteDate),
    amount: toMoneyString(creditNote.amount),
    kind: creditNote.kind,
    reason: creditNote.reason,
    journalEntryId: creditNote.journalEntryId,
    createdByFounderId: creditNote.createdByFounderId,
    createdAt: toIsoString(creditNote.createdAt),
  };
}
