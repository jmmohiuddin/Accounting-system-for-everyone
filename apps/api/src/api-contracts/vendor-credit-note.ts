import type { VendorCreditNote, VendorCreditNoteKind } from '@prisma/client';
import { toIsoString, toMoneyString } from './common.js';

/**
 * Wire shape for a VendorCreditNote (FR-87) — the payables mirror of
 * `credit-note.ts`, and defined here for the same stated reason: nothing in
 * apps/web consumes one yet, and `@nfos/shared` is the contract the web SDK
 * imports directly. Publishing an interface there with no reader is what
 * this avoids; moving it is one line the moment a screen needs it.
 *
 * `amount` is a fixed 2dp STRING like every other money field crossing this
 * boundary (Architecture §31) — never a JSON number.
 */
export interface VendorCreditNoteDto {
  id: string;
  billId: string;
  noteDate: string;
  amount: string;
  kind: VendorCreditNoteKind;
  reason: string;
  journalEntryId: string;
  createdByFounderId: string;
  createdAt: string;
}

export function toVendorCreditNoteDto(note: VendorCreditNote): VendorCreditNoteDto {
  return {
    id: note.id,
    billId: note.billId,
    noteDate: toIsoString(note.noteDate),
    amount: toMoneyString(note.amount),
    kind: note.kind,
    reason: note.reason,
    journalEntryId: note.journalEntryId,
    createdByFounderId: note.createdByFounderId,
    createdAt: toIsoString(note.createdAt),
  };
}
