import type { Client, InvoiceLine, Receipt } from '@prisma/client';
import type {
  AgingBucketDto,
  ClientActivityItemDto,
  ClientDto,
  ClientDueDto,
  ClientDueReportDto,
  InvoiceDto,
  InvoiceLineDto,
  InvoiceWithDetailsDto,
  ReceiptDto,
} from '@nfos/shared';
import { toIsoString, toMoneyString } from './common.js';
import type { AgingBucket } from '../services/due-tracking/types.js';
import type {
  ClientActivityItem,
  ClientDue,
  ClientDueReport,
  InvoiceDue,
  InvoiceWithDue,
} from '../services/client-due-service/types.js';

export function toClientDto(client: Client): ClientDto {
  return {
    id: client.id,
    name: client.name,
    contactInfo: client.contactInfo,
    companyName: client.companyName,
    phone: client.phone,
    email: client.email,
    address: client.address,
    logoUrl: client.logoUrl,
    notes: client.notes,
    paymentTermDays: client.paymentTermDays,
    creditLimit: client.creditLimit === null ? null : toMoneyString(client.creditLimit),
    archivedAt: client.archivedAt ? toIsoString(client.archivedAt) : null,
    createdAt: toIsoString(client.createdAt),
  };
}

export function toInvoiceLineDto(line: InvoiceLine): InvoiceLineDto {
  return {
    id: line.id,
    description: line.description,
    quantity: line.quantity ? line.quantity.toFixed(2) : null,
    unitPrice: line.unitPrice ? toMoneyString(line.unitPrice) : null,
    amount: toMoneyString(line.amount),
  };
}

export function toReceiptDto(receipt: Receipt): ReceiptDto {
  return {
    id: receipt.id,
    invoiceId: receipt.invoiceId,
    amount: toMoneyString(receipt.amount),
    moneyAccountId: receipt.moneyAccountId,
    receivedDate: toIsoString(receipt.receivedDate),
    method: receipt.method,
    note: receipt.note,
    journalEntryId: receipt.journalEntryId,
    createdByFounderId: receipt.createdByFounderId,
    createdAt: toIsoString(receipt.createdAt),
  };
}

export function toInvoiceDto(due: InvoiceDue): InvoiceDto {
  const { invoice } = due;
  return {
    id: invoice.id,
    clientId: invoice.clientId,
    dealId: invoice.dealId,
    invoiceNumber: invoice.invoiceNumber,
    issueDate: toIsoString(invoice.issueDate),
    dueDate: toIsoString(invoice.dueDate),
    revenueAccountId: invoice.revenueAccountId,
    subtotal: toMoneyString(invoice.subtotal),
    vatExempt: invoice.vatExempt,
    vatExemptReason: invoice.vatExemptReason,
    vatAmount: toMoneyString(invoice.vatAmount),
    createdByFounderId: invoice.createdByFounderId,
    archivedAt: invoice.archivedAt ? toIsoString(invoice.archivedAt) : null,
    createdAt: toIsoString(invoice.createdAt),
    totalAmount: toMoneyString(due.totalAmount),
    totalReceived: toMoneyString(due.totalReceived),
    outstandingAmount: toMoneyString(due.outstandingAmount),
    status: due.status,
    overdue: due.overdue,
    paymentPercentage: due.paymentPercentage,
  };
}

export function toInvoiceWithDetailsDto(invoice: InvoiceWithDue): InvoiceWithDetailsDto {
  return {
    ...toInvoiceDto(invoice),
    lines: invoice.lines.map(toInvoiceLineDto),
    receipts: invoice.receipts.map(toReceiptDto),
  };
}

export function toAgingBucketDto(bucket: AgingBucket): AgingBucketDto {
  return { label: bucket.label, amount: toMoneyString(bucket.amount) };
}

export function toClientDueDto(clientDue: ClientDue): ClientDueDto {
  return {
    client: toClientDto(clientDue.client),
    totalDue: toMoneyString(clientDue.totalDue),
    invoices: clientDue.invoices.map(toInvoiceDto),
  };
}

export function toClientActivityItemDto(item: ClientActivityItem): ClientActivityItemDto {
  return {
    type: item.type,
    occurredAt: toIsoString(item.occurredAt),
    summary: item.summary,
    dealId: item.dealId,
    invoiceId: item.invoiceId,
    receiptId: item.receiptId,
  };
}

export function toClientDueReportDto(report: ClientDueReport): ClientDueReportDto {
  return {
    companyTotalDue: toMoneyString(report.companyTotalDue),
    overdueTotal: toMoneyString(report.overdueTotal),
    aging: report.aging.map(toAgingBucketDto),
    clients: report.clients.map(toClientDueDto),
  };
}
