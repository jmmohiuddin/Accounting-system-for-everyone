import type { ClientDto, DealDto, InvoiceWithDetailsDto } from '@nfos/shared';
import { BrandLogo } from '@/components/brand/brand-logo.js';
import { formatMoney } from '@/lib/format-money.js';

export interface InvoicePrintViewProps {
  invoice: InvoiceWithDetailsDto;
  client: ClientDto | undefined;
  deal: DealDto | undefined;
}

/**
 * The professional, print-ready invoice layout (founder decision
 * 2026-08-09) — logo, client/deal info, itemized deliverables with qty/
 * unit price/total, paid/due, two signature areas. Rendered off-screen
 * (`hidden print:block`) alongside the normal interactive invoice detail
 * view, which itself goes `print:hidden` — the browser's own print
 * infrastructure (`window.print()`) is the only mechanism used; no PDF
 * library was introduced for this (that decision belongs to the separate,
 * still-deferred Export/Accountant Pack item).
 */
export function InvoicePrintView({ invoice, client, deal }: InvoicePrintViewProps) {
  return (
    <div className="hidden print:block">
      <div className="flex items-start justify-between border-b border-black pb-4">
        <BrandLogo variant="full" className="h-10 w-auto" />
        <div className="text-right">
          <h1 className="text-2xl font-semibold">Invoice</h1>
          <p className="text-sm">{invoice.invoiceNumber}</p>
        </div>
      </div>

      <div className="mt-6 grid grid-cols-2 gap-6 text-sm">
        <div>
          <p className="font-semibold">Bill to</p>
          <p>{client?.name}</p>
          {client?.companyName && <p>{client.companyName}</p>}
          {client?.address && <p>{client.address}</p>}
          {client?.phone && <p>{client.phone}</p>}
          {client?.email && <p>{client.email}</p>}
        </div>
        <div className="text-right">
          <p>
            <span className="font-semibold">Issue date:</span>{' '}
            {new Date(invoice.issueDate).toLocaleDateString()}
          </p>
          <p>
            <span className="font-semibold">Due date:</span>{' '}
            {new Date(invoice.dueDate).toLocaleDateString()}
          </p>
          {deal && (
            <p>
              <span className="font-semibold">Deal:</span> {deal.title}
            </p>
          )}
        </div>
      </div>

      <table className="mt-6 w-full border-collapse text-sm">
        <thead>
          <tr className="border-b border-black text-left">
            <th className="py-2">Description</th>
            <th className="py-2 text-right">Qty</th>
            <th className="py-2 text-right">Unit Price</th>
            <th className="py-2 text-right">Amount</th>
          </tr>
        </thead>
        <tbody>
          {invoice.lines.map((line) => (
            <tr key={line.id} className="border-b border-black">
              <td className="py-2">{line.description}</td>
              <td className="py-2 text-right">{line.quantity ?? '—'}</td>
              <td className="py-2 text-right">
                {line.unitPrice ? formatMoney(line.unitPrice) : '—'}
              </td>
              <td className="py-2 text-right">{formatMoney(line.amount)}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <div className="mt-4 flex justify-end">
        <div className="w-64 space-y-1 text-sm">
          <div className="flex justify-between">
            <span>Subtotal</span>
            <span>{formatMoney(invoice.subtotal)}</span>
          </div>
          <div className="flex justify-between">
            <span>{invoice.vatExempt ? 'VAT (exempt)' : 'VAT (5%)'}</span>
            <span>{formatMoney(invoice.vatAmount)}</span>
          </div>
          <div className="flex justify-between border-t border-black pt-1 font-semibold">
            <span>Total</span>
            <span>{formatMoney(invoice.totalAmount)}</span>
          </div>
          <div className="flex justify-between">
            <span>Paid</span>
            <span>{formatMoney(invoice.totalReceived)}</span>
          </div>
          <div className="flex justify-between font-semibold">
            <span>Due</span>
            <span>{formatMoney(invoice.outstandingAmount)}</span>
          </div>
        </div>
      </div>

      <div className="mt-16 grid grid-cols-2 gap-12 text-sm">
        <div>
          <div className="border-t border-black pt-2">Nimikh (Company representative)</div>
        </div>
        <div>
          <div className="border-t border-black pt-2">{client?.name ?? 'Client'} (Signature)</div>
        </div>
      </div>
    </div>
  );
}
