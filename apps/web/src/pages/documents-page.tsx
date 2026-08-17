import { useState } from 'react';
import { FileText, Info } from 'lucide-react';
import { Label } from '@/components/ui/label.js';
import { Select } from '@/components/ui/select.js';
import { EmptyState } from '@/components/empty-state.js';
import { DocumentList } from '@/components/documents/document-list.js';
import { DOCUMENT_SOURCES, sourceFor } from '@/components/documents/document-sources.js';
import { useMode } from '@/mode';

/**
 * The Documents Vault (PRD 71) — one place to reach the files attached to
 * any record, instead of eight detail pages you have to remember the way
 * to.
 *
 * ── What this page is NOT, and why ─────────────────────────────────────
 *
 * It is not a single list of every document in the business, because the
 * API cannot answer that question. `GET /documents` requires
 * `linkedEntityType` AND a `linkedEntityId` that parses as a UUID
 * (`apps/api/src/routes/documents.ts`), and `DocumentService.listDocuments`
 * takes the same pair — there is no unfiltered read, no pagination, no
 * search, and no filter by kind or date.
 *
 * The tempting workaround is to load all eight registers, fan out one
 * documents request per record, and merge the results here. That is
 * exactly the thing not to build. It would be a second, client-side
 * implementation of a list the server should own; it would issue hundreds
 * of requests on a business with a few hundred records, and grow every
 * month; and it could never support the searching and sorting that make a
 * vault worth having, because those belong to whoever holds the whole set.
 * The gap is reported instead, and this page says out loud what it cannot
 * do — a reader who is looking for a file they know exists needs to be
 * told where the limit is rather than left to conclude it was lost.
 *
 * ── What it does do ────────────────────────────────────────────────────
 *
 * Every question the endpoints CAN answer: pick a kind of record, pick the
 * record, and get the same upload / download / archive section the detail
 * pages already carry, in one place. `DocumentList` is reused rather than
 * reimplemented, so a document reached from here and the same document
 * reached from its detail page cannot behave differently.
 *
 * ── Mode ───────────────────────────────────────────────────────────────
 *
 * Present in both. Nothing here is bookkeeping vocabulary — a file
 * attached to an invoice is a file attached to an invoice in either mode —
 * and the two register names that differ (Equipment / Assets) take the
 * wording `mode/navigation.ts` has already chosen.
 */
export function DocumentsPage() {
  const { mode } = useMode();
  const [entityType, setEntityType] = useState('');
  const [entityId, setEntityId] = useState('');

  const source = sourceFor(entityType);

  function handleTypeChange(value: string) {
    setEntityType(value);
    // The old id belongs to a record of the OLD type. Carrying it over
    // would ask the API for the documents of an invoice under the id of a
    // client, and get a confident empty list back.
    setEntityId('');
  }

  return (
    <div className="space-y-6 p-6">
      <div>
        <h1 className="text-2xl font-semibold text-foreground">Documents</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Every file you have attached to a record, reachable from one place. Nothing is ever
          deleted — archiving only takes a file out of the list.
        </p>
      </div>

      {/* Said before the reader searches and fails, not after. Someone
          looking for a file they know they uploaded needs to be told where
          the limit is, or they will conclude it was lost. */}
      <div className="flex gap-3 rounded-lg border border-border bg-card p-4 text-sm text-muted-foreground">
        <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        <div className="space-y-1">
          <p className="font-medium text-foreground">
            Files are listed one record at a time, for now
          </p>
          <p>
            There is no way yet to see every file at once, or to search across them — that needs
            something this version cannot ask for. Choose the record below and you will see
            everything attached to it.
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="document-record-type">Kind of record</Label>
          <Select
            id="document-record-type"
            value={entityType}
            onChange={(event) => handleTypeChange(event.target.value)}
          >
            <option value="">Choose a kind…</option>
            {DOCUMENT_SOURCES.map((option) => (
              <option key={option.entityType} value={option.entityType}>
                {option.label[mode]}
              </option>
            ))}
          </Select>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="document-record">Record</Label>
          {source ? (
            // Keyed on the type so switching kinds mounts a fresh picker
            // rather than reusing the previous one's state.
            <source.Picker
              key={source.entityType}
              id="document-record"
              value={entityId}
              onChange={setEntityId}
              placeholder={`Choose from ${source.label[mode]}…`}
            />
          ) : (
            <Select id="document-record" value="" disabled onChange={() => undefined}>
              <option value="">Choose a kind of record first</option>
            </Select>
          )}
        </div>
      </div>

      {source && entityId ? (
        <div className="rounded-lg border border-border p-4">
          <DocumentList entityType={source.entityType} entityId={entityId} />
        </div>
      ) : (
        <EmptyState
          icon={FileText}
          title="No record chosen yet"
          description="Pick a kind of record and then the record itself, and its files will appear here."
        />
      )}
    </div>
  );
}
