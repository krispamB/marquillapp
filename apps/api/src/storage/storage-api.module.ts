import { Module } from '@nestjs/common';
import { FeatureGatingModule } from '../feature-gating/feature-gating.module';
import { StorageController } from './storage.controller';
import { StorageModule } from './storage.module';
import { StorageReportService } from './storage-report.service';

// `GET /storage`. Apart from StorageModule because it needs the entitlement
// from FeatureGatingModule, which itself imports StorageModule for the gate.
@Module({
  imports: [StorageModule, FeatureGatingModule],
  controllers: [StorageController],
  providers: [StorageReportService],
})
export class StorageApiModule {}
