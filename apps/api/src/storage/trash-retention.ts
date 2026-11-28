import { readIntEnv, type EnvSource } from '../common/env';

export const DEFAULT_TRASH_RETENTION_DAYS = 30;

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * `TRASH_RETENTION_DAYS`: how long a deleted Artifact can be restored before
 * its stored objects are purged. A bad value fails the boot.
 */
export const readTrashRetentionDays = (source: EnvSource): number =>
  readIntEnv(source, 'TRASH_RETENTION_DAYS', {
    default: DEFAULT_TRASH_RETENTION_DAYS,
    min: 1,
  });

/**
 * The deletion time that splits Trash: an Artifact deleted after it can still
 * be restored, and one deleted at or before it is due for purge.
 */
export const trashCutoff = (now: Date, retentionDays: number): Date =>
  new Date(now.getTime() - retentionDays * DAY_MS);

/** When an Artifact deleted at `deletedAt` becomes due for purge. */
export const purgeDueAt = (deletedAt: Date, retentionDays: number): Date =>
  new Date(deletedAt.getTime() + retentionDays * DAY_MS);
