import { Module } from '@nestjs/common';
import { WorkflowModule } from '../workflow/workflow.module';
import { SeriesEntriesService } from './series-entries.service';
import { SeriesMemoryService } from './series-memory.service';
import { SeriesController } from './series.controller';
import { SeriesMemorySweepService } from './series-memory-sweep.service';
import { SeriesMembershipService } from './series-membership.service';
import { SeriesUpcomingService } from './series-upcoming.service';
import { SeriesService } from './series.service';

// The models are registered globally by DatabaseModule. ArtifactModule imports
// this module, so it must not import that one.
@Module({
  imports: [WorkflowModule],
  controllers: [SeriesController],
  providers: [
    SeriesService,
    SeriesMembershipService,
    SeriesUpcomingService,
    SeriesEntriesService,
    SeriesMemoryService,
    SeriesMemorySweepService,
  ],
  exports: [
    SeriesService,
    SeriesMembershipService,
    SeriesMemoryService,
    SeriesMemorySweepService,
  ],
})
export class SeriesModule {}
