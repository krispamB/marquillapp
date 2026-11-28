import { Module } from '@nestjs/common';
import { headFile } from '../s3';
import {
  STORED_OBJECT_SIZER,
  StorageService,
  type StoredObjectSizer,
} from './storage.service';

/** Measures an object with a `HeadObject`. */
export const headObjectSizer: StoredObjectSizer = {
  sizeOf: async (key) => (await headFile(key))?.sizeBytes ?? null,
};

// The StorageUsage and Artifact models are registered globally by
// DatabaseModule, so this module imports nothing. Keep it that way:
// FeatureGatingModule and ArtifactModule both import it.
@Module({
  providers: [
    StorageService,
    { provide: STORED_OBJECT_SIZER, useValue: headObjectSizer },
  ],
  exports: [StorageService],
})
export class StorageModule {}
