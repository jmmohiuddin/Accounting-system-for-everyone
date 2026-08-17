import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Archive, Minus, Plus, Printer, Receipt as ReceiptIcon } from 'lucide-react';
import { useArchiveInvoice, useClient, useDeal, useInvoice } from '@/query';
import { QueryBoundary } from '@/components/query-boundary.js';
import { Skeleton } from '@/components/ui/skeleton.js';
import { Button } from '@/components/ui/button.js';
import { ConfirmDialog } from '@/components/ui/confirm-dialog.js';
import { BrandLogo } from '@/components/brand/brand-logo.js';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table.js';
import { formatMoney, formatMoneyPlain, formatPercent } from '@/lib/format-money.js';
import { formatStatementDate } from '@/components/statements/statement-format.js';
import { DueStatusBadge } from '@/components/due-tracking/due-status-badge.js';
import { RecordReceiptDialog } from '@/components/clients/record-receipt-dialog.js';
import { IssueCreditNoteDialog } from '@/components/clients/issue-credit-note-dialog.js';
import { CreditNoteList } from '@/components/clients/credit-note-list.js';
import { EntryConfirmationDialog } from '@/components/journal/entry-confirmation-dialog.js';
import { DocumentList } from '@/components/documents/document-list.js';
import { useNotify } from '@/providers';

/**
 * One invoice — on screen and on paper, from one template.
 *
 * ── P-01, and what this page used to do instead ─────────────────────────
 *
 * "Every report prints from the same template it renders from — print is a
 * media query, not a second design."
 *
 * This page used to break that by construction: the interactive view went
 * `print:hidden` and a separate `<InvoicePrintView>` rendered the same
 * invoice a second time behind `hidden print:block`. Two components, two
 * sets of figures, two chances to typeset money differently — and they
 * already had, because the print copy carried no `tabular-nums` anywhere
 * including on the Total, and printed its dates as `9/17/2026`.
 *
 * There is now one tree. The parts that only make sense on a screen (the
 * back link, the action buttons, the attachments) carry `print:hidden`; the
 * parts that only make sense on paper (the masthead, the signature blocks)
 * carry `hidden print:block`. The invoice itself — the lines, the totals,
 * the receipts — is written once and read by both. A figure cannot differ
 * between screen and paper because there is only one of it.
 *
 * ── Numbers ────────────────────────────────────────────────────────────
 *
 * Every figure here is the API's, rendered through `format-money`: nothing
 * on this page adds a line to a line or a receipt to a receipt (A6).
 * `paymentPercentage` goes through `formatPercent`, so it reads `50.0%` and
 * not `50%` — N-06 is not pedantry, it is what keeps a column of
 * percentages aligned when one of them has a decimal and the rest do not.
 */
function DetailSkeleton() {
  return (
    <div className="space-y-2" role="status" aria-label="Loading Invoice">
      <Skeleton className="h-6 w-48" />
      <Skeleton className="h-24 w-full" />
    </div>
  );
}

/** One line of the totals panel. Right-aligned tabular figures on both
 * media (N-01/N-02/P-04); emphasis by weight and rule, never by colour. */
function TotalsRow({
  label,
  value,
  emphasis = false,
}: {
  label: string;
  value: string;
  emphasis?: boolean;
}) {
  return (
    <div
      className={
        emphasis
          ? 'flex justify-between border-t border-foreground pt-1 font-semibold'
          : 'flex justify-between'
      }
    >
      <dt>{label}</dt>
      <dd className="tabular-nums">{value}</dd>
    </div>
  );
}

