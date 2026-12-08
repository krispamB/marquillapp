# Posts API

Base path: `/api/v1/posts`. All endpoints require authentication and are owner-scoped.

A Post is a mutable publishing composition. It pins one exact READY artifact version to one immutable LinkedIn connected account and may carry user-uploaded image or video media. The user previews the completed composition in `DRAFT`, then explicitly publishes or schedules it.

A Post pins `(artifact, version)`. Any `READY` version is pinnable, not only the artifact's Current Version, and a pinned Post **never follows** later refinements: a refinement appends a new version but leaves every existing Post's pinned version unchanged. Moving a Post to the latest version is a client action through `PATCH /posts/:id` with the new `version`.

## Create and edit a draft

### `POST /posts`

Creates a `DRAFT`. It never publishes or schedules.

```json
{
  "title": "Deployment safety launch",
  "artifactId": "665f1a7f8f1e2c3d4a5b6c7d",
  "version": 2,
  "connectedAccount": "665f1a7f8f1e2c3d4a5b6c90"
}
```

| Field | Required | Notes |
|---|---:|---|
| `title` | no | Trimmed, 1–100 characters. Defaults to the artifact title, then to the source prompt truncated to 100 characters. |
| `artifactId` | yes | Owned artifact. |
| `version` | no | Any `READY` version. Defaults to the Current Version (the newest `READY` version). `400` when omitted and the artifact has no Current Version yet. |
| `connectedAccount` | yes | Owned, active LinkedIn account. It cannot be changed later. |

`scheduledAt` is rejected. Use `/schedule` after reviewing the draft.

The `201` response contains the saved Post with `status: "DRAFT"`, one pinned artifact reference, and `media: []`.

### `PATCH /posts/:id`

Partially updates the title and/or selected artifact version on a `DRAFT` or `FAILED` Post.

```json
{ "title": "Safer deployments", "artifactId": "665f1a7f8f1e2c3d4a5b6c7d", "version": 3 }
```

`title`, `artifactId`, and `version` are optional, but at least `title` or `artifactId` must be supplied. `version` is valid only with `artifactId`. An omitted title remains unchanged when replacing the artifact. Titles are trimmed and must contain 1–100 characters.

