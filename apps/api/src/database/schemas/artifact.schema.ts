import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Types } from 'mongoose';
import { User } from './user.schema';
import { Series } from './series.schema';
import { StylePreset } from '../../agent/style-presets.config';
import { FailureCode } from '../../workflow/workflow.constants';

export enum ArtifactType {
  POST = 'POST',
  POLL = 'POLL',
  DOCUMENT = 'DOCUMENT',
}

export enum VersionStatus {
  GENERATING = 'GENERATING',
  READY = 'READY',
  FAILED = 'FAILED',
}

@Schema({ _id: false })
export class ArtifactSource {
  @Prop({ required: true })
  prompt: string;

  @Prop({ required: true })
  withResearch: boolean;

  @Prop({ type: String, enum: StylePreset })
  stylePreset?: StylePreset;

  /**
   * The Design System slug the user asked for at creation, DOCUMENT only, and
   * only when they named one. It records the request and is never rewritten:
   * each Document Version stamps its own resolved pin server-side.
   */
  @Prop()
  designSystemId?: string;
}

export const ArtifactSourceSchema =
  SchemaFactory.createForClass(ArtifactSource);

/** One object a Document Version stored, with the bytes it occupies. */
@Schema({ _id: false })
export class StoredObject {
  @Prop({ required: true })
  key: string;

  /** What the store holds: the bytes written, after any compression. */
  @Prop({ required: true, min: 0 })
  sizeBytes: number;
}

export const StoredObjectSchema = SchemaFactory.createForClass(StoredObject);

/**
 * A publish or schedule using a version right now. While `until` is in the
 * future the version cannot be content-deleted: the delete's claim requires
 * that no hold is live. The holder renews it while it works and pulls it when
 * it ends; a crashed holder's hold just expires.
 */
@Schema({ _id: false })
export class PinHold {
  @Prop({ required: true })
  id: string;

  @Prop({ required: true })
  until: Date;
}

export const PinHoldSchema = SchemaFactory.createForClass(PinHold);

/**
 * One version of an Artifact. Until it is `READY` it is an Attempt: content-less
 * while `GENERATING`, and kept content-less forever once `FAILED`.
 */
@Schema({ _id: false })
export class ArtifactVersion {
  /** `max(versions) + 1` when appended; never reused. */
  @Prop({ required: true })
  version: number;

  @Prop({ required: true, enum: VersionStatus })
  status: VersionStatus;

  // Present only once READY. Stored loosely; Zod-validated against the
  // per-type content union at the app boundary.
  @Prop({ type: Object })
  content?: Record<string, unknown>;

  @Prop()
  refineFeedback?: string;

  /** The Current Version a refine started from; absent on v1. */
  @Prop()
  parentVersion?: number;

  @Prop()
  editedAt?: Date;

  /**
   * DOCUMENT, once READY: every object the version stored and the total of
   * their sizes, which is what the version counts against the owner's
   * storage. Storage metadata, not content, so it is kept outside `content`.
   * Absent on versions stored before storage accounting, until the backfill
   * measures them (`db:backfill:storage`).
   */
  @Prop({ type: [StoredObjectSchema], default: undefined })
  storedObjects?: StoredObject[];

  @Prop({ min: 0 })
  sizeBytes?: number;

  /**
   * Set when the version's content was permanently deleted (a version delete,
   * or a Trash purge). The version stays in the history without `content` or
   * `storedObjects`, and can no longer be posted. It keeps `sizeBytes` only
   * while `freePendingAt` is set.
   */
  @Prop()
  contentDeletedAt?: Date;

  /**
   * Set by the write that tombstones the version, and unset together with
   * `sizeBytes` once the owner's counter has been decreased by them. Until
   * then the reconcile still counts `sizeBytes`, so a reconcile landing between
   * the tombstone and the decrease cannot free the bytes a second time. One
   * left by a crash is finished by the nightly reconcile job.
   */
  @Prop()
  freePendingAt?: Date;

  /** In-flight publishes and schedules of this version (see `PinHold`). */
  @Prop({ type: [PinHoldSchema], default: undefined })
  pinHolds?: PinHold[];

  /**
   * Set once the objects of a version without content (content-deleted, or
   * `FAILED`) are gone from the store. Until then the daily storage
   * maintenance job deletes them again.
   */
  @Prop()
  objectsDeletedAt?: Date;

  @Prop({ type: String, enum: FailureCode })
  failureCode?: FailureCode;

  @Prop()
  failureReason?: string;

  @Prop({ required: true, default: () => new Date() })
  createdAt: Date;
}

export const ArtifactVersionSchema =
  SchemaFactory.createForClass(ArtifactVersion);

@Schema({ timestamps: true })
export class Artifact extends Document {
  @Prop({ type: Types.ObjectId, ref: User.name, required: true })
  user: User | Types.ObjectId;

  @Prop({ required: true, enum: ArtifactType })
  type: ArtifactType;

  @Prop()
  title?: string;

  @Prop({ type: ArtifactSourceSchema, required: true })
  source: ArtifactSource;

  /**
   * The newest READY version. Absent until the first version is READY, and
   * moved only by the promotion write that sets READY.
   */
  @Prop()
  currentVersion?: number;

  // Scheduling/publishing increments this revision so an in-flight editor
  // cannot mutate a version after it becomes pinned.
  @Prop({ required: true, default: 0 })
  pinRevision: number;

  @Prop({ type: [ArtifactVersionSchema], default: [] })
  versions: ArtifactVersion[];

  /**
   * The Series it belongs to, kept in Trash too. A reference to a deleted
   * Series counts as none: a launch can race the delete. Set at launch, and
   * changed only by `SeriesMembershipService`, which leaves `updatedAt` alone.
   */
  @Prop({ type: Types.ObjectId, ref: Series.name })
  series?: Types.ObjectId;

  /**
   * Incremented first in every transaction that changes the Artifact's
   * membership or its memory, so that two of them conflict and one retries.
   */
  @Prop({ required: true, default: 0 })
  seriesRevision: number;

  @Prop()
  deletedAt?: Date;

  /**
   * Set when a purge claims the Artifact, before it deletes any object: from
   * then on it cannot be restored.
   */
  @Prop()
  purgeStartedAt?: Date;

  /**
   * Set once the purge has deleted the Artifact's objects and tombstoned its
   * versions. It is no longer in Trash and counts nothing against storage.
   */
  @Prop()
  purgedAt?: Date;
}

export const ArtifactSchema = SchemaFactory.createForClass(Artifact);

/**
 * Serves the artifact library: `user` equality, then `updatedAt` and `_id`
 * descending. Build it in production with
 * `bun run db:migrate:artifact-library-index -- --apply` before this line
 * deploys (see `src/scripts/artifact-library-index-migration.ts`).
 */
export const ARTIFACT_LIBRARY_INDEX_NAME = 'artifact_user_updated_at_id';
export const ARTIFACT_LIBRARY_INDEX_KEY = {
  user: 1,
  updatedAt: -1,
  _id: -1,
} as const;

ArtifactSchema.index(ARTIFACT_LIBRARY_INDEX_KEY, {
  name: ARTIFACT_LIBRARY_INDEX_NAME,
});

/** Finds a Series' Artifacts. Partial, because most Artifacts have none. */
ArtifactSchema.index(
  { series: 1 },
  {
    name: 'artifact_series',
    partialFilterExpression: { series: { $exists: true } },
  },
);
