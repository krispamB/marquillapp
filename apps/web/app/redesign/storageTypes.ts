import type { ArtifactType } from "./artifactTypes";

export type StorageArtifactRow = {
  id: string;
  title: string;
  type: ArtifactType;
  bytes: number;
  versionCount: number;
  deletableVersionCount: number;
};

export type StorageSummary = {
  usedBytes: number;
  limitBytes: number;
  trashBytes: number;
  overQuota: boolean;
  artifacts: StorageArtifactRow[];
};

export type StorageResponse = {
  statusCode?: number;
  message?: string;
  data?: StorageSummary;
};

export type TrashArtifactRow = {
  id: string;
  title: string;
  type: ArtifactType;
  bytes: number;
  deletedAt: string;
  purgeAt: string;
};

export type TrashListResponse = {
  statusCode?: number;
  message?: string;
  data?: TrashArtifactRow[];
};

export type RestoreArtifactResponse = {
  statusCode?: number;
  message?: string;
  data?: {
    id: string;
    restoredAt: string;
  };
};

export type DeleteArtifactVersionResponse = {
  statusCode?: number;
  message?: string;
  data?: {
    artifactId: string;
    version: number;
    freedBytes: number;
  };
};