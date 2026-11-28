import { Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
// The schema file, not the barrel, which most specs mock.
import {
  Artifact,
  ArtifactType,
  VersionStatus,
} from '../database/schemas/artifact.schema';
import { sumSizes } from '../storage/stored-size';
import {
  purgeDueAt,
  readTrashRetentionDays,
  trashCutoff,
} from '../storage/trash-retention';

export interface TrashItem {
  id: string;
  title?: string;
  type: ArtifactType;
  /** The stored bytes the purge frees; 0 for `POST` and `POLL`. */
  bytes: number;
  deletedAt: Date;
  purgeAt: Date;
}

/**
 * Trash (docs/api/storage.md): the deleted Artifacts still inside the restore
 * window. One past it is neither listed nor restorable, whether or not the
 * daily purge has reached it yet.
 */
@Injectable()
export class TrashService {
  private readonly retentionDays: number;

  constructor(
    @InjectModel(Artifact.name) private readonly artifactModel: Model<Artifact>,
    config: ConfigService,
  ) {
    this.retentionDays = readTrashRetentionDays(config);
  }

  /** Newest-deleted first. */
  async list(userId: string): Promise<TrashItem[]> {
    const artifacts = await this.artifactModel
      .find(this.restorable(userId), {
        title: 1,
        type: 1,
        deletedAt: 1,
        'versions.status': 1,
        'versions.sizeBytes': 1,
        'versions.contentDeletedAt': 1,
      })
      .sort({ deletedAt: -1, _id: -1 })
      .lean();

    return artifacts.map((artifact) => {
      const deletedAt = artifact.deletedAt!;
      const stored = (artifact.versions ?? []).filter(
        (version) =>
          version.status === VersionStatus.READY && !version.contentDeletedAt,
      );
      return {
        id: artifact._id.toString(),
        ...(artifact.title !== undefined ? { title: artifact.title } : {}),
        type: artifact.type,
        bytes: sumSizes(
          stored.map((version) => ({ sizeBytes: version.sizeBytes ?? 0 })),
        ),
        deletedAt,
        purgeAt: purgeDueAt(deletedAt, this.retentionDays),
      };
    });
  }

  /**
   * One conditional update, so it cannot restore an Artifact the purge has
   * claimed.
   */
  async restore(
    userId: string,
    artifactId: string,
  ): Promise<{ id: string; restoredAt: Date }> {
    const notInTrash = () =>
      new NotFoundException(`Artifact ${artifactId} is not in Trash`);
    if (!Types.ObjectId.isValid(artifactId)) throw notInTrash();

    const result = await this.artifactModel.updateOne(
      { ...this.restorable(userId), _id: new Types.ObjectId(artifactId) },
      { $unset: { deletedAt: '' } },
    );
    if (result.matchedCount !== 1) throw notInTrash();
    return { id: artifactId, restoredAt: new Date() };
  }

  private restorable(userId: string) {
    return {
      user: new Types.ObjectId(userId),
      deletedAt: { $gt: trashCutoff(new Date(), this.retentionDays) },
      purgeStartedAt: { $exists: false },
    };
  }
}
