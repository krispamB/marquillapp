import type { ArtifactType } from '../../database/schemas/artifact.schema';

/** One Artifact's row in `GET /storage` (docs/api/storage.md). */
export interface StorageArtifactUsageDto {
  id: string;
  title?: string;
  type: ArtifactType;
  /** The bytes its versions store. */
  bytes: number;
  /** Versions that still have stored objects. */
  versionCount: number;
  /**
   * Of those, the ones a version delete would accept: not the Current
   * Version, and not used by a `SCHEDULED` or `PUBLISHED` Post.
   */
  deletableVersionCount: number;
}

/** `GET /storage`'s `data` (docs/api/storage.md). */
export interface StorageOverviewDto {
  /** Everything stored, `trashBytes` included. */
  usedBytes: number;
  /** The plan's allowance; `-1` is unlimited. */
  limitBytes: number;
  /** What Artifacts in Trash store until they are purged. */
  trashBytes: number;
  /** `usedBytes >= limitBytes`; never true while unlimited. */
  overQuota: boolean;
  /** Live Artifacts that store anything, largest first, at most 100. */
  artifacts: StorageArtifactUsageDto[];
}
