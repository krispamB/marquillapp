import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Types } from 'mongoose';
import { User } from './user.schema';

/**
 * A named, user-owned run of Artifacts (docs/series-spec.md). The name and
 * brief limits are enforced at the API boundary (`src/series/dto`).
 */
@Schema({ timestamps: true, collection: 'series' })
export class Series extends Document {
  @Prop({ type: Types.ObjectId, ref: User.name, required: true })
  user: Types.ObjectId;

  @Prop({ required: true })
  name: string;

  /** Absent when the Series has no brief; never stored empty. */
  @Prop()
  brief?: string;

  /**
   * Incremented in the transaction of anything that adds to the Series, so
   * that it conflicts with a delete of the Series. Editing the name or the
   * brief leaves it alone.
   */
  @Prop({ required: true, default: 0 })
  revision: number;

  createdAt: Date;
  updatedAt: Date;
}

export const SeriesSchema = SchemaFactory.createForClass(Series);

SeriesSchema.index(
  { user: 1, createdAt: -1, _id: -1 },
  { name: 'series_user_created_at_id' },
);
