import { eventBus, type EventPublisher } from '../../events/event-bus.js';
import { createEvent } from '../../events/event-factory.js';
import { exportAllTables, type ExportedData } from '../../lib/backup.js';
import { prisma } from '../../lib/prisma.js';
import { clientDueService } from '../client-due-service/client-due.service.js';
import type { ClientDueService } from '../client-due-service/types.js';
import { ledgerService } from '../report-service/ledger.js';
import type { LedgerService } from '../report-service/ledger.js';
import { reportService } from '../report-service/report.service.js';
import type { ReportService } from '../report-service/types.js';
import { vendorDueService } from '../vendor-due-service/vendor-due.service.js';
import type { VendorDueService } from '../vendor-due-service/types.js';
import { verificationReportService } from '../verification-report-service/verification-report.service.js';
import type { VerificationReportService } from '../verification-report-service/types.js';
import { buildAccountantPack } from './accountant-pack.js';
import { buildDataExport } from './data-export.js';
import type { AccountantPack, AccountantPackInput, DataExport, ExportService } from './types.js';

/**
 * The Export Service (FR-203, FR-204).
 *
 * It owns no figure. Every collaborator below is a service that already
 * owns one, and this class's entire job is to decide WHICH of them a pack
 * contains and to say honestly what it could not get. That is why the
 * constructor takes five report services and no repository: an exporter
 * with direct database access would eventually be tempted to answer a
 * question itself rather than ask the service that owns it.
 *
 * `loadAllTables` is the one exception, and it is injected as a FUNCTION
 * rather than as a repository for the same reason: the full data export
 * (FR-204) is a whole-schema read that no domain service owns, it already
 * has exactly one implementation in `lib/backup.ts`, and injecting the
 * call rather than a client keeps a test able to scope it to a transaction
 * without this service ever holding a database handle of its own.
 */
export class ExportServiceImpl implements ExportService {
  constructor(
    private readonly reports: ReportService = reportService,
    private readonly ledger: LedgerService = ledgerService,
    private readonly clientDue: ClientDueService = clientDueService,
    private readonly vendorDue: VendorDueService = vendorDueService,
    private readonly verification: VerificationReportService = verificationReportService,
    private readonly loadAllTables: () => Promise<ExportedData> = () => exportAllTables(prisma),
    private readonly events: EventPublisher = eventBus,
  ) {}

  async getAccountantPack(input: AccountantPackInput): Promise<AccountantPack> {
    const pack = await buildAccountantPack(
      {
        reports: this.reports,
        ledger: this.ledger,
        clientDue: this.clientDue,
        vendorDue: this.vendorDue,
        verification: this.verification,
      },
      input,
      new Date(),
    );
    this.events.publish(createEvent('report.generated', { reportType: 'accountant-pack' }));
    return pack;
  }

  async getDataExport(): Promise<DataExport> {
    const data = await this.loadAllTables();
    const result = buildDataExport(data, new Date());
    this.events.publish(createEvent('report.generated', { reportType: 'data-export' }));
    return result;
  }
}

export const exportService = new ExportServiceImpl();
