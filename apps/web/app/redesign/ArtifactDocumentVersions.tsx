"use client";

import { useState } from "react";
import type { ArtifactVersionSummary } from "./artifactTypes";
import { formatBytes } from "./formatBytes";
import { deleteArtifactVersion } from "./storageRequests";
import { ApiRequestError } from "./api";
import ArtifactVersionDeleteModal from "./ArtifactVersionDeleteModal";

export default function ArtifactDocumentVersions({
  artifactId,
  currentVersion,
  versions,
  onChanged,
}: {
  artifactId: string;
  currentVersion?: number;
  versions: ArtifactVersionSummary[];
  onChanged: () => void;
}) {
  const [pendingVersion, setPendingVersion] = useState<ArtifactVersionSummary | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const sorted = [...versions].sort((left, right) => right.version - left.version);

  async function confirmDelete() {
    if (!pendingVersion) return;
    setIsDeleting(true);
    setDeleteError(null);
    try {
      await deleteArtifactVersion(artifactId, pendingVersion.version);
      setPendingVersion(null);
      onChanged();
    } catch (reason) {
      const message = reason instanceof ApiRequestError
        ? reason.message
        : reason instanceof Error
          ? reason.message
          : "This version could not be deleted.";
      setDeleteError(message);
      // Already deleted elsewhere: refresh so the row drops its Delete button.
      if (reason instanceof ApiRequestError && reason.status === 404) onChanged();
    } finally {
      setIsDeleting(false);
    }
  }

  const storedCount = sorted.filter((version) => typeof version.sizeBytes === "number" && !version.contentDeletedAt).length;

  if (!sorted.length) return null;

  return (
    <section className="mq-card mq-document-versions" id="versions" aria-labelledby="document-versions-title">
      <div className="mq-card-heading">
        <span className="mq-title" id="document-versions-title">Version storage</span>
        <span className="mq-storage-count">{storedCount} {storedCount === 1 ? "version" : "versions"} stored</span>
      </div>
      <p className="mq-studio-refine-note">The Current Version and versions used by a scheduled or published post are kept.</p>
      {sorted.map((version) => {
        const isCurrent = version.version === currentVersion;
        const tombstoned = Boolean(version.contentDeletedAt);
        const sizeLabel = tombstoned
          ? "Content deleted"
          : typeof version.sizeBytes === "number"
            ? formatBytes(version.sizeBytes)
            : version.status === "READY"
              ? "—"
              : null;
        const canDelete = version.status === "READY"
          && !isCurrent
          && !tombstoned
          && typeof version.sizeBytes === "number";

        return (
          <div key={version.version} className="mq-setting-row mq-document-version-row">
            <span className="mq-storage-artifact-copy">
              <strong>
                Version {version.version}
                {isCurrent ? <span className="mq-version-tag">Current</span> : null}
              </strong>
              {sizeLabel ? <small>{sizeLabel}</small> : null}
            </span>
            {canDelete ? (
              <button
                type="button"
                className="mq-secondary-button mq-button-small"
                onClick={() => {
                  setDeleteError(null);
                  setPendingVersion(version);
                }}
              >
                Delete
              </button>
            ) : null}
          </div>
        );
      })}

      <ArtifactVersionDeleteModal
        isOpen={Boolean(pendingVersion)}
        isDeleting={isDeleting}
        version={pendingVersion?.version ?? 0}
        sizeBytes={pendingVersion?.sizeBytes}
        error={deleteError}
        onClose={() => {
          if (isDeleting) return;
          setPendingVersion(null);
          setDeleteError(null);
        }}
        onConfirm={() => void confirmDelete()}
      />
    </section>
  );
}