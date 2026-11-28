import { Inject, Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
// The schema file, not the barrel; see storage.service.ts.
import { Artifact } from '../database/schemas/artifact.schema';
import { artifactObjectPrefix, versionObjectPrefix } from './object-keys';

/**
 * The two object-store calls reclaiming space needs. `StorageModule` binds it
 * to the S3 client.
 */
export interface ObjectBucket {
  listFiles(prefix: string): Promise<string[]>;
  deleteFiles(keys: string[]): Promise<void>;
}

export const OBJECT_BUCKET = Symbol('OBJECT_BUCKET');

/**
 * Deletes the stored objects of Artifacts and their versions. It never touches
 * the storage counter: callers subtract what they stop counting.
 */
@Injectable()
export class ArtifactObjectsService {
  private readonly logger = new Logger(ArtifactObjectsService.name);

  constructor(
    @InjectModel(Artifact.name)
    private readonly artifactModel: Model<Artifact>,
    @Inject(OBJECT_BUCKET) private readonly bucket: ObjectBucket,
  ) {}

  /**
   * Deletes everything one version stored: the recorded keys, plus whatever
   * else sits under its prefix (an upload that was never recorded). Only for a
   * version that holds no content any more (`FAILED`, or content-deleted); it
   * is stamped `objectsDeletedAt` once the objects are gone.
   *
   * Best-effort: a failure is logged and leaves the stamp off, so the daily
   * storage maintenance job tries again. Returns whether it succeeded.
   */
  async deleteVersionObjects(
    artifactId: Types.ObjectId | string,
    version: number,
    recordedKeys: readonly string[] = [],
  ): Promise<boolean> {
    try {
      const listed = await this.bucket.listFiles(
        versionObjectPrefix(artifactId, version),
      );
      await this.bucket.deleteFiles([...new Set([...recordedKeys, ...listed])]);
      await this.artifactModel.updateOne(
        { _id: artifactId, 'versions.version': version },
        { $set: { 'versions.$.objectsDeletedAt': new Date() } },
        // Reclaiming space is not an edit: the library order stays put.
        { timestamps: false },
      );
      return true;
    } catch (error: unknown) {
      this.logger.error(
        `storage.object_delete_failed artifact=${String(artifactId)} v${version}: ${error instanceof Error ? error.message : String(error)}`,
      );
      return false;
    }
  }

  /** Deletes every object of an Artifact. Throws when the store fails. */
  async deleteArtifactObjects(
    artifactId: Types.ObjectId | string,
  ): Promise<void> {
    const keys = await this.bucket.listFiles(artifactObjectPrefix(artifactId));
    await this.bucket.deleteFiles(keys);
  }
}
