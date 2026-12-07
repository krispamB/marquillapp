import { ConflictException, HttpStatus } from '@nestjs/common';

export const SERIES_PASTED_LIMIT_REACHED_CODE = 'series.pasted_limit_reached';

/**
 * A paste past `MAX_PASTED_POSTS_PER_SERIES`: HTTP 409 with a stable `code`
 * and a `message` the client can show as written. Every plan has the same
 * limit, so it never mentions upgrading.
 */
export class SeriesPastedLimitReachedException extends ConflictException {
  constructor(limit: number) {
    super({
      statusCode: HttpStatus.CONFLICT,
      code: SERIES_PASTED_LIMIT_REACHED_CODE,
      limit,
      message: `This Series has ${limit} posts from elsewhere, the most it can keep. Delete one to add another.`,
    });
  }
}