export function InvoiceDetailPage() {
  const { id } = useParams<{ id: string }>();
  const notify = useNotify();
  const { data: invoice, isLoading, isError, error } = useInvoice(id);
  const client = useClient(invoice?.clientId);
  const deal = useDeal(invoice?.dealId ?? undefined);
  const archiveMutation = useArchiveInvoice();

  const [recordReceiptOpen, setRecordReceiptOpen] = useState(false);
  const [creditNoteOpen, setCreditNoteOpen] = useState(false);
  /** The entry a just-completed action posted, while its plain-language
   * confirmation is on screen. Null means nothing to confirm. */
  const [confirmingEntryId, setConfirmingEntryId] = useState<string | null>(null);
  const [archiveConfirmOpen, setArchiveConfirmOpen] = useState(false);

  function handleArchive() {
    if (!invoice) return;
    archiveMutation.mutate(invoice.id, {
      onSuccess: () => {
        setArchiveConfirmOpen(false);
        notify.notifySuccess('Archived', `${invoice.invoiceNumber} is now archived.`);
      },
    });
  }

  return (
    <div className="space-y-6 p-6 print:p-0">
      <Button asChild variant="ghost" size="sm" className="-ml-2 print:hidden">
        <Link
          to={
            invoice?.dealId
              ? `/deals/${invoice.dealId}`
              : invoice
                ? `/clients/${invoice.clientId}`
                : '/clients'
          }
        >
          <ArrowLeft className="mr-1.5 h-4 w-4" aria-hidden="true" />
          Back
        </Link>
      </Button>

      <QueryBoundary
        isLoading={isLoading}
        isError={isError}
        error={error}
        loadingFallback={<DetailSkeleton />}
      >
        {invoice && (
          <div className="space-y-6" data-testid="invoice-interactive-view">
            {/* P-02: the light mark and the document's name, on paper only.
                On screen the App Shell already carries the mark and §3.2
                allows exactly one loud element per page. */}
            <div className="hidden items-start justify-between border-b border-black pb-4 print:flex">
              <BrandLogo variant="full" className="h-10 w-auto" />
              <div className="text-right">
                <p className="text-2xl font-semibold">Invoice</p>
                <p className="text-sm">{invoice.invoiceNumber}</p>
              </div>
            </div>

            <div className="flex flex-wrap items-start justify-between gap-4 print:hidden">
              <div className="flex items-center gap-2">
                <h1 className="text-xl font-semibold text-foreground">{invoice.invoiceNumber}</h1>
                <DueStatusBadge status={invoice.status} overdue={invoice.overdue} />
              </div>
              <div className="flex items-center gap-2">
                <Button variant="outline" size="sm" onClick={() => window.print()}>
                  <Printer className="mr-1.5 h-4 w-4" aria-hidden="true" />
                  Print
                </Button>
                {invoice.status !== 'PAID' && !invoice.archivedAt && (
                  <>
                    <Button size="sm" onClick={() => setRecordReceiptOpen(true)}>
                      <Plus className="mr-1.5 h-4 w-4" aria-hidden="true" />
                      Record Receipt
                    </Button>
                    {/* FR-74/FR-77. Offered beside Record Receipt because
                        they are the two ways an outstanding amount goes
                        down, and only one of them involves money. */}
                    <Button variant="outline" size="sm" onClick={() => setCreditNoteOpen(true)}>
                      <Minus className="mr-1.5 h-4 w-4" aria-hidden="true" />
                      Take an amount off
                    </Button>
                  </>
                )}
                {!invoice.archivedAt && (
                  <Button
                    variant="destructive"
                    size="sm"
                    onClick={() => setArchiveConfirmOpen(true)}
                  >
                    <Archive className="mr-1.5 h-4 w-4" aria-hidden="true" />
                    Archive
                  </Button>
                )}
              </div>
            </div>

            {/* Who it is for and when it is due — read by both media.
                §7.3: `17 Sep 2026`, never `9/17/2026`, which is ambiguous
                to most of the world and was what the print copy shipped. */}
            <div className="grid grid-cols-1 gap-6 text-sm sm:grid-cols-2">
              <div>
                <p className="font-semibold text-foreground">Bill to</p>
                <p className="text-muted-foreground">{client.data?.name}</p>
                {client.data?.companyName && (
                  <p className="text-muted-foreground">{client.data.companyName}</p>
                )}
                {client.data?.address && (
                  <p className="text-muted-foreground">{client.data.address}</p>
                )}
                {client.data?.phone && <p className="text-muted-foreground">{client.data.phone}</p>}
                {client.data?.email && <p className="text-muted-foreground">{client.data.email}</p>}
              </div>
              <div className="sm:text-right">
                <p className="text-muted-foreground">
                  <span className="font-semibold text-foreground">Issue date:</span>{' '}
                  <span>{formatStatementDate(invoice.issueDate)}</span>
                </p>
                <p className="text-muted-foreground">
                  <span className="font-semibold text-foreground">Due date:</span>{' '}
                  <span>{formatStatementDate(invoice.dueDate)}</span>
                </p>
                {deal.data && (
                  <p className="text-muted-foreground">
                    <span className="font-semibold text-foreground">Deal:</span>{' '}
                    <Link
                      to={`/deals/${deal.data.id}`}
                      className="hover:underline print:no-underline"
                    >
                      {deal.data.title}
                    </Link>
                  </p>
                )}
              </div>
            </div>

            <div className="space-y-2">
              <h2 className="text-lg font-semibold text-foreground print:hidden">Lines</h2>
              <Table caption={`What ${invoice.invoiceNumber} is for.`}>
                <TableHeader>
                  <TableRow>
                    <TableHead>Description</TableHead>
                    {/* T-01: quantities right, money right. */}
                    <TableHead numeric>Qty</TableHead>
                    <TableHead numeric>Unit Price (৳)</TableHead>
                    <TableHead numeric>Amount (৳)</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {invoice.lines.map((line) => (
                    <TableRow key={line.id}>
                      <TableCell>{line.description}</TableCell>
                      <TableCell numeric className="text-muted-foreground">
                        {line.quantity ?? '—'}
                      </TableCell>
                      <TableCell numeric className="text-muted-foreground">
                        {line.unitPrice ? formatMoneyPlain(line.unitPrice) : '—'}
                      </TableCell>
                      <TableCell numeric>{formatMoneyPlain(line.amount)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>

            <div className="flex justify-end">
              <dl className="w-72 space-y-1 text-sm">
                <TotalsRow label="Subtotal" value={formatMoney(invoice.subtotal)} />
                <TotalsRow
                  label={invoice.vatExempt ? 'VAT (exempt)' : 'VAT (5%)'}
                  value={formatMoney(invoice.vatAmount)}
                />
                <TotalsRow label="Total" value={formatMoney(invoice.totalAmount)} emphasis />
                {/* "Received", not "Paid": the badge above already uses
                    "Paid" for the invoice's status, and one word meaning
                    both "this invoice is settled" and "this much has come
                    in" on the same screen is one word too few. */}
                <TotalsRow label="Received" value={formatMoney(invoice.totalReceived)} />
                <TotalsRow
                  label="Still owed"
                  value={formatMoney(invoice.outstandingAmount)}
                  emphasis
                />
              </dl>
            </div>

            <p className="text-sm text-muted-foreground print:hidden">
              {formatPercent(invoice.paymentPercentage)} paid
            </p>
            {invoice.vatExempt && invoice.vatExemptReason && (
              <p className="text-sm text-muted-foreground">
                VAT exemption reason: {invoice.vatExemptReason}
              </p>
            )}

            <div className="space-y-2">
              <h2 className="text-lg font-semibold text-foreground">Receipts</h2>
              {invoice.receipts.length === 0 ? (
                <p className="flex items-center gap-2 text-sm text-muted-foreground">
                  <ReceiptIcon className="h-4 w-4" aria-hidden="true" />
                  No receipts recorded yet.
                </p>
              ) : (
                <Table caption={`Every payment received against ${invoice.invoiceNumber}.`}>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Date</TableHead>
                      <TableHead numeric>Amount (৳)</TableHead>
                      <TableHead>Method</TableHead>
                      <TableHead>Note</TableHead>
                      <TableHead className="print:hidden">Details</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {invoice.receipts.map((receipt) => (
                      <TableRow key={receipt.id}>
                        <TableCell>{formatStatementDate(receipt.receivedDate)}</TableCell>
                        <TableCell numeric>{formatMoneyPlain(receipt.amount)}</TableCell>
                        <TableCell className="text-muted-foreground">
                          {receipt.method ?? '—'}
                        </TableCell>
                        <TableCell className="text-muted-foreground">
                          {receipt.note ?? '—'}
                        </TableCell>
                        <TableCell className="print:hidden">
                          <Link
                            to={`/journal/${receipt.journalEntryId}`}
                            className="text-sm text-muted-foreground hover:underline"
                          >
                            View entry
                          </Link>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </div>

            <div className="print:hidden">
              <CreditNoteList invoiceId={invoice.id} />
            </div>

            {/* Paper only: nobody signs a screen. */}
            <div className="mt-16 hidden grid-cols-2 gap-12 text-sm print:grid">
              <div className="border-t border-black pt-2">Nimikh (Company representative)</div>
              <div className="border-t border-black pt-2">
                {client.data?.name ?? 'Client'} (Signature)
              </div>
            </div>

            <div className="print:hidden">
              <DocumentList entityType="invoice" entityId={invoice.id} />
            </div>
          </div>
        )}
      </QueryBoundary>

      {invoice && (
        <>
          <RecordReceiptDialog
            invoiceId={invoice.id}
            outstandingAmount={formatMoney(invoice.outstandingAmount)}
            open={recordReceiptOpen}
            onOpenChange={setRecordReceiptOpen}
            onPosted={setConfirmingEntryId}
          />
          <IssueCreditNoteDialog
            invoiceId={invoice.id}
            invoiceNumber={invoice.invoiceNumber}
            outstandingAmount={formatMoney(invoice.outstandingAmount)}
            open={creditNoteOpen}
            onOpenChange={setCreditNoteOpen}
            onPosted={setConfirmingEntryId}
          />
          {/* The one confirmation FR-73 names by name: a receipt is the
              money arriving, not a second sale. A credit note lands here
              too, and for the same reason — what the engine did is the
              thing worth confirming, not what the form asked for. */}
          <EntryConfirmationDialog
            entryId={confirmingEntryId}
            onClose={() => setConfirmingEntryId(null)}
          />
          <ConfirmDialog
            open={archiveConfirmOpen}
            onOpenChange={(open) => {
              setArchiveConfirmOpen(open);
              if (!open) archiveMutation.reset();
            }}
            title="Archive this invoice?"
            description={
              `${invoice.invoiceNumber} will no longer appear as active Client Due, but every ` +
              'past line and receipt stays exactly as it is, permanently.' +
              (archiveMutation.isError
                ? ` ${
                    archiveMutation.error instanceof Error
                      ? archiveMutation.error.message
                      : 'Could not archive this invoice.'
                  }`
                : '')
            }
            confirmLabel="Archive invoice"
            destructive
            loading={archiveMutation.isPending}
            onConfirm={handleArchive}
          />
        </>
      )}
    </div>
  );
}
