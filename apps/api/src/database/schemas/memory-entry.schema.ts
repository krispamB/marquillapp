import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Types } from 'mongoose';
import {
  HOW_IT_WAS_TOLD_MAX_LENGTH,
  WHAT_IT_SAID_MAX_LENGTH,
} from '../../series/series.constants';

export enum MemoryEntryStatus {
  WRITING = 'WRITING',
  FAILED = 'FAILED',
  WRITTEN = 'WRITTEN',
  DELETED = 'DELETED',
}

@Schema({ _id: false })
class MemoryEntrySource {
  @Prop({ type: Types.ObjectId, ref: 'Post', required: true })
  post: Types.ObjectId;

  @Prop({ required: true })
  version: number;
}

@Schema({ _id: false })
class PastedPost {
  @Prop()
  link?: string;

  @Prop()
  text?: string;
}

@Schema({ collection: 'memory_entries' })
export class StoredMemoryEntry {
  _id: Types.ObjectId;

  @Prop({ type: Types.ObjectId, ref: 'User', required: true })
  user: Types.ObjectId;

  @Prop({ type: Types.ObjectId, ref: 'Series', required: true })
  series: Types.ObjectId;

  @Prop({ required: true, enum: MemoryEntryStatus })
  status: MemoryEntryStatus;

  @Prop({ maxlength: WHAT_IT_SAID_MAX_LENGTH })
  whatItSaid?: string;

  @Prop({ maxlength: HOW_IT_WAS_TOLD_MAX_LENGTH })
  howItWasTold?: string;

  @Prop()
  publishedAt?: Date;

  @Prop({ type: Types.ObjectId, ref: 'Artifact' })
  artifact?: Types.ObjectId;

  @Prop({ type: SchemaFactory.createForClass(MemoryEntrySource) })
  source?: MemoryEntrySource;

  @Prop({ type: SchemaFactory.createForClass(PastedPost) })
  pasted?: PastedPost;

  @Prop({ required: true })
  writeId: string;

  /** When the write was last queued. The sweep moves it when it queues again. */
  @Prop({ required: true })
  writeStartedAt: Date;

  /** How often the sweep has queued this write again. Cleared by a new write. */
  @Prop()
  writeRequeues?: number;

  @Prop()
  editedAt?: Date;

  /** The worker confirmed the source was missing. Used by canRetry. */
  @Prop()
  sourceUnavailable?: boolean;
}

export const MemoryEntrySchema =
  SchemaFactory.createForClass(StoredMemoryEntry);

MemoryEntrySchema.index(
  { artifact: 1 },
  {
    unique: true,
    partialFilterExpression: { artifact: { $type: 'objectId' } },
  },
);
MemoryEntrySchema.index({ series: 1, publishedAt: -1, _id: -1 });
/** Finds writes that never finished. Partial, because few are in progress. */
MemoryEntrySchema.index(
  { writeStartedAt: 1 },
  {
    name: 'memory_entry_writing',
    partialFilterExpression: { status: MemoryEntryStatus.WRITING },
  },
);
