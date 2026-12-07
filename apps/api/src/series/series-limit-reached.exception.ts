import { ConflictException, HttpStatus } from '@nestjs/common';

export const SERIES_LIMIT_REACHED_CODE = 'series.limit_reached';

/**
 * A create past `MAX_SERIES_PER_USER`: HTTP 409 with a stable `code` and a
 * `message` the client can show as written. Every plan has the same limit, so
 * it never mentions upgrading.
 */
export class SeriesLimitReachedException extends ConflictException {
  constructor(limit: number) {
    super({
      statusCode: HttpStatus.CONFLICT,
      code: SERIES_LIMIT_REACHED_CODE,
      limit,
      message: `You have ${limit} Series, the most you can keep. Delete one to start another.`,
    });
  }
}
