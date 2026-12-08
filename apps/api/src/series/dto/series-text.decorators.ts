import { applyDecorators } from '@nestjs/common';
import { Transform } from 'class-transformer';
import { IsNotEmpty, IsString, MaxLength, ValidateIf } from 'class-validator';
import {
  HOW_IT_WAS_TOLD_MAX_LENGTH,
  PASTED_TEXT_MAX_LENGTH,
  SERIES_BRIEF_MAX_LENGTH,
  SERIES_NAME_MAX_LENGTH,
  WHAT_IT_SAID_MAX_LENGTH,
} from '../series.constants';

export const Trim = () =>
  Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  );

/** Skips validation only for an omitted field, so `null` is still refused. */
export const Omittable = () =>
  ValidateIf((_object: object, value: unknown) => value !== undefined);

/** A Series name: trimmed, then 1 to 100 characters. */
export const IsSeriesName = () =>
  applyDecorators(
    Trim(),
    IsString(),
    IsNotEmpty(),
    MaxLength(SERIES_NAME_MAX_LENGTH),
  );

/** A Series brief: trimmed, then at most 1,000 characters. Empty means none. */
export const IsSeriesBrief = () =>
  applyDecorators(Trim(), IsString(), MaxLength(SERIES_BRIEF_MAX_LENGTH));

/** What a post said: trimmed, then 1 to 600 characters. */
export const IsWhatItSaid = () =>
  applyDecorators(
    Trim(),
    IsString(),
    IsNotEmpty(),
    MaxLength(WHAT_IT_SAID_MAX_LENGTH),
  );

/** How a post was told: trimmed, then at most 400 characters. Empty means none. */
export const IsHowItWasTold = () =>
  applyDecorators(Trim(), IsString(), MaxLength(HOW_IT_WAS_TOLD_MAX_LENGTH));

/** A pasted post: trimmed, then 1 to 3,000 characters. */
export const IsPastedText = () =>
  applyDecorators(
    Trim(),
    IsString(),
    IsNotEmpty(),
    MaxLength(PASTED_TEXT_MAX_LENGTH),
  );
