import { Module } from '@nestjs/common';
import { deleteFiles, headFile, listFiles } from '../s3';
import {
  ArtifactObjectsService,
  OBJECT_BUCKET,
  type ObjectBucket,
} from './artifact-objects.service';
import { ArtifactPurgeService } from './artifact-purge.service';
import {
  STORED_OBJECT_SIZER,
  StorageService,
  type StoredObjectSizer,
} from './storage.service';

/** Measures an object with a `HeadObject`. */
export const headObjectSizer: StoredObjectSizer = {
  sizeOf: async (key) => (await headFile(key))?.sizeBytes ?? null,
};

export const s3ObjectBucket: ObjectBucket = { listFiles, deleteFiles };

// The StorageUsage and Artifact models are registered globally by
// DatabaseModule, so this module imports nothing. Keep it that way:
// FeatureGatingModule and ArtifactModule both import it.
@Module({
  providers: [
    StorageService,
    { provide: STORED_OBJECT_SIZER, useValue: headObjectSizer },
    ArtifactObjectsService,
    { provide: OBJECT_BUCKET, useValue: s3ObjectBucket },
    ArtifactPurgeService,
  ],
  exports: [StorageService, ArtifactObjectsService, ArtifactPurgeService],
})
export class StorageModule {}
