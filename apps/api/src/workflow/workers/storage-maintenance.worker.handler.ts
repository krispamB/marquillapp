import type { Logger } from '@nestjs/common';
import { UnrecoverableError, type Job } from 'bullmq';
import type { ArtifactPurgeService } from '../../storage/artifact-purge.service';
import { trashCutoff } from '../../storage/trash-retention';
import { TRASH_PURGE_JOB_NAME } from '../workflow.constants';

export interface StorageMaintenanceDeps {
  purge: Pick<ArtifactPurgeService, 'purgeExpiredTrash'>;
  /** `TRASH_RETENTION_DAYS`. */
  retentionDays: number;
  logger: Pick<Logger, 'log'>;
}

/**
 * The `storage-maintenance` queue's consumer. A job that could not finish
 * every item throws, so BullMQ retries it; every job is safe to repeat.
 */
export async function processStorageMaintenanceJob(
  job: Pick<Job, 'name'>,
  { purge, retentionDays, logger }: StorageMaintenanceDeps,
): Promise<void> {
  switch (job.name) {
    case TRASH_PURGE_JOB_NAME: {
      const { purged, failed, freedBytes } = await purge.purgeExpiredTrash(
        trashCutoff(new Date(), retentionDays),
      );
      logger.log(
        `storage.trash_purge purged=${purged} failed=${failed} freedBytes=${freedBytes}`,
      );
      if (failed > 0) {
        throw new Error(`${failed} Artifact(s) could not be purged`);
      }
      return;
    }
    default:
      throw new UnrecoverableError(
        `Unknown storage maintenance job "${job.name}"`,
      );
  }
}
