import type { Logger } from '@nestjs/common';
import { UnrecoverableError, type Job } from 'bullmq';
import type { ArtifactObjectsService } from '../../storage/artifact-objects.service';
import type { ArtifactPurgeService } from '../../storage/artifact-purge.service';
import type { StorageService } from '../../storage/storage.service';
import { trashCutoff } from '../../storage/trash-retention';
import {
  LEFTOVER_OBJECTS_JOB_NAME,
  STORAGE_RECONCILE_JOB_NAME,
  TRASH_PURGE_JOB_NAME,
} from '../workflow.constants';

export interface StorageMaintenanceDeps {
  purge: Pick<ArtifactPurgeService, 'purgeExpiredTrash'>;
  objects: Pick<ArtifactObjectsService, 'sweepLeftoverObjects'>;
  storage: Pick<StorageService, 'reconcileAll'>;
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
  { purge, objects, storage, retentionDays, logger }: StorageMaintenanceDeps,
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
    case LEFTOVER_OBJECTS_JOB_NAME: {
      const { swept, failed } = await objects.sweepLeftoverObjects();
      logger.log(`storage.leftover_objects swept=${swept} failed=${failed}`);
      if (failed > 0) {
        throw new Error(
          `The objects of ${failed} version(s) could not be deleted`,
        );
      }
      return;
    }
    case STORAGE_RECONCILE_JOB_NAME: {
      const { users, corrected, failed } = await storage.reconcileAll();
      logger.log(
        `storage.reconcile users=${users} corrected=${corrected} failed=${failed}`,
      );
      if (failed > 0) {
        throw new Error(`${failed} user(s) could not be reconciled`);
      }
      return;
    }
    default:
      throw new UnrecoverableError(
        `Unknown storage maintenance job "${job.name}"`,
      );
  }
}
