import { HttpException, HttpStatus } from '@nestjs/common';

export const VERSION_PROTECTED_CODE = 'storage.version_protected';
export const VERSION_DELETED_CODE = 'storage.version_deleted';

export type VersionProtectionReason = 'current' | 'post' | 'generating';

const PROTECTION_MESSAGES: Record<VersionProtectionReason, string> = {
  current: "This is the current version, so it can't be deleted.",
  post: "A scheduled or published post uses this version, so it can't be deleted.",
  generating: "This version is still generating, so it can't be deleted.",
};

/** A version delete the rules forbid (docs/api/storage.md). */
export class VersionProtectedException extends HttpException {
  constructor(reason: VersionProtectionReason) {
    super(
      {
        statusCode: HttpStatus.CONFLICT,
        code: VERSION_PROTECTED_CODE,
        reason,
        message: PROTECTION_MESSAGES[reason],
      },
      HttpStatus.CONFLICT,
    );
  }
}

export const VERSION_DELETED_MESSAGE =
  "This version's content was deleted, so it can't be posted. Choose another version.";

/** A Post asked to pin, schedule or publish a version whose content is gone. */
export class VersionContentDeletedException extends HttpException {
  constructor() {
    super(
      {
        statusCode: HttpStatus.CONFLICT,
        code: VERSION_DELETED_CODE,
        message: VERSION_DELETED_MESSAGE,
      },
      HttpStatus.CONFLICT,
    );
  }
}