The replacement artifact must be owned, and the selected `version` must be `READY` with its content (a [deleted version](./storage.md#posts-that-use-a-deleted-version) is a `409`, here and on create). As on create, `version` may be any `READY` version and defaults to the Current Version; omitting it when the artifact has no Current Version is a `400`. Re-selecting the same artifact with its newer `version` is how a client updates a draft after a refinement. A Post with uploaded media can select only a `POST` artifact because LinkedIn cannot combine uploaded media with polls or documents. Editing a `FAILED` Post returns it to `DRAFT` and clears stale failure/schedule fields.

## Uploaded media

Uploaded media is Post-owned composition data, not an Artifact. Supported compositions are up to 20 JPEG/PNG images or one MP4 video. Images and video cannot be mixed, including across separate upload batches. The application cap is 200 MB per file.

```ts
type PostMedia = {
  id: string; // stable UUID used by client routes and polling
  linkedinUrn?: string; // present after successful LinkedIn upload
  type: 'IMAGE' | 'VIDEO';
  title?: string;
  altText?: string;
  status: 'PENDING' | 'UPLOADING' | 'READY' | 'FAILED';
  mimeType?: string;
  sizeBytes?: number;
  pendingExpiresAt?: string;
};
```

### `POST /posts/:id/media/uploads`

Declares files and creates 30-minute direct-to-R2 upload slots. The Post must be editable and select a `POST` artifact.

```json
{
  "files": [
    { "fileName": "photo.jpg", "mimeType": "image/jpeg", "sizeBytes": 1048576 }
  ]
}
```

The `201` response contains `expiresAt` and `uploads[]` entries with stable `mediaId`, `uploadUrl`, and signed `requiredHeaders`. PUT each file directly to its URL using exactly those headers.

### `POST /posts/:id/media/uploads/complete`

Confirms that files reached R2, verifies their declared type/size, changes their status to `UPLOADING`, and enqueues the R2-to-LinkedIn worker.

```json
{ "mediaIds": ["3f1c9a1e-6c9d-4e0f-9d2a-6f7b8c9d0e1f"] }
```

Poll `GET /posts/:id` after the `202` response. A successful worker changes the item to `READY` and writes `linkedinUrn` without changing `id`. Retry exhaustion changes it to `FAILED`.

### `PATCH /posts/:postId/media/:mediaId`

Updates user-controlled metadata on an editable Post.

```json
{ "title": "Launch preview", "altText": "Product dashboard" }
```

`altText` is valid only for images. Identity, type, URN, and status are server-controlled.

### `DELETE /posts/:postId/media/:mediaId`

Removes one media item from an editable Post and returns the remaining array. Pending/in-flight R2 cleanup is best-effort; workers ignore items removed before completion.

### `GET /posts/:postId/media/:mediaId/preview`

Returns the expiring LinkedIn `downloadUrl` and `downloadUrlExpiresAt` for a `READY` image or video. Resolution uses the Post's exact connected account.

The older `GET /posts/linkedin/image/:urn` route remains available for compatibility, but new composer clients should use the Post/media route.

## Publish and schedule actions

### `POST /posts/:id/publish`

Publishes a `DRAFT`, `FAILED`, or `SCHEDULED` Post immediately. After the connected-account preflight succeeds, a pending schedule job is removed. `PUBLISHED` is terminal.

Publishing uses the Post's pinned version, even when a refinement has since produced a newer Current Version. If that version is no longer `READY`, publish returns `409`. If its content was [deleted](./storage.md#posts-that-use-a-deleted-version), publish returns `409` with `code: "storage.version_deleted"` and the Post moves to `FAILED`. For a `DOCUMENT` artifact, the server uploads the pinned version's stored PDF bytes to LinkedIn; it never re-renders the document. LinkedIn shows the document under the artifact's title, or `LinkedIn document` when it has none.

Publishing is blocked with `409` while any media item is `PENDING`, `UPLOADING`, or `FAILED`; failed media must be removed or uploaded again. READY media is composed as one `content.media` object or an ordered `content.multiImage` object.

LinkedIn failures persist `status: "FAILED"` and `failureReason`. The Post may be edited, retried, or scheduled again.

Expired or revoked LinkedIn access returns `409` with `Reconnect connected account to publish posts.` A known local expiry is rejected before a pending schedule is removed or the Post is changed. If LinkedIn returns `401` during an actual publish attempt, the Post moves to `FAILED` with the same reconnect reason.

### `POST /posts/:id/schedule`

Schedules a `DRAFT` or `FAILED` Post, or reschedules a `SCHEDULED` Post.

```json
{ "scheduledAt": "2026-07-16T14:30:00.000Z" }
```

The date must be in the future. The same media-readiness rules as immediate publishing apply. Scheduling pins the Post's selected version, which may be any `READY` version, and returns `409` if that version is no longer `READY`, or `409` with `code: "storage.version_deleted"` if its content was [deleted](./storage.md#posts-that-use-a-deleted-version). Scheduling has no plan limit: any plan can schedule any number of Posts.

Expired LinkedIn access returns `409` with `Reconnect connected account to schedule posts.` before artifact pinning, queue changes, or Post mutation.

### `POST /posts/:id/unschedule`

Removes the schedule job and returns a `SCHEDULED` Post to mutable `DRAFT`. Returns `409` if the worker already owns the active job.

## Read, delete, and metrics

### `GET /posts`

Lists Posts newest first, 20 per page. Query parameters are `connectedAccount`, `status`, `month` (`YYYY-MM`), and one-based `page`. `status` accepts `DRAFT`, `SCHEDULED`, `PUBLISHED`, or `FAILED`. `month` matches the Post's `updatedAt` in the server's time zone, not `scheduledAt`, so a client that places Posts by scheduled day must also read `status=SCHEDULED` without `month`. Unknown query keys are ignored rather than rejected. Filters contain `availableMonths` and `connectedAccountIds`; all statuses count.

Each artifact reference is populated with the metadata needed to label the Post while retaining its pinned version number:

```json
{
  "artifact": {
    "_id": "665f1a7f8f1e2c3d4a5b6c7d",
    "type": "POST",
    "title": "Deployment safety",
    "source": {
      "prompt": "Write a practical LinkedIn post about reducing deployment risk"
    }
  },
  "version": 2
}
```

The Post itself now carries its display `title`. The nested artifact title remains available as artifact metadata and does not change when the Post title is edited.

### `GET /posts/:id`

Returns an owned Post, its `media[]`, its safe connected-account summary, and each artifact reference resolved to the same minimal artifact metadata plus the exact pinned version payload (a [deleted version](./storage.md#posts-that-use-a-deleted-version) has `content: {}` and `contentDeletedAt`). The artifact metadata contains only `_id`, `type`, optional `title`, and `source.prompt`.

`memoryEntryDeletedWithPost` is present when deleting this Post would also delete a [Memory Entry](./series.md): it is the artifact's last published Post, and the artifact has an entry that isn't `DELETED`. Read it before confirming a delete, and say the entry goes too.

```ts
memoryEntryDeletedWithPost?: { seriesId: string; seriesName: string };
```

### `DELETE /posts/:id`

Deletes the Post. Scheduled jobs are removed first. For a published Post, the server also attempts to delete the LinkedIn Post when the account is usable and a `channelPostId` exists.

Deleting the last published Post of an artifact in a Series deletes its Memory Entry, including any text the user edited. While another published Post remains, the entry stays and loses only this Post's account, date and link. A problem with the entry never fails the delete; an hourly job repairs it.

### `GET /posts/comparison`

Accepts `currentMonth` and `previousMonth` (`YYYY-MM`) and compares owned Post records created in those UTC months. All statuses, including `DRAFT`, count.

### `GET /posts/metrics/:connectedAccountId`

Returns `total` and non-empty monthly counts for the most recent six months. All statuses, including `DRAFT`, count.

## Status model

```ts
type PostStatus = 'DRAFT' | 'SCHEDULED' | 'PUBLISHED' | 'FAILED';
```

- `DRAFT`: mutable artifact/media composition awaiting explicit confirmation.
- `SCHEDULED`: immutable composition queued for publication; use `/unschedule` before editing.
- `PUBLISHED`: terminal successful LinkedIn publication.
- `FAILED`: failed attempt; editable, retryable, and schedulable. Any edit returns it to `DRAFT`.

Artifact versions referenced by `SCHEDULED` or `PUBLISHED` Posts cannot be edited in place. Only the Current Version's commentary is ever edited in place (`PATCH /artifacts/:id`), and that is the edit pinning guards against. Unschedule first or create/refine another artifact version.
