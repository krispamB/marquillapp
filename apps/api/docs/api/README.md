# Client API handoff

This is the client-facing API surface introduced or reworked by the artifact workflow branch described in [issue #106](https://github.com/krispamB/linkgenserver/issues/111).

The API is versioned under `/api/v1`:

| Area                                | Documentation                  |
| ----------------------------------- | ------------------------------ |
| Artifact library and generation     | [artifacts.md](./artifacts.md) |
| Series                              | [series.md](./series.md)       |
| Generation progress over SSE        | [runs.md](./runs.md)           |
| Design Systems and their previews   | [design-systems.md](./design-systems.md) |
| Binding artifacts to LinkedIn posts | [posts.md](./posts.md)         |
| LinkedIn connected accounts         | [linkedin.md](./linkedin.md)   |
| Paddle checkout and billing         | [payment.md](./payment.md)     |
| User profile and preferences        | [users.md](./users.md)         |
| Storage, Trash and version deletion | [storage.md](./storage.md)     |

## Common conventions

### Authentication

All routes in these documents require the authenticated user. Browser requests should send the Clerk `__session` cookie; server-side callers may send the same Clerk session token as `Authorization: Bearer <token>`. A missing or invalid token returns `401`. The legacy `access_token` cookie is no longer accepted. A Clerk identity with no verified email address gets `403` with `code: "CLERK_EMAIL_UNVERIFIED"`.

For a frontend hosted on a different origin, send credentials:

```ts
fetch(`${API_BASE}/artifacts`, {
  credentials: 'include',
  // ...
});
```

The SSE client must use credentials as well:

```ts
new EventSource(`${API_BASE}/runs/${runId}/events`, {
  withCredentials: true,
});
```

`API_BASE` is the server origin plus `/api/v1`, for example `https://api.example.com/api/v1`.

### Rate limits

Authenticated routes are rate-limited per user and per route. The default is 120 requests per minute. These routes are tighter:

| Route | Limit |
| --- | --- |
| `POST /artifacts`, `POST /artifacts/:id/refine` | 10 per minute |
| `PUT /artifacts/:id/series` | 60 per hour |
| `POST /series/:id/entries` | 60 per hour |
| `POST /series/:id/entries/:entryId/retry` | 30 per hour |
| `POST /auth/linkedin` | 10 per minute |
| `POST /payment/checkout` | 10 per minute |
| `POST /payment/change-plan` | 10 per minute |
| `GET /payment/invoices/:transactionId/pdf` | 20 per minute |
| `POST /feedback/issues` | 10 per hour |

Over the limit, the server returns `429 Too Many Requests` with a `Retry-After` header in seconds. Responses carry `X-RateLimit-Limit`, `X-RateLimit-Remaining`, and `X-RateLimit-Reset`.

Separately from the request rate, `POST /artifacts` and `POST /artifacts/:id/refine` can be refused when the user already has the configured number of runs in progress (`MAX_INFLIGHT_RUNS_PER_USER`; unset or `0` means no cap). That `429` has no `Retry-After` header and a coded body; retry once a run finishes. Nothing is created or charged.

```json
{
  "statusCode": 429,
  "code": "run.too_many_in_flight",
  "limit": 3,
  "message": "You can have 3 runs in progress at once. Wait for one to finish, then try again."
}
```

### IDs and dates

- Mongo IDs are 24-character hexadecimal strings.
- Dates are returned as JSON ISO-8601 strings.
- Pagination is one-based and the page size of the artifact, post and upcoming lists is 20.
- `month` filters use `YYYY-MM`.

### JSON response envelopes

Generation kickoff endpoints return their launch object directly. Library and post endpoints return the existing application envelope:

```ts
type ApiResponse<T> = {
  statusCode: number;
  message: string | unknown;
  data?: T;
  filters?: unknown;
  page?: number;
  pages?: number;
};
```

Validation and domain errors use Nest's normal HTTP error response. The useful fields are `statusCode` and `message`; validation errors may make `message` an array.

Feature limits return HTTP `403`, and the gate's payload is the whole body (there is no `statusCode` or `message` wrapper). `feature` is one of `credits`, `research`, `connected_accounts` or `storage_bytes`. Scheduling posts has no plan limit:

```json
{
  "code": "FEATURE_LIMIT_EXCEEDED",
  "feature": "credits",
  "limit": 1000,
  "currentUsage": 1000,
  "tier": { "id": "...", "name": "..." },
  "upgradeHint": "You have used all your credits for this period. Upgrade for more."
}
```

### Artifact lifecycle

An artifact is account-agnostic until it is posted. A generation or refine request creates a `GENERATING` version and returns a `runId`; the client watches that run and refetches the artifact after `run.completed`. For a live POST or POLL run, `run.completed` carries the promoted `content` (and `title` on an INITIAL run), so the refetch is optional; see [runs.md](./runs.md).

```text
POST /artifacts or POST /artifacts/:id/refine
        │ 202 + runId
        ▼
GET /runs/:runId/events
        │ run.completed
        ▼
GET /artifacts/:id?version=<version>
        │ status READY
        ▼
POST /posts
        │ DRAFT: attach/preview media and confirm composition
        ▼
POST /posts/:id/publish or /schedule
```

## Post composition routes

Post composition uses the current Artifact-backed Post model:

- `POST /posts` creates a `DRAFT`; it never publishes implicitly.
- `PATCH /posts/:id` changes the selected artifact/version while editable.
- `POST /posts/:id/media/uploads` and `/complete` provide direct-to-R2 media attachment.
- `PATCH`/`DELETE /posts/:postId/media/:mediaId` edit or remove attached media.
- `GET /posts/:postId/media/:mediaId/preview` resolves READY image/video previews.
- `/publish`, `/schedule`, and `/unschedule` are explicit lifecycle actions.

The following legacy routes remain removed:

- `POST /posts/:id/draft`
- `PUT /posts/:id/media`
- `GET /posts/:id/status`
