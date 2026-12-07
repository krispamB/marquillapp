# Series API

Base path: `/api/v1`. All endpoints require authentication and are owner-scoped: another user's Series is a `404`, the same as one that does not exist. Design: [series-spec.md](../series-spec.md).

A Series is a named run of Artifacts with an optional brief. An Artifact of any type is in at most one. Put one in with `seriesId` on [`POST /artifacts`](./artifacts.md#post-artifacts), and add, move or take one out later with [`PUT /artifacts/:id/series`](./artifacts.md#put-artifactsidseries).

Publishing leaves no Memory Entries yet, so every count below except `reads.scheduled` is `0` and `lastPublishedAt` is absent.

| Limit           | Value                              |
| --------------- | ---------------------------------- |
| Series per user | 50, the same on every plan         |
| `name`          | required, 1 to 100 characters      |
| `brief`         | optional, at most 1,000 characters |

Text is trimmed before it is measured. Names need not be unique.

```ts
type SeriesSummary = {
  id: string;
  name: string;
  postCount: number;
  lastPublishedAt?: string; // absent when nothing is published
  failedCount: number; // Memory Entries Mark could not write
};

type Series = {
  id: string;
  name: string;
  brief?: string; // absent when there is none, never empty
  entryCount: number; // Memory Entries
  pastedCount: number; // those pasted in by the user
  reads: { read: number; skipped: number; scheduled: number };
};
```

`reads` is what Mark reads for the next Artifact in the Series: the entries he reads, the ones he skips because they have no text, and the scheduled Artifacts that are not included yet: live, with a `SCHEDULED` Post and no published one.

## `GET /series`

Every Series the caller has, newest first. There are at most 50, so the list is not paged.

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

Deletes the Series permanently; it does not go to Trash. Its Artifacts and Posts stay. The Artifacts, including those in Trash, are then in no Series, and their `updatedAt` does not change.

### Response: `200 OK`

```json
{
  "statusCode": 200,
  "message": "Series deleted successfully",
  "data": { "id": "665f1a7f8f1e2c3d4a5b6c7d" }
}
```
