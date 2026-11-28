import {
  ArtifactType,
  StoredObject,
  VersionStatus,
} from 'src/database/schemas';
import type { FailureCode } from 'src/workflow/workflow.constants';
import { ArtifactContent } from './schemas';

export { ArtifactDeletedError } from './artifact-deleted.error';

export interface VersionWriteOptions {
  title?: string;
  /**
   * DOCUMENT: the objects the version stored, with their sizes. Promotion
   * records them on the version and counts their total against the owner's
   * storage.
   */
  storedObjects?: StoredObject[];
}

export interface VersionRead {
  type: ArtifactType;
  version: number;
  status: VersionStatus;
}

export interface RefineContext {
  priorContent: ArtifactContent;
  /** The new refinement request: the only change this round makes. */
  feedback: string;
  /**
   * The refinement requests already applied to the base, oldest first: the
   * `refineFeedback` of each READY ancestor reached through `parentVersion`.
   * They explain why the base differs from the brief; they are not re-applied.
   */
  earlierFeedback: string[];
  /** True when the base itself was edited by hand (`editedAt` is set). */
  handEdited: boolean;
}

/**
 * What `failVersion` did. `NOT_GENERATING` covers a replayed failure and a
 * version that a promotion already made READY: neither is overwritten.
 */
export type FailVersionOutcome =
  | 'FAILED'
  | 'NOT_GENERATING'
  | 'ARTIFACT_DELETED';

// Narrow role interface consumed by the workflow engine's StepContext (#110):
// steps depend on this, not on the full ArtifactService surface.
export interface ArtifactWriter {
  /**
   * Promotes a `GENERATING` Attempt to `READY` and makes it the Current Version
   * in one conditional write. `content` is the complete version content, a
   * DOCUMENT's Document Version included. Idempotent: a replay that finds the
   * version already `READY` succeeds without writing (for a DOCUMENT, only with
   * the same `sourceSha256`).
   */
  promoteVersion(
    artifactId: string,
    version: number,
    content: ArtifactContent,
    options?: VersionWriteOptions,
  ): Promise<void>;
  readVersion(artifactId: string, version: number): Promise<VersionRead>;
  readRefineInput(artifactId: string, version: number): Promise<RefineContext>;
  // Called only by the engine's terminal-failure handler (#110). A failed
  // Attempt stays in the history as content-less record of what went wrong;
  // it is never resumed.
  failVersion(
    artifactId: string,
    version: number,
    failureCode: FailureCode,
    failureReason: string,
  ): Promise<FailVersionOutcome>;
  /**
   * Deletes whatever a `FAILED` Attempt had stored. Those objects were never
   * counted, so storage is untouched. Does nothing for a version in any other
   * state, and never throws.
   */
  discardFailedAttempt(artifactId: string, version: number): Promise<void>;
}
