import { IsNotEmpty, IsString, ValidateIf } from 'class-validator';

export class SetArtifactSeriesDto {
  /** `null` takes the Artifact out of its Series; an omitted id is refused. */
  @ValidateIf((_object: object, value: unknown) => value !== null)
  @IsString()
  @IsNotEmpty()
  seriesId: string | null;
}
