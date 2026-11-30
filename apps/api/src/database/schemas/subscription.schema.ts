import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Types } from 'mongoose';
import { User } from './user.schema';
import { Tier } from './tier.schema';

export enum SubscriptionStatus {
  ACTIVE = 'active',
  CANCELED = 'canceled',
  EXPIRED = 'expired',
  PAST_DUE = 'past_due',
}

export enum BillingInterval {
  MONTHLY = 'monthly',
  YEARLY = 'yearly',
}

export enum PaymentProvider {
  POLAR = 'POLAR',
  PADDLE = 'PADDLE',
  STRIPE = 'STRIPE',
  LEMON_SQUEEZY = 'LEMON_SQUEEZY',
  PAYPAL = 'PAYPAL',
}

@Schema({ timestamps: true })
export class Subscription extends Document {
  @Prop({ type: Types.ObjectId, ref: User.name, required: true, unique: true })
  userId: User | Types.ObjectId;

  @Prop({ type: Types.ObjectId, ref: Tier.name, required: true })
  tierId: Tier | Types.ObjectId;

  @Prop({ required: true, enum: BillingInterval })
  billingInterval: BillingInterval;

  @Prop({ required: true, enum: SubscriptionStatus })
  status: SubscriptionStatus;

  @Prop({ required: true })
  currentPeriodStart: Date;

  @Prop({ required: true })
  currentPeriodEnd: Date;

  @Prop({ default: false })
  cancelAtPeriodEnd: boolean;

  @Prop({ unique: true, sparse: true })
  polarSubscriptionId?: string;

  @Prop({ unique: true, sparse: true })
  paddleSubscriptionId?: string;

  /**
   * The subscription's `updated_at` in Paddle as of the last change applied
   * here. Paddle delivers webhooks out of order, so an event about an older
   * version is ignored.
   */
  @Prop()
  paddleUpdatedAt?: Date;

  /**
   * A downgrade the user asked for. Paddle can't schedule a price change, so
   * the worker applies it just before `pendingChangeAt`, the renewal it was
   * requested for. All three are set together or not at all.
   */
  @Prop({ type: Types.ObjectId, ref: Tier.name })
  pendingTierId?: Tier | Types.ObjectId;

  @Prop()
  pendingPriceId?: string;

  @Prop()
  pendingChangeAt?: Date;
}

export const SubscriptionSchema = SchemaFactory.createForClass(Subscription);
