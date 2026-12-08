import { Type } from 'class-transformer';
import { IsInt, IsOptional, Min } from 'class-validator';

export class SeriesPageQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;
}
