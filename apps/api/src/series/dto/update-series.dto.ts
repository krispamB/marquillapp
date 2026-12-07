import {
  IsSeriesBrief,
  IsSeriesName,
  Omittable,
} from './series-text.decorators';

export class UpdateSeriesDto {
  @Omittable()
  @IsSeriesName()
  name?: string;

  /** An empty brief clears it. */
  @Omittable()
  @IsSeriesBrief()
  brief?: string;
}
