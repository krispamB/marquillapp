# Series API

Base path: `/api/v1`. All endpoints require authentication and are owner-scoped: another user's Series is a `404`, the same as one that does not exist. Design: [series-spec.md](../series-spec.md).

A Series is a named run of Artifacts with an optional brief. An Artifact of any type is in at most one. Put one in with `seriesId` on [`POST /artifacts`](./artifacts.md#post-artifacts), and add, move or take one out later with [`PUT /artifacts/:id/series`](./artifacts.md#put-artifactsidseries).

Publishing an Artifact in a Series adds a Memory Entry. Adding an already published Artifact also adds an entry. A cross-post adds a publication to the same entry. Deleting one of several published Posts removes only that publication; [deleting the last one](./posts.md#delete-postsid) deletes the entry. Deleting the Artifact keeps the entry, which can still be edited or deleted, but not moved or taken out. The user can also paste in a post published outside Marquill, which gets an entry of its own. The user can edit an entry's text or delete it. A deleted entry stays deleted when its Artifact is published again; moving the Artifact to another Series, or taking it out and adding it back, writes a new entry.

Mark reads the Series when he generates or refines an Artifact in it: the name, the brief, and the newest 50 `WRITTEN` entries other than the Artifact's own. He reads the Series the Artifact is in when the run starts, so a move or a delete before then counts. Research does not use it. The extra prompt tokens are part of the run's credits.

| Limit           | Value                              |
| --------------- | ---------------------------------- |
| Series per user | 50, the same on every plan         |
| `name`          | required, 1 to 100 characters      |
| `brief`         | optional, at most 1,000 characters |
| Pasted posts    | 50 per Series, each at most 3,000 characters |

Text is trimmed before it is measured. Names need not be unique.

```ts
type SeriesSummary = {
  id: string;
  name: string;
  postCount: number; // rows in the published timeline
  lastPublishedAt?: string; // absent when nothing is published
  failedCount: number; // Memory Entries Mark could not write
};

type Series = {
  id: string;
  name: string;
  brief?: string; // absent when there is none, never empty
  entryCount: number; // Memory Entries other than DELETED markers
  pastedCount: number; // those pasted in by the user
  reads: { read: number; skipped: number; scheduled: number };
};
```

`reads.read` counts `WRITTEN` entries up to 50. `reads.skipped` counts `WRITING` and `FAILED` entries. `reads.scheduled` counts live Artifacts with a `SCHEDULED` Post and no published Post. `reads` describes a new Artifact's run. A refine of a published Artifact leaves out that Artifact's own entry.

## `GET /series`

Returns all Series owned by the caller, up to 50, sorted newest first by `lastPublishedAt`. A Series without published entries sorts by its creation date.

### Response: `200 OK`

```json
{
  "statusCode": 200,
  "message": "Series retrieved successfully",
  "data": [
    {
      "id": "665f1a7f8f1e2c3d4a5b6c7d",
      "name": "Weekly releases",
      "postCount": 0,
      "failedCount": 0
    }
  ]
}
```

## `POST /series`

```json
{ "name": "Weekly releases", "brief": "For founders who ship every week." }
```

An omitted or blank `brief` is stored as none.

### Response: `201 Created`

```json
{
  "statusCode": 201,
  "message": "Series created successfully",
  "data": {
    "id": "665f1a7f8f1e2c3d4a5b6c7d",
    "name": "Weekly releases",
    "brief": "For founders who ship every week.",
    "entryCount": 0,
    "pastedCount": 0,
    "reads": { "read": 0, "skipped": 0, "scheduled": 0 }
  }
}
```

### Errors

- `400` when the name or brief breaks its limit.
- `409` when the caller already has 50 Series. Show `message` as written; there is no plan with a higher limit.

```json
{
  "statusCode": 409,
  "code": "series.limit_reached",
  "limit": 50,
  "message": "You have 50 Series, the most you can keep. Delete one to start another."
}
```

## `GET /series/:id`

`200 OK` with a `Series` in `data`.

## `GET /series/:id/entries?page=`

Returns the published timeline in `data`, newest `publishedAt` first, breaking ties by entry ID descending. Pages contain 20 entries. `page` is optional and one-based. The response includes `page` and `pages`. An empty timeline has `pages: 0`.

```ts
type MemoryEntry = {
  id: string;
  status: 'WRITING' | 'FAILED' | 'WRITTEN' | 'DELETED';
  publishedAt: string;
  whatItSaid?: string;
  howItWasTold?: string;
  canRetry: boolean;
  artifact?: { id: string; type: ArtifactType; title?: string; deleted: boolean };
  publications: { postId: string; accountName: string; publishedAt: string; url?: string }[];
  pasted?: { link?: string }; // present only for a pasted post
};
```

- `ArtifactType` is `POST`, `POLL`, or `DOCUMENT`. `publishedAt` is an ISO timestamp. It uses the earliest published Post for the Artifact.
- `publications` contains the Artifact's published Posts, earliest first, with a LinkedIn URL when available. If the account name is unavailable, it reads `LinkedIn account`.
- A `DELETED` marker appears only while the Artifact is live and has a published Post. A regular entry can remain in the timeline after its Artifact is deleted, with `artifact.deleted: true`.
- `whatItSaid` and `howItWasTold` are limited to 600 and 400 characters. A failed entry can show `canRetry: true` while its pinned source is available. If the Post it was to be written from is deleted and another published Post remains, it is written from that one.

## `POST /series/:id/entries`

Pastes in a post published outside Marquill, and queues Mark to write its entry. Paste one post per request.

```json
{
  "text": "We shipped team billing in v2...",
  "publishedOn": "2026-01-12",
  "link": "https://www.linkedin.com/posts/..."
}
```

| Field         | Rules |
| ------------- | ----- |
| `text`        | required; trimmed, then 1 to 3,000 characters |
| `publishedOn` | required; a real date as `YYYY-MM-DD`, from 2003-01-01 and not in the future in UTC+14, the time zone furthest ahead |
| `link`        | optional; an `https` address on `linkedin.com` or a subdomain, at most 1,000 characters, with no credentials or port. An empty value means none |

`null` is refused for every field. The entry's `publishedAt` is `publishedOn` at midnight UTC, so format pasted dates in UTC. The link is returned normalised, for example with a lower-case host.

`201 Created` with the `WRITING` `MemoryEntry` in `data`. Poll it with `GET /series/:id/entries/:entryId`. This route accepts up to 60 requests per hour per user.

- A pasted entry has no `artifact` and no `publications`; it has `pasted`, with the link when there is one. It can't be moved to another Series.
- The pasted text is never returned. It is kept until the entry is written, by Mark or by hand, and while the write has failed, so `canRetry` and Try again work as for any entry.
- Every pasted entry counts toward the limit, whatever its status. Deleting one frees its place.

### Errors

- `400` when a field breaks its rules.
- `404` when the Series does not belong to the caller.
- `409` when the Series already has 50 pasted posts. Show `message` as written; there is no plan with a higher limit.

```json
{
  "statusCode": 409,
  "code": "series.pasted_limit_reached",
  "limit": 50,
  "message": "This Series has 50 posts from elsewhere, the most it can keep. Delete one to add another."
}
```

## `GET /series/:id/entries/:entryId`

Returns `200 OK` with one `MemoryEntry` in `data`. Use this route to poll a `WRITING` entry. An entry outside the caller's Series or hidden from the timeline returns `404`.

## `POST /series/:id/entries/:entryId/retry`

Queues a fresh write for a failed entry and returns `202 Accepted` with the `WRITING` entry in `data`. This route accepts up to 30 requests per hour per user.

- `404` when the Series or entry does not belong to the caller.
- `409 series.entry_not_failed` when the entry is no longer eligible for retry.
- `409 series.source_unavailable` when the source can no longer be read, including when its Candidate Source was removed.

## `PATCH /series/:id/entries/:entryId`

Writes the entry's text by hand.

```json
{ "whatItSaid": "Version 2 shipped with team billing.", "howItWasTold": "" }
```

| Field          | Rules                                                     |
| -------------- | --------------------------------------------------------- |
| `whatItSaid`   | 1 to 600 characters; omit it only if the entry has it     |
| `howItWasTold` | at most 400 characters; an empty value clears it          |

Text is trimmed before it is measured. `null` is refused for both fields. Send only the fields you are changing.

- Works on `WRITING`, `FAILED` and `WRITTEN` entries, and makes the entry `WRITTEN`. A pasted entry's text is dropped once it is written.
- Wins over a write in progress: the job saves nothing once the user has written the entry. If the job finishes first, the edit is applied to its result.
- An empty body changes nothing, the status included, and returns the entry as it is.

`200 OK` with the updated `MemoryEntry` in `data`.

### Errors

- `400` when a field breaks its limit or is `null`.
- `400 series.what_it_said_required` when the result would have no `whatItSaid`: a `WRITING` or `FAILED` entry written with only `howItWasTold`.
- `404` when the Series or entry does not belong to the caller, or the entry is a `DELETED` marker.

## `DELETE /series/:id/entries/:entryId`

Deletes the entry, and Mark stops reading it. Its Post and Artifact are untouched.

- An Artifact's entry becomes a `DELETED` marker with no text, so publishing the Artifact again does not bring it back.
- A pasted entry is removed outright.
- Wins over a write in progress: the job saves nothing afterwards.

`200 OK` with `{ "id": "<entryId>" }` in `data`. `404` when the Series or entry does not belong to the caller, or the entry is already deleted.

## `GET /series/:id/upcoming`

What is still to come in the Series: its live Artifacts with no published Post. Scheduled ones come first, by date, then drafts, oldest first. 20 per page; `page` is optional and one-based.

```ts
type UpcomingArtifact = {
  id: string;
  type: 'POST' | 'POLL' | 'DOCUMENT';
  title?: string; // absent until its first version is ready
  status: 'GENERATING' | 'READY' | 'FAILED'; // derived, as in GET /artifacts
  scheduledAt?: string; // its earliest SCHEDULED Post; absent for a draft
  createdAt: string;
};
```

### Response: `200 OK`

```json
{
  "statusCode": 200,
  "message": "Upcoming artifacts retrieved successfully",
  "data": [
    {
      "id": "665f1a7f8f1e2c3d4a5b6c7d",
      "type": "POST",
      "title": "Deployment safety",
      "status": "READY",
      "scheduledAt": "2026-12-14T09:00:00.000Z",
      "createdAt": "2026-12-07T10:20:30.000Z"
    }
  ],
  "page": 1,
  "pages": 1
}
```

`pages` is `0` when nothing is upcoming.

## `PATCH /series/:id`

```json
{ "name": "Releases", "brief": "" }
```

Send only the fields you are changing. A blank `brief` clears it. `null` is refused for both fields.

`200 OK` with the updated `Series` in `data`. `400` when the name or brief breaks its limit.

## `DELETE /series/:id`

Permanently deletes the Series and its Memory Entries. It clears membership from its Artifacts, including those in Trash, and preserves their content, Posts, and `updatedAt`.

### Response: `200 OK`

```json
{
  "statusCode": 200,
  "message": "Series deleted successfully",
  "data": { "id": "665f1a7f8f1e2c3d4a5b6c7d" }
}
```
