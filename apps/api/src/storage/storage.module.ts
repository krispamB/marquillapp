import { Module } from '@nestjs/common';
import { StorageService } from './storage.service';

// The StorageUsage and Artifact models are registered globally by
// DatabaseModule, so this module imports nothing. Keep it that way:
// FeatureGatingModule and ArtifactModule both import it.
@Module({
  providers: [StorageService],
  exports: [StorageService],
})
export class StorageModule {}
