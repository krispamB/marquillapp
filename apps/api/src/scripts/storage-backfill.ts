import type { StorageReconcileResult } from '../storage/storage.service';

/** What the backfill needs, narrowed so it runs without Nest. */
export interface StorageBackfillStore {
  /**
   * Every user who may store anything or already has a counter: owners of a
   * DOCUMENT Artifact (Trash included), and users with a `storage_usages` row.
   */
  listUserIds(): Promise<string[]>;
  reconcileUser(
    userId: string,
    options: { apply: boolean },
  ): Promise<StorageReconcileResult>;
}

export interface StorageBackfillResult {
  applied: boolean;
  users: number;
  /** Users whose counter differed from what they store. */
  usersWithDrift: number;
  /** Everything stored, across every user. */
  totalBytes: number;
  /** READY versions that had no `sizeBytes` and were measured. */
  versionsMeasured: number;
  /** Users whose reconcile threw; the rest still ran. */
  failedUserIds: string[];
}

const noopLogger = () => undefined;

/**
 * Recomputes every user's `usedBytes` from what they store, and writes
 * `storedObjects` and `sizeBytes` onto each READY Document Version stored
 * before storage accounting (docs/storage-quotas.md, Rollout). Run it before
 * the storage gate goes live, so nobody is blocked by bytes that were never
 * counted, and again whenever the counters are in doubt: a version already
 * measured is never measured again, and a counter is set only if no
 * promotion moved it meanwhile, so a repeat run changes nothing.
 *
 * Without `apply` it only reports.
 */
export async function backfillStorage(
  store: StorageBackfillStore,
  options: { apply: boolean; log?: (message: string) => void },
): Promise<StorageBackfillResult> {
  const log = options.log ?? noopLogger;
  const userIds = await store.listUserIds();
  log(`${userIds.length} user(s) to reconcile`);

  const result: StorageBackfillResult = {
    applied: options.apply,
    users: userIds.length,
    usersWithDrift: 0,
    totalBytes: 0,
    versionsMeasured: 0,
    failedUserIds: [],
  };

  for (const userId of userIds) {
    try {
      const reconciled = await store.reconcileUser(userId, {
        apply: options.apply,
      });
      result.totalBytes += reconciled.usedBytes;
      result.versionsMeasured += reconciled.versionsMeasured;
      if (
        reconciled.driftBytes !== 0 ||
        reconciled.previousUsedBytes === null
      ) {
        result.usersWithDrift += 1;
        log(
          `user ${userId}: counter ${reconciled.previousUsedBytes ?? 'none'} -> ${reconciled.usedBytes} bytes (${reconciled.versionsMeasured} version(s) measured)`,
        );
      }
    } catch (error: unknown) {
      result.failedUserIds.push(userId);
      log(
        `user ${userId}: failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  log(
    `${result.users} user(s), ${result.usersWithDrift} corrected, ${result.versionsMeasured} version(s) measured, ${result.totalBytes} bytes stored, ${result.failedUserIds.length} failed`,
  );
  return result;
}
