import { Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
// The schema file, not the barrel; see storage.service.ts.
import { Artifact, VersionStatus } from '../database/schemas/artifact.schema';
import { ArtifactObjectsService } from './artifact-objects.service';
import { StorageService } from './storage.service';
import { sumSizes } from './stored-size';

/** What a purge of several Artifacts did. */
export interface PurgeSummary {
  /** Artifacts this call purged. */
  purged: number;
  /** Artifacts whose purge failed; the next call tries them again. */
  failed: number;
  /** Counted bytes this call gave back. */
  freedBytes: number;
}

/**
 * Permanently deletes Artifacts' stored content: Trash past its window, and
 * everything of a user whose account is being deleted.
 *
 * Each Artifact goes through three steps, safe to repeat after a crash at any
 * point:
 *
 * 1. Claim it (`purgeStartedAt`), after which it cannot be restored.
 * 2. Delete every object under its prefix.
 * 3. In one update, tombstone its versions and mark it `purgedAt`, then
 *    subtract the `sizeBytes` of the versions that update tombstoned. Only
 *    one caller can make that update, so bytes are never subtracted twice.
 *    The tombstones keep `sizeBytes`, marked `freePendingAt`, until the
 *    subtraction is done, so a reconcile in between still counts them; a
 *    crash in between leaves the free for the nightly reconcile job.
 */
@Injectable()
export class ArtifactPurgeService {
  private readonly logger = new Logger(ArtifactPurgeService.name);

  constructor(
    @InjectModel(Artifact.name)
    private readonly artifactModel: Model<Artifact>,
    private readonly storage: StorageService,
    private readonly objects: ArtifactObjectsService,
  ) {}

  /** Purges every Artifact deleted at or before `cutoff`. */
  async purgeExpiredTrash(cutoff: Date): Promise<PurgeSummary> {
    const expired = { deletedAt: { $lte: cutoff } };
    const due = await this.artifactModel
      .find({ ...expired, purgedAt: { $exists: false } }, { _id: 1 })
      .lean();

    const summary: PurgeSummary = { purged: 0, failed: 0, freedBytes: 0 };
    for (const { _id } of due) {
      try {
        const freed = await this.purge(_id, expired);
        if (freed === null) continue;
        summary.purged += 1;
        summary.freedBytes += freed;
      } catch (error: unknown) {
        summary.failed += 1;
        this.logger.error(
          `storage.purge_failed artifact=${_id.toString()}: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }
    return summary;
  }

  /**
   * Purges one Artifact, if it still matches `condition` and is not purged
   * already. Resolves to the bytes given back, or `null` when there was
   * nothing for this call to purge. An Artifact that is not in Trash yet is
   * moved there by the claim, so a run still going cannot write to it.
   */
  async purge(
    artifactId: Types.ObjectId,
    condition: Record<string, unknown>,
  ): Promise<number | null> {
    const unpurged = { _id: artifactId, purgedAt: { $exists: false } };
    const now = new Date();
    const claim = await this.artifactModel.updateOne(
      { ...condition, ...unpurged },
      // `$min` keeps an earlier deletion time and sets a missing one.
      { $set: { purgeStartedAt: now }, $min: { deletedAt: now } },
      { timestamps: false },
    );
    if (claim.matchedCount !== 1) return null;

    await this.objects.deleteArtifactObjects(artifactId);

    const before = await this.artifactModel
      .findOneAndUpdate(
        unpurged,
        {
          $set: {
            purgedAt: now,
            'versions.$[stored].contentDeletedAt': now,
            'versions.$[stored].objectsDeletedAt': now,
            'versions.$[stored].freePendingAt': now,
          },
          $unset: {
            'versions.$[stored].content': '',
            'versions.$[stored].storedObjects': '',
          },
        },
        {
          arrayFilters: [
            {
              'stored.status': VersionStatus.READY,
              'stored.contentDeletedAt': { $exists: false },
            },
          ],
          returnDocument: 'before',
          timestamps: false,
        },
      )
      .lean();
    if (!before) return null;

    // The versions the update tombstoned. An older tombstone may still have a
    // size too, while its own free is pending; that free is not this one.
    const bytes = sumSizes(
      before.versions
        .filter(
          (version) =>
            version.status === VersionStatus.READY && !version.contentDeletedAt,
        )
        .map((version) => ({ sizeBytes: version.sizeBytes ?? 0 })),
    );
    const owner = before.user as Types.ObjectId;
    await this.release(owner.toString(), artifactId, bytes, now);
    return bytes;
  }

  /**
   * Best-effort: the purge stands, and a free left pending is finished by the
   * nightly reconcile job.
   */
  private async release(
    userId: string,
    artifactId: Types.ObjectId,
    bytes: number,
    pendingAt: Date,
  ): Promise<void> {
    try {
      await this.storage.add(userId, -bytes);
      await this.storage.clearPendingFree(artifactId, pendingAt);
    } catch (error: unknown) {
      this.logger.error(
        `storage.free_failed artifact=${artifactId.toString()} bytes=${bytes}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
}
