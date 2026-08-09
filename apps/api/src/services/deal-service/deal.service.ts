import { Prisma, type Deal } from '@prisma/client';
import { generateId } from '../../lib/id.js';
import { NotFoundError, ValidationError } from '../../errors/AppError.js';
import { eventBus, type EventPublisher } from '../../events/event-bus.js';
import { createEvent } from '../../events/event-factory.js';
import { clientRepository } from '../../repositories/client-repository/client.repository.js';
import type { ClientRepository } from '../../repositories/client-repository/types.js';
import { dealRepository } from '../../repositories/deal-repository/deal.repository.js';
import type { DealRepository } from '../../repositories/deal-repository/types.js';
import type { CreateDealInput, DealListFilter, DealService, UpdateDealInput } from './types.js';

export class DealServiceImpl implements DealService {
  constructor(
    private readonly deals: DealRepository = dealRepository,
    private readonly clients: ClientRepository = clientRepository,
    private readonly events: EventPublisher = eventBus,
  ) {}

  async createDeal(input: CreateDealInput): Promise<Deal> {
    if (!input.title.trim()) {
      throw new ValidationError('A Deal needs a title');
    }
    const totalValue = new Prisma.Decimal(input.totalValue);
    if (!totalValue.greaterThan(0)) {
      throw new ValidationError('A Deal total value must be greater than zero');
    }

    const client = await this.clients.findById(input.clientId);
    if (!client) {
      throw new NotFoundError(`Client ${input.clientId} does not exist`);
    }
    if (client.archivedAt) {
      throw new ValidationError('Cannot create a Deal for an archived Client');
    }

    const startDate = input.startDate ?? new Date();
    if (input.expectedDeliveryDate && input.expectedDeliveryDate < startDate) {
      throw new ValidationError('Expected delivery date cannot be before the start date');
    }

    const deal = await this.deals.create({
      id: generateId(),
      clientId: input.clientId,
      title: input.title,
      description: input.description,
      totalValue,
      startDate,
      expectedDeliveryDate: input.expectedDeliveryDate,
      paymentTerms: input.paymentTerms,
      deliverables: input.deliverables,
      includedFeatures: input.includedFeatures,
      notes: input.notes,
      createdByFounderId: input.createdByFounderId,
    });

    this.events.publish(
      createEvent('deal.created', {
        dealId: deal.id,
        clientId: deal.clientId,
        title: deal.title,
        createdByFounderId: input.createdByFounderId,
      }),
    );
    return deal;
  }

  async listDeals(filter: DealListFilter = {}): Promise<Deal[]> {
    return this.deals.findMany(filter);
  }

  async getDeal(id: string): Promise<Deal> {
    const deal = await this.deals.findById(id);
    if (!deal) {
      throw new NotFoundError(`Deal ${id} does not exist`);
    }
    return deal;
  }

  async updateDeal(id: string, input: UpdateDealInput): Promise<Deal> {
    const existing = await this.deals.findById(id);
    if (!existing) {
      throw new NotFoundError(`Deal ${id} does not exist`);
    }
    if (existing.status === 'COMPLETED') {
      throw new ValidationError('Cannot update a completed Deal');
    }
    if (input.totalValue !== undefined && !new Prisma.Decimal(input.totalValue).greaterThan(0)) {
      throw new ValidationError('A Deal total value must be greater than zero');
    }

    const updated = await this.deals.update(id, input);
    this.events.publish(createEvent('deal.updated', { dealId: updated.id, title: updated.title }));
    return updated;
  }

  async markCompleted(id: string): Promise<Deal> {
    const existing = await this.deals.findById(id);
    if (!existing) {
      throw new NotFoundError(`Deal ${id} does not exist`);
    }
    if (existing.archivedAt) {
      throw new ValidationError('Cannot complete an archived Deal');
    }
    if (existing.status === 'COMPLETED') {
      throw new ValidationError('This Deal is already completed');
    }
    if (existing.status === 'CANCELLED') {
      throw new ValidationError('Cannot complete a cancelled Deal');
    }

    const completed = await this.deals.markCompleted(id);
    this.events.publish(createEvent('deal.completed', { dealId: completed.id }));
    return completed;
  }

  async archiveDeal(id: string): Promise<void> {
    const existing = await this.deals.findById(id);
    if (!existing) {
      throw new NotFoundError(`Deal ${id} does not exist`);
    }
    await this.deals.archive(id);
    this.events.publish(createEvent('deal.archived', { dealId: id }));
  }
}

export const dealService = new DealServiceImpl();
