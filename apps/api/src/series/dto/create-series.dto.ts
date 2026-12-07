import {
  IsSeriesBrief,
  IsSeriesName,
  Omittable,
} from './series-text.decorators';

export class CreateSeriesDto {
  @IsSeriesName()
  name: string;

  @Omittable()
  @IsSeriesBrief()
  brief?: string;
}
