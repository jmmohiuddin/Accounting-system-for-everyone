import type { PaymentAllocation } from '@prisma/client';
import { prisma as defaultPrisma } from '../../lib/prisma.js';
import type { QueryClient } from '../shared/query-client.js';
import type { CreatePaymentAllocationData, PaymentAllocationRepository } from './types.js';

export class PrismaPaymentAllocationRepository implements PaymentAllocationRepository {
  constructor(private readonly db: QueryClient = defaultPrisma) {}

  async create(data: CreatePaymentAllocationData): Promise<PaymentAllocation> {
    return this.db.paymentAllocation.create({ data });
  }

  async findByPayment(paymentId: string): Promise<PaymentAllocation[]> {
    return this.db.paymentAllocation.findMany({ where: { paymentId } });
  }

  async findByBill(billId: string): Promise<PaymentAllocation[]> {
    return this.db.paymentAllocation.findMany({ where: { billId } });
  }
}

export const paymentAllocationRepository = new PrismaPaymentAllocationRepository();
