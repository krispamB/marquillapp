import type { Logger } from '@nestjs/common';
import { UnrecoverableError, type Job } from 'bullmq';
import type { PaymentService } from '../../payment/payment.service';
import { APPLY_PENDING_DOWNGRADES_JOB_NAME } from '../workflow.constants';

export interface BillingMaintenanceDeps {
  payments: Pick<PaymentService, 'applyDueDowngrades'>;
  logger: Pick<Logger, 'log'>;
}

/**
 * The `billing-maintenance` queue's consumer. A pass that could not switch
 * every due downgrade throws, so the failure shows in the queue; the next
 * pass retries them.
 */
export async function processBillingMaintenanceJob(
  job: Pick<Job, 'name'>,
  { payments, logger }: BillingMaintenanceDeps,
): Promise<void> {
  if (job.name !== APPLY_PENDING_DOWNGRADES_JOB_NAME) {
    throw new UnrecoverableError(
      `Unknown billing maintenance job "${job.name}"`,
    );
  }
  const { applied, failed } = await payments.applyDueDowngrades();
  logger.log(`billing.pending_downgrades applied=${applied} failed=${failed}`);
  if (failed > 0) {
    throw new Error(`${failed} pending downgrade(s) could not be applied`);
  }
}
