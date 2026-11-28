# Storage API

Base path: `/api/v1`. All endpoints require authentication and are owner-scoped. Design: [docs/storage-quotas.md](../../../../docs/storage-quotas.md).

Each plan has a storage allowance, `limits.storage_bytes` on the tier (`-1` is unlimited). A `DOCUMENT` Artifact's versions store objects (PDF, HTML, cover image), and those bytes count against the allowance until they are purged. That includes Artifacts in Trash. `POST` and `POLL` Artifacts store nothing.

All sizes are integers in bytes. Clients format them in binary units: 1 MB = 1,048,576 bytes.

## `GET /storage`

The caller's usage, allowance and per-Artifact breakdown.

### Response: `200 OK`

```json
{
  "statusCode": 200,
  "message": "Storage retrieved successfully",
  "data": {
    "usedBytes": 18874368,
    "limitBytes": 52428800,
    "trashBytes": 2097152,
    "overQuota": false,
    "artifacts": [
      {
        "id": "665f1a7f8f1e2c3d4a5b6c7d",
        "title": "Q3 hiring one-pager",
        "type": "DOCUMENT",
        "bytes": 9437184,
        "versionCount": 4,
        "deletableVersionCount": 2
      }
    ]
  }
}
```

- `usedBytes` includes `trashBytes`. When `limitBytes` is `-1`, the plan is unlimited and `overQuota` is always `false`.
- `overQuota` is `true` when `usedBytes >= limitBytes`. While it is true, `DOCUMENT` launches and document refines are refused (see [Over quota](#over-quota)).
- `artifacts` lists Artifacts that are not deleted and hold more than 0 bytes, largest first, at most 100.
- `versionCount` counts versions that still have stored objects.
- `deletableVersionCount` is how many of those `DELETE /artifacts/:id/versions/:version` would accept: it excludes the Current Version and any version a `SCHEDULED` or `PUBLISHED` Post uses.

## `DELETE /artifacts/:id/versions/:version`

Permanently deletes one version's stored objects. The version stays in the history as a tombstone: `GET /artifacts/:id?includeVersions=true` lists it with `contentDeletedAt`, and reading it returns `content: {}` with `contentDeletedAt`. This can't be undone, and the space is freed immediately.

### Response: `200 OK`

```json
{
  "statusCode": 200,
  "message": "Version deleted successfully",
  "data": {
    "artifactId": "665f1a7f8f1e2c3d4a5b6c7d",
    "version": 2,
    "freedBytes": 2359296
  }
}
```

### Common errors

- `404`: the Artifact doesn't exist, is deleted, or isn't owned by the caller; the version doesn't exist; or its content was already deleted.
- `409` with `code: "storage.version_protected"` and `reason`:
  - `"current"`: the version is the Current Version.
  - `"post"`: a `SCHEDULED` or `PUBLISHED` Post uses it.
  - `"generating"`: the version is an Attempt still `GENERATING`.

  `message` is safe to show.

```json
{
  "statusCode": 409,
  "code": "storage.version_protected",
  "reason": "post",
  "message": "A scheduled or published post uses this version, so it can't be deleted."
}
```

### Posts that use a deleted version

A `DRAFT` or `FAILED` Post may still point at a version that was deleted. Creating or updating a Post with that version, publishing it and scheduling it are refused with:

```json
{
  "statusCode": 409,
  "code": "storage.version_deleted",
  "message": "This version's content was deleted, so it can't be posted. Choose another version."
}
```

A refused publish moves the Post to `FAILED` with `message` as its `failureReason`; a refused create, update or schedule changes nothing. `GET /posts/:id` returns the reference's `version` as the tombstone, with `content: {}` and `contentDeletedAt`.

A version is also protected (`reason: "post"`) while a publish or schedule of a Post that uses it is in progress.

## Trash

`DELETE /artifacts/:id` moves an Artifact to Trash (it sets `deletedAt`, as before). It can be restored for 30 days. After that, a daily job permanently deletes its stored objects and the Artifact no longer appears in Trash. The purge window is `TRASH_RETENTION_DAYS` (default `30`).

An Artifact past the window is neither listed nor restorable, even before the daily job has reached it; its bytes stay in `usedBytes` and `trashBytes` until then. The purge covers `POST` and `POLL` Artifacts too: every version becomes a tombstone (`content: {}` with `contentDeletedAt`), so a Post that used one no longer has its text here. A Post already on LinkedIn is not affected.

### `GET /artifacts/trash`

```json
{
  "statusCode": 200,
  "message": "Trash retrieved successfully",
  "data": [
    {
      "id": "665f1a7f8f1e2c3d4a5b6c7d",
      "title": "Old carousel",
      "type": "DOCUMENT",
      "bytes": 2097152,
      "deletedAt": "2026-11-20T10:25:00.000Z",
      "purgeAt": "2026-12-20T10:25:00.000Z"
    }
  ]
}
```

The list is newest-deleted first. It includes `POST` and `POLL` Artifacts with `bytes: 0`, so they can be restored too.

### `POST /artifacts/:id/restore`

Clears `deletedAt`. Returns `200` with `{ "id", "restoredAt" }`.

- `404`: the Artifact isn't in the caller's Trash, or it has already been purged.

## Over quota

`POST /artifacts` with `type: "DOCUMENT"`, and `POST /artifacts/:id/refine` on a `DOCUMENT`, return the standard feature-gate `403` while the caller is over quota (see [README.md](./README.md); the payload is the whole body). Nothing is created or charged.

```json
{
  "code": "FEATURE_LIMIT_EXCEEDED",
  "feature": "storage_bytes",
  "limit": 52428800,
  "currentUsage": 53477376,
  "tier": { "id": "...", "name": "Free" },
  "upgradeHint": "Your storage is full. Delete old versions or documents, or upgrade for more storage."
}
```

A run that is already going always finishes, even if its version takes the caller past the allowance. Nothing else is gated: reading, downloading, editing commentary, posting, scheduling and deleting all keep working. `POST` and `POLL` generation is never gated by storage.

## Version metadata

In `GET /artifacts/:id?includeVersions=true`, each `READY` `DOCUMENT` version has `sizeBytes`. A version whose content was deleted has `contentDeletedAt` and no `sizeBytes`.
