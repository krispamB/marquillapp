import { API_BASE, readApi } from "./api";
import type {
  DeleteArtifactVersionResponse,
  RestoreArtifactResponse,
  StorageResponse,
  StorageSummary,
  TrashListResponse,
} from "./storageTypes";

export async function fetchStorageSummary(): Promise<StorageSummary> {
  const response = await readApi<StorageResponse>(`${API_BASE}/storage`);
  if (!response?.data) {
    throw new Error("Storage usage could not be loaded.");
  }
  return response.data;
}

export async function fetchTrashArtifacts() {
  const response = await readApi<TrashListResponse>(`${API_BASE}/artifacts/trash`);
  return Array.isArray(response?.data) ? response.data : [];
}

export async function restoreTrashArtifact(artifactId: string) {
  return readApi<RestoreArtifactResponse>(
    `${API_BASE}/artifacts/${encodeURIComponent(artifactId)}/restore`,
    { method: "POST" },
  );
}

export async function deleteArtifactVersion(artifactId: string, version: number) {
  return readApi<DeleteArtifactVersionResponse>(
    `${API_BASE}/artifacts/${encodeURIComponent(artifactId)}/versions/${version}`,
    { method: "DELETE" },
  );
}