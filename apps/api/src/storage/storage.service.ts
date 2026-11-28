import { Inject, Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
// The schema files, not the barrel: every module that injects
// FeatureGatingService loads this file, and its specs mock the barrel.
import {
  Artifact,
  ArtifactType,
  StoredObject,
  VersionStatus,
} from '../database/schemas/artifact.schema';
import { StorageUsage } from '../database/schemas/storage-usage.schema';
import { sumSizes } from './stored-size';

/** A user's storage counter as the gate reads it. */
export interface StorageUsageSnapshot {
  usedBytes: number;
  reservedBytes: number;
}

/** What `reconcileUser` found, and whether it wrote it. */
export interface StorageReconcileResult {
  userId: string;
  /** The counter before; `null` when the user had no counter yet. */
  previousUsedBytes: number | null;
  /** The total of the user's stored Document Versions, Trash included. */
  usedBytes: number;
  /** `usedBytes - previousUsedBytes` (with a missing counter read as 0). */
  driftBytes: number;
  /** READY versions that had no `sizeBytes` and were measured in the store. */
  versionsMeasured: number;
  /** Whether the sizes and the counter were written. */
  applied: boolean;
}

/**
 * How `reconcileUser` measures an object: its stored size, or `null` when it
 * does not exist. `StorageModule` binds it to the S3 client's `headFile`.
 */
export interface StoredObjectSizer {
  sizeOf(key: string): Promise<number | null>;
}

export const STORED_OBJECT_SIZER = Symbol('STORED_OBJECT_SIZER');

/** The object keys a DOCUMENT version's content names. */
const DOCUMENT_KEY_FIELDS = [
  'candidateKey',
  'sourceKey',
  'pdfKey',
  'coverKey',
] as const;

/** How often `reconcileUser` retries a counter that moved under it. */
const RECONCILE_ATTEMPTS = 3;

/** How many users `reconcileAll` reconciles at once. */
const RECONCILE_BATCH_SIZE = 10;

/**
 * How old a pending free must be before `finishPendingFrees` takes it over. A
 * live delete or purge settles its own within milliseconds.
 */
export const PENDING_FREE_GRACE_MS = 60 * 60 * 1000;

const isDuplicateKeyError = (error: unknown): boolean =>
  typeof error === 'object' &&
  error !== null &&
  'code' in error &&
  error.code === 11000;

type LeanVersion = {
  version: number;
  status: VersionStatus;
  content?: Record<string, unknown>;
  sizeBytes?: number;
  contentDeletedAt?: Date;
  freePendingAt?: Date;
};

/**
 * Per-user storage accounting (docs/storage-quotas.md). The counter in
 * `storage_usages` changes only through these methods, each one atomic:
 *
 * - `add` moves `usedBytes` by a measured delta. Positive when a version is
 *   promoted, negative when stored objects are purged or deleted.
 * - `reserve` / `release` hold space for an upload that has not completed,
 *   so parallel uploads cannot race past the limit.
 * - `reconcileUser` recomputes `usedBytes` from what Mongo says is stored,
 *   measuring versions stored before accounting existed.
 *
 * Only measured sizes are ever counted: Buffer lengths the worker wrote, or
 * the store's `ContentLength`.
 */
@Injectable()
export class StorageService {
  private readonly logger = new Logger(StorageService.name);

  constructor(
    @InjectModel(StorageUsage.name)
    private readonly storageUsageModel: Model<StorageUsage>,
    @InjectModel(Artifact.name)
    private readonly artifactModel: Model<Artifact>,
    @Inject(STORED_OBJECT_SIZER)
    private readonly objects: StoredObjectSizer,
  ) {}

  /**
   * Moves `usedBytes` by `deltaBytes`, creating the counter on first use. A
   * negative delta that would take it below 0 leaves it at 0, and warns: the
   * counter had drifted, and the next reconcile corrects it.
   */
  async add(userId: string, deltaBytes: number): Promise<void> {
    assertWholeBytes(deltaBytes, 'deltaBytes');
    if (deltaBytes === 0) return;
    const filter = { userId: new Types.ObjectId(userId) };
    if (deltaBytes < 0) return this.subtract(userId, filter, deltaBytes);
    const update = {
      $inc: { usedBytes: deltaBytes },
      $setOnInsert: { reservedBytes: 0 },
    };

    try {
      await this.storageUsageModel.updateOne(filter, update, { upsert: true });
    } catch (error: unknown) {
      // Two first writes raced on the unique index; the loser's row now exists.
      if (!isDuplicateKeyError(error)) throw error;
      await this.storageUsageModel.updateOne(filter, {
        $inc: { usedBytes: deltaBytes },
      });
    }
  }

  /**
   * Frees bytes in one atomic write that clamps at 0, so a concurrent
   * increment can never be overwritten by a separate clamp. A user with no
   * counter has nothing to free.
   */
  private async subtract(
    userId: string,
    filter: { userId: Types.ObjectId },
    deltaBytes: number,
  ): Promise<void> {
    const before = await this.storageUsageModel
      .findOneAndUpdate(
        filter,
        [
          {
            $set: {
              usedBytes: {
                $max: [
                  0,
                  { $add: [{ $ifNull: ['$usedBytes', 0] }, deltaBytes] },
                ],
              },
            },
          },
        ],
        { returnDocument: 'before', updatePipeline: true },
      )
      .lean();
    if (before && (before.usedBytes ?? 0) + deltaBytes < 0) {
      this.logger.warn(
        `storage.drift user=${userId} usedBytes went below 0 on a ${deltaBytes} byte delta; clamped to 0`,
      );
    }
  }

  /** The user's counter; a user who never stored anything has zeros. */
  async usage(userId: string): Promise<StorageUsageSnapshot> {
    const row = await this.storageUsageModel
      .findOne({ userId: new Types.ObjectId(userId) })
      .lean();
    return {
      usedBytes: row?.usedBytes ?? 0,
      reservedBytes: row?.reservedBytes ?? 0,
    };
  }

  /**
   * Zeroes the user's counter and resolves to the `usedBytes` it held. Only
   * for an account purge and the eval account: `reconcileUser` counts again
   * whatever is still stored.
   */
  async reset(userId: string): Promise<number> {
    const before = await this.storageUsageModel
      .findOneAndUpdate(
        { userId: new Types.ObjectId(userId) },
        { $set: { usedBytes: 0, reservedBytes: 0 } },
        { returnDocument: 'before' },
      )
      .lean();
    return before?.usedBytes ?? 0;
  }

  /**
   * Holds `bytes` for an upload, only while `usedBytes + reservedBytes +
   * bytes <= limitBytes` (`-1` is unlimited). Returns whether it was held;
   * one conditional update, so parallel reservations cannot both pass.
   */
  async reserve(
    userId: string,
    bytes: number,
    limitBytes: number,
  ): Promise<boolean> {
    assertWholeBytes(bytes, 'bytes');
    if (bytes <= 0) throw new Error('reserve needs a positive size');
    const userObjectId = new Types.ObjectId(userId);
    await this.ensureCounter(userObjectId);

    const result = await this.storageUsageModel.updateOne(
      limitBytes === -1
        ? { userId: userObjectId }
        : {
            userId: userObjectId,
            $expr: {
              $lte: [
                { $add: ['$usedBytes', '$reservedBytes', bytes] },
                limitBytes,
              ],
            },
          },
      { $inc: { reservedBytes: bytes } },
    );
    return result.matchedCount === 1;
  }

  /**
   * Gives back a reservation. On completion, the caller releases it and
   * `add`s the size it measured.
   */
  async release(userId: string, bytes: number): Promise<void> {
    assertWholeBytes(bytes, 'bytes');
    if (bytes <= 0) return;
    const filter = { userId: new Types.ObjectId(userId) };
    await this.storageUsageModel.updateOne(filter, {
      $inc: { reservedBytes: -bytes },
    });
    await this.storageUsageModel.updateOne(
      { ...filter, reservedBytes: { $lt: 0 } },
      { $set: { reservedBytes: 0 } },
    );
  }

  /**
   * After the counter was decreased by a tombstone's `sizeBytes`, drops them
   * and the tombstone's `freePendingAt` (the time the tombstoning write
   * stamped, which tells this free apart from any other on the Artifact).
   */
  async clearPendingFree(
    artifactId: Types.ObjectId,
    pendingAt: Date,
  ): Promise<void> {
    await this.artifactModel.updateOne(
      { _id: artifactId },
      {
        $unset: {
          'versions.$[pending].sizeBytes': '',
          'versions.$[pending].freePendingAt': '',
        },
      },
      {
        arrayFilters: [{ 'pending.freePendingAt': pendingAt }],
        timestamps: false,
      },
    );
  }

  /**
   * Finishes every free still pending since before `cutoff`: one whose
   * delete or purge crashed, or failed to decrease the counter. Each is
   * claimed by dropping its size first and decreased after, so it is
   * finished once; a crash in between leaves the counter high, and the
   * reconcile corrects that. A free whose decrease had landed and only its
   * clear was lost is subtracted again here, and the reconcile that follows
   * corrects that under-count.
   */
  async finishPendingFrees(
    cutoff: Date,
  ): Promise<{ finished: number; freedBytes: number; failed: number }> {
    const artifacts = await this.artifactModel
      .find(
        { versions: { $elemMatch: { freePendingAt: { $lte: cutoff } } } },
        { user: 1, 'versions.version': 1, 'versions.freePendingAt': 1 },
      )
      .lean();

    const summary = { finished: 0, freedBytes: 0, failed: 0 };
    for (const artifact of artifacts) {
      const pending = ((artifact.versions ?? []) as LeanVersion[]).filter(
        (version) => version.freePendingAt && version.freePendingAt <= cutoff,
      );
      for (const { version, freePendingAt } of pending) {
        try {
          const before = await this.artifactModel
            .findOneAndUpdate(
              {
                _id: artifact._id,
                versions: { $elemMatch: { version, freePendingAt } },
              },
              {
                $unset: {
                  'versions.$.sizeBytes': '',
                  'versions.$.freePendingAt': '',
                },
              },
              { returnDocument: 'before', timestamps: false },
            )
            .lean();
          if (!before) continue;
          const bytes =
            before.versions.find((item) => item.version === version)
              ?.sizeBytes ?? 0;
          await this.add((artifact.user as Types.ObjectId).toString(), -bytes);
          summary.finished += 1;
          summary.freedBytes += bytes;
        } catch (error: unknown) {
          summary.failed += 1;
          this.logger.error(
            `storage.pending_free_failed artifact=${String(artifact._id)} v${version}: ${error instanceof Error ? error.message : String(error)}`,
          );
        }
      }
    }
    return summary;
  }

  /**
   * Recomputes the user's `usedBytes` from Mongo: the `sizeBytes` of every
   * READY DOCUMENT version that still has content, Trash included, and of
   * every tombstone whose free is still pending (its decrease of the counter
   * may not have landed yet; see `freePendingAt`). A version
   * without `sizeBytes` (stored before accounting) is measured with a
   * `HeadObject` per key, and with `apply` its sizes are written onto it. A
   * failed Attempt's objects are never counted.
   *
   * With `apply`, the counter is set only if it has not moved since it was
   * read, so a promotion's `add` landing meanwhile is never lost; a moved
   * counter is recomputed, up to three times. Safe to repeat.
   */
  async reconcileUser(
    userId: string,
    options: { apply?: boolean } = {},
  ): Promise<StorageReconcileResult> {
    const apply = options.apply ?? false;
    const userObjectId = new Types.ObjectId(userId);
    let versionsMeasured = 0;

    for (let attempt = 1; attempt <= RECONCILE_ATTEMPTS; attempt += 1) {
      const counter = await this.storageUsageModel
        .findOne({ userId: userObjectId })
        .lean();
      const previousUsedBytes = counter ? counter.usedBytes : null;

      const total = await this.totalStoredBytes(userObjectId, apply);
      versionsMeasured += total.versionsMeasured;
      const result: StorageReconcileResult = {
        userId,
        previousUsedBytes,
        usedBytes: total.bytes,
        driftBytes: total.bytes - (previousUsedBytes ?? 0),
        versionsMeasured,
        applied: apply,
      };
      if (!apply || (previousUsedBytes === total.bytes && counter)) {
        return result;
      }

      if (await this.setCounter(userObjectId, previousUsedBytes, total.bytes)) {
        if (result.driftBytes !== 0) {
          this.logger.warn(
            `storage.drift user=${userId} counter=${previousUsedBytes ?? 'none'} stored=${total.bytes} corrected`,
          );
        }
        return result;
      }
    }

    throw new Error(
      `The storage counter of user ${userId} kept changing during reconcile; try again`,
    );
  }

  /**
   * Every user who may store anything or already has a counter: owners of a
   * DOCUMENT Artifact (Trash included), and users with a `storage_usages` row.
   */
  async listUserIds(): Promise<string[]> {
    const [owners, counted]: unknown[][] = await Promise.all([
      this.artifactModel.distinct('user', { type: ArtifactType.DOCUMENT }),
      this.storageUsageModel.distinct('userId'),
    ]);
    return [...new Set([...owners, ...counted].map(String))];
  }

  /**
   * `reconcileUser` with `apply` for every user of `listUserIds`, a batch at a
   * time. One user's failure is logged and counted, and the rest still run.
   */
  async reconcileAll(): Promise<{
    users: number;
    corrected: number;
    failed: number;
  }> {
    const userIds = await this.listUserIds();
    let corrected = 0;
    let failed = 0;
    for (let i = 0; i < userIds.length; i += RECONCILE_BATCH_SIZE) {
      const batch = userIds.slice(i, i + RECONCILE_BATCH_SIZE);
      await Promise.all(
        batch.map(async (userId) => {
          try {
            const result = await this.reconcileUser(userId, { apply: true });
            if (result.driftBytes !== 0) corrected += 1;
          } catch (error: unknown) {
            failed += 1;
            this.logger.error(
              `storage.reconcile_failed user=${userId}: ${error instanceof Error ? error.message : String(error)}`,
            );
          }
        }),
      );
    }
    return { users: userIds.length, corrected, failed };
  }

  /** Sets `usedBytes` only if it still holds `expected` (`null`: no row yet). */
  private async setCounter(
    userId: Types.ObjectId,
    expected: number | null,
    usedBytes: number,
  ): Promise<boolean> {
    if (expected === null) {
      try {
        const inserted = await this.storageUsageModel.updateOne(
          { userId },
          { $setOnInsert: { usedBytes, reservedBytes: 0 } },
          { upsert: true },
        );
        return inserted.upsertedCount === 1;
      } catch (error: unknown) {
        if (isDuplicateKeyError(error)) return false;
        throw error;
      }
    }
    const updated = await this.storageUsageModel.updateOne(
      { userId, usedBytes: expected },
      { $set: { usedBytes } },
    );
    return updated.matchedCount === 1;
  }

  private async totalStoredBytes(
    userId: Types.ObjectId,
    apply: boolean,
  ): Promise<{ bytes: number; versionsMeasured: number }> {
    const artifacts = await this.artifactModel
      .find({ user: userId, type: ArtifactType.DOCUMENT }, { versions: 1 })
      .lean();

    let bytes = 0;
    let versionsMeasured = 0;
    for (const artifact of artifacts) {
      for (const version of (artifact.versions ?? []) as LeanVersion[]) {
        if (version.freePendingAt) {
          bytes += version.sizeBytes ?? 0;
          continue;
        }
        const keys = storedKeysOf(version);
        if (keys.length === 0) continue;
        if (typeof version.sizeBytes === 'number') {
          bytes += version.sizeBytes;
          continue;
        }

        const storedObjects = await this.measure(keys);
        const sizeBytes = sumSizes(storedObjects);
        bytes += sizeBytes;
        versionsMeasured += 1;
        if (apply) {
          await this.artifactModel.updateOne(
            {
              _id: artifact._id,
              versions: {
                $elemMatch: {
                  version: version.version,
                  status: VersionStatus.READY,
                  sizeBytes: { $exists: false },
                  contentDeletedAt: { $exists: false },
                },
              },
            },
            {
              $set: {
                'versions.$.storedObjects': storedObjects,
                'versions.$.sizeBytes': sizeBytes,
              },
            },
          );
        }
      }
    }
    return { bytes, versionsMeasured };
  }

  /** Each key's size in the store; a key with no object is left out. */
  private async measure(keys: string[]): Promise<StoredObject[]> {
    const measured: StoredObject[] = [];
    for (const key of keys) {
      const sizeBytes = await this.objects.sizeOf(key);
      if (sizeBytes !== null) measured.push({ key, sizeBytes });
    }
    return measured;
  }

  private async ensureCounter(userId: Types.ObjectId): Promise<void> {
    try {
      await this.storageUsageModel.updateOne(
        { userId },
        { $setOnInsert: { usedBytes: 0, reservedBytes: 0 } },
        { upsert: true },
      );
    } catch (error: unknown) {
      if (!isDuplicateKeyError(error)) throw error;
    }
  }
}

/**
 * The keys a READY DOCUMENT version stores. A version whose content is gone
 * (a tombstone, or a failed Attempt) stores nothing.
 */
function storedKeysOf(version: LeanVersion): string[] {
  if (version.status !== VersionStatus.READY || version.contentDeletedAt) {
    return [];
  }
  const document = version.content?.document;
  if (typeof document !== 'object' || document === null) return [];
  const record = document as Record<string, unknown>;
  return DOCUMENT_KEY_FIELDS.map((field) => record[field]).filter(
    (key): key is string => typeof key === 'string' && key.length > 0,
  );
}

function assertWholeBytes(value: number, name: string): void {
  if (!Number.isSafeInteger(value)) {
    throw new Error(`${name} must be a whole number of bytes, got ${value}`);
  }
}
