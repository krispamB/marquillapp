import type { Logger } from '@nestjs/common';
import { UnrecoverableError, type Job } from 'bullmq';
import type { SeriesMemorySweepService } from '../../series/series-memory-sweep.service';
import { SERIES_MEMORY_SWEEP_JOB_NAME } from '../workflow.constants';

export interface SeriesMaintenanceDeps {
  sweep: Pick<SeriesMemorySweepService, 'sweep'>;
  logger: Pick<Logger, 'log'>;
}

/**
 * The `series-maintenance` queue's consumer. A sweep that could not repair
 * every item throws, so BullMQ retries it; it is safe to repeat.
 */
export async function processSeriesMaintenanceJob(
  job: Pick<Job, 'name'>,
  { sweep, logger }: SeriesMaintenanceDeps,
): Promise<void> {
  if (job.name !== SERIES_MEMORY_SWEEP_JOB_NAME) {
    throw new UnrecoverableError(
      `Unknown series maintenance job "${job.name}"`,
    );
  }
  const { synced, requeued, abandoned, failed } = await sweep.sweep();
  logger.log(
    `series.memory_sweep synced=${synced} requeued=${requeued} abandoned=${abandoned} failed=${failed}`,
  );
  if (failed > 0) {
    throw new Error(`${failed} Memory Entry repair(s) failed`);
  }
}
