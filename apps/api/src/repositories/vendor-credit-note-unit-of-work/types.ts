import type { JournalWriteContext } from '../journal-unit-of-work/types.js';
import type { VendorCreditNoteRepository } from '../vendor-credit-note-repository/types.js';

/** Everything recording a vendor credit note needs, all scoped to the SAME
 * open database transaction. */
export interface VendorCreditNoteWriteContext extends JournalWriteContext {
  vendorCreditNoteRepository: VendorCreditNoteRepository;
}

/**
 * Purchase returns and vendor discounts (FR-87).
 *
 * `VendorCreditNote.journalEntryId` is mandatory and unique — the note
 * ALWAYS posts (debit Accounts Payable, credit the contra-expense account),
 * so the row and its entry commit together or not at all. A note row with
 * no entry would reduce what the business believes it owes without ever
 * reducing Accounts Payable in the ledger, putting the AP subledger and the
 * ledger permanently out of step — which is the precise failure the accrual
 * conversion exists to end, arriving through a new door.
 */
export interface VendorCreditNoteUnitOfWork {
  runSerializable<T>(fn: (ctx: VendorCreditNoteWriteContext) => Promise<T>): Promise<T>;
}
