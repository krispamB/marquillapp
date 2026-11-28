# Storage quotas

**Status:** planned · **Updated:** 2026-11-28 · **Apps:** api, web, landing

Each plan includes a storage allowance. What a user keeps in storage (Document Versions, mostly) counts against it. Storage replaces the "post history" line on the plan cards: the api never enforced a history window, so the cards promised something the product didn't do.

## Decisions

| Plan | Storage | `limits.storage_bytes` |
| --- | --- | --- |
| Free | 50 MB | `52_428_800` |
| Starter | 200 MB | `209_715_200` |
| Creator | 500 MB | `524_288_000` |
| Pro Writer | 2 GB | `2_147_483_648` |

- Sizes are binary (1 MB = 1,048,576 bytes) and shown as "MB" and "GB". The rounding favours the user.
- **Moving to a smaller plan never deletes content.** Not on a downgrade, not on a cancellation, and not after any length of time over quota. The only automatic deletions are Trash items past their 30-day window and accounts the user asks us to delete.
- The quota is a product lever and an abuse cap, not a way to recover costs. R2 charges about $0.015 per GB per month and nothing for egress, so 2 GB costs about $0.03 a month. That is why the rules below never fail work the user has already paid credits for.

## What counts

| Object | Key | Counts |
| --- | --- | --- |
| Document Version objects: `candidate.html`, `source.html`, `document.pdf`, `cover.png` | `artifacts/{artifactId}/{version}/…` | Yes, until they are purged |
| Objects of a soft-deleted Artifact, while it is in Trash | same | Yes. Space frees up at purge, and the UI says so |
| Post media staging objects | `mediaR2Key(postId, mediaId)` | Only as a temporary reservation while `PENDING`. The worker deletes the object once LinkedIn has it |
| POST and POLL Artifacts (text in Mongo) | none | No |
| Fonts and design system assets owned by the app | none | No |

Every Refinement writes a complete new set of version objects, so a user's version history is what fills the quota.

**Measure before turning on enforcement.** Write a script, in the style of `src/scripts/purge-template-documents.ts`, that totals the real object sizes per version and per user. If an average document version is about 2 MB, 50 MB holds about 25 versions on Free. Check the tier numbers against that before switching enforcement on.

## API

### Data model

- **Per object.** Record `sizeBytes` on each Document Version object reference (the document sub-document that holds `pdfKey`, `sourceKey`, `coverKey`). The worker uploads Buffers, so the byte count is exact and free to get.
- **Per user.** One counter document, `StorageUsage { userId (unique), usedBytes, reservedBytes, updatedAt }`, changed only by atomic `$inc`.
- **Feature key.** Add `storage_bytes` to `Feature` in `tier.schema.ts` and to `FEATURE_KEYS`, and set it in every `TIER_SEEDS` entry. `-1` means unlimited, as with the other limits.
- **Key layout.** Unchanged. Ownership is checked in Mongo, so a `users/{userId}/` prefix would mean migrating every object for no gain.

### Writes

- `render-pdf.step.ts` sums the bytes of the objects it wrote and, after the version is promoted, runs `$inc usedBytes`.
- An Attempt that fails after it has written objects deletes them, or a reconcile pass catches them later. Either way they don't count.
- **Reconcile job.** Nightly. It recomputes `usedBytes` from Mongo, compares that with an R2 prefix listing for a sample of users, logs any drift, and corrects the counter.

### Enforcement

- `FeatureGatingService.assertStorage(userId, entitlement)` runs inside `assertLaunch`, so it costs no extra subscription read. If `usedBytes + reservedBytes >= limit`, it throws `FeatureGateForbiddenException` with `feature: 'storage_bytes'`, `limit`, `currentUsage` and an `upgradeHint`.
- It gates DOCUMENT launches and document Refinements, and nothing else. POST and POLL runs store nothing in R2, so they are never blocked. A run that is already going always finishes, even if its last version takes the user over the limit: failing a run after its credits are spent is the worst result for the user.
- Viewing, downloading, publishing, scheduling and deleting are never gated.

### Reclaiming space

- **Trash.** `DELETE /artifacts/:id` keeps soft-deleting (`deletedAt`). Restore works for 30 days. After that, a daily purge job deletes the Artifact's objects through `listFiles(artifactObjectPrefix(id))` and `deleteFiles`, then runs `$inc usedBytes` with the negative total. This extends the template purge in `src/scripts/template-document-purge.ts`.
- **Deleting a single version.** A new endpoint deletes one version's objects and keeps a content-less tombstone in the history, as failed Attempts already do. Two versions can't be deleted: the Current Version, and any version a `SCHEDULED` or `PUBLISHED` Post points to. The api returns `409` for either.
- **Compression.** Upload HTML objects gzipped, with `Content-Encoding: gzip`. `source.html` carries inlined fonts and is probably the biggest object in each version. Storing those fonts once instead of in every version is a later optimization.
- **Account deletion.** Purge everything at once, with no Trash window.

### API contract

Update `apps/api/docs/api/` together with the web callers:

- `GET /storage` returns `{ usedBytes, limitBytes, trashBytes, overQuota, artifacts: [{ id, title, type, bytes, versionCount, deletableVersionCount }] }`. `apps/api/docs/api/storage.md` is the authoritative shape.
- `DELETE /artifacts/:id/versions/:version` deletes one version, under the rules above.
- `POST /artifacts/:id/restore` restores an Artifact from Trash within 30 days.
- Document launches and refines return the existing feature-gate `403` shape when the user is over quota.

### Known limits

