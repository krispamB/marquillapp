import { Module } from '@nestjs/common';
import { WorkflowQueue } from './workflow.queue';
import { MemoryEntryQueue } from './memory-entry.queue';
import { ScheduleQueue } from './schedule.queue';
import { LinkedinAvatarRefreshQueue } from './linkedin-avatar-refresh.queue';
import { EmailQueue } from './email.queue';
import { MediaUploadQueue } from './media-upload.queue';
import { StorageMaintenanceQueue } from './storage-maintenance.queue';
import { BillingMaintenanceQueue } from './billing-maintenance.queue';
import { SeriesMaintenanceQueue } from './series-maintenance.queue';
import { InflightRunLimiter } from './inflight-run-limiter';

// Queue producers only. Run persistence lives in `WorkflowRunModule`: this
// module is imported broadly (the Clerk auth graph pulls it in for EmailQueue),
// and a Mongoose-backed provider here would widen every consumer's graph.
@Module({
  providers: [
    WorkflowQueue,
    ScheduleQueue,
    MemoryEntryQueue,
    LinkedinAvatarRefreshQueue,
    EmailQueue,
    MediaUploadQueue,
    StorageMaintenanceQueue,
    BillingMaintenanceQueue,
    SeriesMaintenanceQueue,
    InflightRunLimiter,
  ],
  exports: [
    WorkflowQueue,
    ScheduleQueue,
    MemoryEntryQueue,
    LinkedinAvatarRefreshQueue,
    EmailQueue,
    MediaUploadQueue,
    StorageMaintenanceQueue,
    BillingMaintenanceQueue,
    SeriesMaintenanceQueue,
    InflightRunLimiter,
  ],
})
export class WorkflowModule {}
