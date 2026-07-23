import type { Payment } from '@prisma/client';
import { prisma as defaultPrisma } from '../../lib/prisma.js';
import type { QueryClient } from '../shared/query-client.js';
import type { CreatePaymentData, PaymentRepository } from './types.js';

export class PrismaPaymentRepository implements PaymentRepository {
  constructor(private readonly db: QueryClient = defaultPrisma) {}

  async create(data: CreatePaymentData): Promise<Payment> {
    return this.db.payment.create({ data });
  }

  async findByBill(billId: string): Promise<Payment[]> {
    return this.db.payment.findMany({ where: { billId }, orderBy: { paidDate: 'asc' } });
  }

  async findById(id: string): Promise<Payment | null> {
    return this.db.payment.findUnique({ where: { id } });
  }
}

export const paymentRepository = new PrismaPaymentRepository();