- **Reconcile can race a promotion.** A version becomes READY and its bytes are counted in two writes. A reconcile that runs between them sets the counter to a total that already includes the version, and the increment then adds it again. The next reconcile, which runs nightly, corrects it. Mongo transactions would close the gap, but the over-count is bounded to one version for at most a day.
- **A publish or schedule holds its version with a lease, not a lock.** The hold lives on the version (`pinHolds`), is renewed every minute, and expires 10 minutes after the last renewal, so a crashed process frees the version by itself. If renewals stop while the process lives (Mongo unreachable for 10 minutes), a delete can tombstone the version mid-publish; the publish then fails at its fence before it creates the LinkedIn post, so a `PUBLISHED` Post never points at a tombstone. The LinkedIn calls a document publish makes before the fence are bounded, so a stalled upload can't hold a version forever.
- **A freed version counts until its decrease lands.** A version delete or a Trash purge tombstones a version and then decreases the counter, in two writes. The tombstone keeps `sizeBytes`, marked `freePendingAt`, until the decrease is acknowledged, and the reconcile counts it meanwhile, so a reconcile between the two writes can't free the bytes twice. A reconcile that reads the counter after the decrease but the version before its mark is cleared (a window of milliseconds) over-counts that version until the next night. A free left pending by a crash or a failed decrease is finished by the nightly reconcile job once it is an hour old, just before the counters are recomputed. If the crash came after the decrease but before the mark was cleared, that job subtracts the size again; we accept this because under-counting is the safe direction for the user, and the reconcile that runs straight after corrects it.
- **The storage jobs never overlap.** The `storage-maintenance` queue has a global concurrency of 1, so the purge, the leftover-object sweep and the reconcile run one at a time across every worker replica.
- **A retried render that produces different source** after its version is READY fails with a conflict, and leaves the R2 objects of the second render under the version's keys. This predates storage accounting. A retry that produces the same source corrects the recorded size and the counter by the difference.

## Security

- **Trust only sizes the server measured.** Server-side writes use the Buffer length. For any future direct upload by the user, the presigned PUT signs the content length; on completion the api runs `headFile`, counts the measured size, and deletes the object if it is larger than declared. The media flow in `presigned-media-upload-spec.md` already does the `headFile` half.
- **Reserve space before upload.** Issue the slot with `findOneAndUpdate({ userId, $expr: used + reserved + size <= limit }, { $inc: { reservedBytes: size } })`. Release the reservation when the upload completes, or when its TTL expires. This stops parallel uploads racing past the quota. The in-flight run limiter already covers parallel runs.
- **Keep what's already there:** keys the user can't choose, short-lived signed GET URLs (`SIGNED_URL_TTL_SECONDS`), a content-type allowlist and a per-file cap.
- **Delete endpoints** check ownership in Mongo before they touch R2.
- **Purge runs only from the job.** Nothing irreversible happens inside a request, apart from deleting a version the user explicitly chose.

## Plan changes

| Situation | Behaviour |
| --- | --- |
| Upgrade | Applies at once. The subscription isn't cached, so the Paddle webhook takes effect on the next request. |
| Downgrade or cancellation that leaves the user over quota | **Over quota**: everything stays. The user can view, download, publish, schedule and delete, but can't create or refine documents until they are under the limit. Posts and polls keep working. |
| Over quota for a long time | Emails at day 0, 14 and 30 explain how to free space or upgrade. Content is never deleted. |
| `PAST_DUE` | Keeps the paid allowance, as it does for every other limit today. |
| A run takes the user past the limit | The run finishes, and the next launch is blocked. |
| A reservation is left behind by an abandoned upload | It expires through its TTL, and the reconcile job catches anything left. |
| Version linked from a scheduled or published Post | Can't be deleted until the Post is unscheduled, or its Artifact is deleted. |
| Account deletion | Purges everything at once. |

## Web

Follow `apps/web/docs/design-system.md`.

- **Settings → Storage:** a used/limit meter with a breakdown by Artifact, largest first. Each row links to its Artifact, where old versions can be deleted. Deleting the whole Artifact moves it to Trash.
- **Artifact view:** each version in the list shows its size, and the list offers "Delete old versions". Keep the Current Version and any version a Post uses, and say in the dialog that they're kept and why.
- **Trash:** restorable Artifacts, each showing "frees X MB on <date>".
- **Thresholds:** a quiet banner at 80%. At 100%, document creation (`/artifacts/new`) and document Refine (`/artifacts/[id]`) show the feature-gate message with an upgrade link, as the other gates already do.
- **Billing:** the storage meter sits next to credits.

## Plan copy and policies

Changed with this plan, shipped in the same release as the code:

- The tier seed `metadata.features` and `apps/landing/components/landing/data.tsx` replace the history bullet with the storage allowance.
- The pricing section and pricing page say plans differ by storage, not post history.
- The landing FAQ answers what happens to documents on a downgrade.
- Privacy Policy §5 says how stored content is kept, held in Trash, and deleted.

The copy and the code ship together. Copy deployed without the Trash purge would make "deleted after 30 days" untrue.

## Rollout

There are few users today, so this ships in one release: accounting, a backfill of existing usage, enforcement, Trash, version deletion and the web UI all go out together, along with the plan copy and the policy text. The backfill runs before enforcement is switched on, so no one is blocked by bytes that weren't counted. If anyone turns out to be over their allowance, the over-quota rules apply; nothing is deleted.

Deploy order:

1. Ship the worker, then the API, so any new queue has a consumer before anything is enqueued on it.
2. Run `bun run db:backfill:storage -- --apply` in `apps/api`. It measures versions stored before this release and sets every counter. Until it runs, those versions count as 0 bytes.
3. Re-seed the tiers. Enforcement starts when a tier has `storage_bytes`; a tier without it is unlimited.
4. Deploy landing, so the plan copy and the Privacy Policy go live with the code.
