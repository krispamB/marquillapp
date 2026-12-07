import { Module } from '@nestjs/common';
import { SeriesController } from './series.controller';
import { SeriesMembershipService } from './series-membership.service';
import { SeriesUpcomingService } from './series-upcoming.service';
import { SeriesService } from './series.service';

// The models are registered globally by DatabaseModule. ArtifactModule imports
// this module, so it must not import that one.
@Module({
  controllers: [SeriesController],
  providers: [SeriesService, SeriesMembershipService, SeriesUpcomingService],
  exports: [SeriesService, SeriesMembershipService],
})
export class SeriesModule {}
