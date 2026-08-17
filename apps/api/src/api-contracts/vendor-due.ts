import type { BillLine, Payment, Vendor } from '@prisma/client';
import type {
  BillDto,
  BillLineDto,
  BillWithDetailsDto,
  PaymentDto,
  VendorDto,
  VendorDueDto,
  VendorDueReportDto,
} from '@nfos/shared';
import { toIsoString, toMoneyString } from './common.js';
import { toAgingBucketDto } from './client-due.js';
import type {
  BillDue,
  BillWithDue,
  VendorDue,
  VendorDueReport,
} from '../services/vendor-due-service/types.js';

export function toVendorDto(vendor: Vendor): VendorDto {
  return {
    id: vendor.id,
    name: vendor.name,
    contactInfo: vendor.contactInfo,
    companyName: vendor.companyName,
    phone: vendor.phone,
    email: vendor.email,
    address: vendor.address,
    logoUrl: vendor.logoUrl,
    notes: vendor.notes,
    paymentTermDays: vendor.paymentTermDays,
    creditLimit: vendor.creditLimit === null ? null : toMoneyString(vendor.creditLimit),
    archivedAt: vendor.archivedAt ? toIsoString(vendor.archivedAt) : null,
    createdAt: toIsoString(vendor.createdAt),
  };
}

export function toBillLineDto(line: BillLine): BillLineDto {
  return { id: line.id, description: line.description, amount: toMoneyString(line.amount) };
}

export function toPaymentDto(payment: Payment): PaymentDto {
  return {
    id: payment.id,
    billId: payment.billId,
    amount: toMoneyString(payment.amount),
    moneyAccountId: payment.moneyAccountId,
    paidDate: toIsoString(payment.paidDate),
    journalEntryId: payment.journalEntryId,
    createdByFounderId: payment.createdByFounderId,
    createdAt: toIsoString(payment.createdAt),
  };
}

export function toBillDto(due: BillDue): BillDto {
  const { bill } = due;
  return {
    id: bill.id,
    vendorId: bill.vendorId,
    billNumber: bill.billNumber,
    vendorReferenceNumber: bill.vendorReferenceNumber,
    billDate: toIsoString(bill.billDate),
    dueDate: toIsoString(bill.dueDate),
    categoryAccountId: bill.categoryAccountId,
    subtotal: toMoneyString(bill.subtotal),
    createdByFounderId: bill.createdByFounderId,
    archivedAt: bill.archivedAt ? toIsoString(bill.archivedAt) : null,
    createdAt: toIsoString(bill.createdAt),
    totalAmount: toMoneyString(due.totalAmount),
    totalPaid: toMoneyString(due.totalPaid),
    outstandingAmount: toMoneyString(due.outstandingAmount),
    status: due.status,
    overdue: due.overdue,
  };
}

export function toBillWithDetailsDto(bill: BillWithDue): BillWithDetailsDto {
  return {
    ...toBillDto(bill),
    lines: bill.lines.map(toBillLineDto),
    payments: bill.payments.map(toPaymentDto),
  };
}

export function toVendorDueDto(vendorDue: VendorDue): VendorDueDto {
  return {
    vendor: toVendorDto(vendorDue.vendor),
    totalDue: toMoneyString(vendorDue.totalDue),
    bills: vendorDue.bills.map(toBillDto),
  };
}

export function toVendorDueReportDto(report: VendorDueReport): VendorDueReportDto {
  return {
    companyTotalDue: toMoneyString(report.companyTotalDue),
    overdueTotal: toMoneyString(report.overdueTotal),
    aging: report.aging.map(toAgingBucketDto),
    vendors: report.vendors.map(toVendorDueDto),
  };
}
