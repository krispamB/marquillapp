import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Types } from 'mongoose';
import { User } from './user.schema';

/**
 * One user's stored bytes (docs/storage-quotas.md): the counter the storage
 * gate reads. Changed only by `StorageService`, with atomic `$inc` and
 * conditional updates, never by a read-modify-write.
 *
 * - `usedBytes`: every object of the user's `READY` Document Versions, Trash
 *   included, until it is purged.
 * - `reservedBytes`: space promised to uploads that have not completed yet.
 */
@Schema({ timestamps: true, collection: 'storage_usages' })
export class StorageUsage extends Document {
  @Prop({ type: Types.ObjectId, ref: User.name, required: true })
  userId: Types.ObjectId;

  @Prop({ required: true, default: 0 })
  usedBytes: number;

  @Prop({ required: true, default: 0 })
  reservedBytes: number;

  updatedAt?: Date;
}

export const StorageUsageSchema = SchemaFactory.createForClass(StorageUsage);

StorageUsageSchema.index(
  { userId: 1 },
  { unique: true, name: 'storage_usage_user_unique' },
);
