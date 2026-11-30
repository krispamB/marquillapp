import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  InternalServerErrorException,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { ConfigService } from '@nestjs/config';
import { Model, Types } from 'mongoose';
import {
  ApiError,
  type AdjustmentNotification,
  type Subscription as PaddleSubscription,
  type Transaction,
} from '@paddle/paddle-node-sdk';
import {
  BillingInterval,
  BillingCustomer,
  PaymentProvider,
  Subscription,
  SubscriptionStatus,
  Tier,
  User,
} from '../database/schemas';
import { PaddleClient } from './paddle.client';
import { RedisService } from '../redis/redis.service';
import { FeatureGatingService } from '../feature-gating/feature-gating.service';

const WEBHOOK_DEDUPE_TTL_SECONDS = 172800; // 48h
const WEBHOOK_REDIS_KEY_PREFIX = 'billing:webhook:paddle:id:';
const PADDLE_TRANSACTION_ID = /^txn_[a-z\d]{26}$/;
const INVOICE_NOT_FOUND = 'Invoice not found';

/** How long before a renewal the worker switches a pending downgrade's price. */
export const DOWNGRADE_LEAD_MS = 60 * 60 * 1000;
/** `$unset` for the three pending-downgrade fields, which live and die together. */
const CLEAR_PENDING_DOWNGRADE = {
  pendingTierId: '',
  pendingPriceId: '',
  pendingChangeAt: '',
} as const;

interface PaidAccess {
  status: SubscriptionStatus;
  currentPeriodEnd: Date;
}

/** Whether the subscription still gives its paid tier: paid up or in dunning, and not past its period. */
function hasPaidAccess(
  subscription: PaidAccess | null | undefined,
  now: Date,
): boolean {
  return (
    !!subscription &&
    (subscription.status === SubscriptionStatus.ACTIVE ||
      subscription.status === SubscriptionStatus.PAST_DUE) &&
    subscription.currentPeriodEnd > now
  );
}

/** The fields the downgrade switch needs. */
interface DueDowngrade {
  _id: Types.ObjectId;
  paddleSubscriptionId?: string;
  pendingPriceId?: string;
  pendingTierId?: unknown;
}

/** Paddle has no PDF for zero-value or unpaid automatically-collected transactions. */
function hasInvoicePdf(transaction: Transaction): boolean {
  const isPaidOrInvoiced =
    transaction.status === 'completed' ||
    (transaction.status === 'billed' &&
      transaction.collectionMode === 'manual');
  return isPaidOrInvoiced && Number(transaction.details?.totals?.subtotal) > 0;
}

function describeError(error: unknown): string {
  if (error instanceof ApiError) return error.code;
  if (!(error instanceof Error)) return String(error);
  // fetch reports network failures as "fetch failed", with the reason in `cause`.
  const cause = error.cause as { code?: string } | undefined;
  return cause?.code ? `${error.message} (${cause.code})` : error.message;
}

@Injectable()
export class PaymentService {
  private readonly logger = new Logger(PaymentService.name);

  constructor(
    @InjectModel(User.name) private readonly userModel: Model<User>,
    @InjectModel(Tier.name) private readonly tierModel: Model<Tier>,
    @InjectModel(Subscription.name)
    private readonly subscriptionModel: Model<Subscription>,
    @InjectModel(BillingCustomer.name)
    private readonly billingCustomerModel: Model<BillingCustomer>,
    private readonly paddleClient: PaddleClient,
    private readonly configService: ConfigService,
    private readonly redisService: RedisService,
    private readonly featureGatingService: FeatureGatingService,
  ) {}

  async createCheckoutSession(userId: string, priceId: string) {
    const userObjectId = new Types.ObjectId(userId);
    const user = await this.userModel.findById(userObjectId).lean();
    if (!user) throw new NotFoundException('User not found');

    // A second checkout would start a second Paddle subscription that bills
    // alongside the first; a subscriber changes plan instead.
    const existing = await this.subscriptionModel
      .findOne({ userId: userObjectId })
      .lean();
    if (hasPaidAccess(existing, new Date())) {
      throw new ConflictException(
        'You already have a subscription. Change plans from the billing page instead.',
      );
    }

    const targetTier = await this.tierModel
      .findOne({
        isActive: true,
        $or: [
          { paddleMonthlyPriceId: priceId },
          { paddleYearlyPriceId: priceId },
        ],
      })
      .lean();

    if (!targetTier) {
      throw new BadRequestException(
        'priceId does not belong to an active billing tier',
      );
    }

    const billingInterval =
      targetTier.paddleMonthlyPriceId === priceId
        ? BillingInterval.MONTHLY
        : BillingInterval.YEARLY;

    const { transactionId } = await this.paddleClient.createTransaction({
      priceId,
      userData: {
        userId: user._id.toString(),
        name: user.name,
      },
    });

    return {
      transactionId,
      tier: {
        id: targetTier._id.toString(),
        name: targetTier.name,
      },
      billingInterval,
    };
  }

  async handlePaddleWebhook(rawBody: Buffer, paddleSignature: string) {
    const webhookSecret = this.configService.getOrThrow<string>(
      'PADDLE_WEBHOOK_SECRET',
    );

    let event: any;
    try {
      event = await this.paddleClient
        .getWebhooksHelper()
        .unmarshal(rawBody.toString(), webhookSecret, paddleSignature);
    } catch {
      throw new ForbiddenException('Invalid webhook signature');
    }

    const eventType: string = event.eventType ?? 'unknown';
    const eventId: string = event.eventId ?? '';

    if (!eventId) {
      throw new BadRequestException('Missing eventId in webhook payload');
    }

    const key = `${WEBHOOK_REDIS_KEY_PREFIX}${eventId}`;
    const stored = await this.storeWebhookTypeIfNew(key, eventType);
    if (!stored) {
      return { processed: false, duplicate: true, eventId };
    }

    const isAdjustment = this.isAdjustmentEvent(eventType);
    if (!isAdjustment && !this.isSubscriptionEvent(eventType)) {
      this.logger.warn(
        `Ignoring unhandled Paddle event type: ${eventType} (${eventId})`,
      );
      return { processed: true, duplicate: false, ignored: true, eventId };
    }

    try {
      if (isAdjustment) {
        const { data } = event as { data: AdjustmentNotification };
        await this.endSubscriptionForApprovedRefund(data, eventId);
      } else {
        await this.syncSubscriptionFromEvent(event.data, eventType);
      }
      return { processed: true, duplicate: false, eventId };
    } catch (error) {
      // Remove dedup key so Paddle's retries can still succeed
      await this.redisService
        .getClient()
        .del(key)
        .catch(() => {});
      const message =
        error instanceof Error ? error.message : 'Unknown processing error';
      this.logger.error(
        `Failed processing Paddle event ${eventId}: ${message}`,
      );
      throw error;
    }
  }

  async getBillingSummary(userId: string) {
    const userObjectId = new Types.ObjectId(userId);
    const now = new Date();

    const subscription = await this.subscriptionModel
      .findOne({ userId: userObjectId })
      .sort({ updatedAt: -1 })
      .lean();

    if (subscription && hasPaidAccess(subscription, now)) {
      const [paidTier, pendingTier] = await Promise.all([
        this.tierModel.findById(subscription.tierId).lean(),
        subscription.pendingTierId
          ? this.tierModel.findById(subscription.pendingTierId).lean()
          : null,
      ]);
      return {
        tier: paidTier
          ? {
              id: paidTier._id.toString(),
              name: paidTier.name,
              isDefault: paidTier.isDefault,
            }
          : null,
        billingInterval: subscription.billingInterval,
        nextRenewalDate: subscription.currentPeriodEnd,
        subscriptionStatus: subscription.status,
        cancelAtPeriodEnd: subscription.cancelAtPeriodEnd ?? false,
        pendingDowngrade:
          pendingTier && subscription.pendingChangeAt
            ? {
                tier: {
                  id: pendingTier._id.toString(),
                  name: pendingTier.name,
                },
                effectiveAt: subscription.pendingChangeAt,
              }
            : null,
      };
    }

    const defaultTier = await this.tierModel
      .findOne({ isDefault: true, isActive: true })
      .lean();
    if (!defaultTier) {
      throw new NotFoundException('Default tier not configured');
    }

    return {
      tier: {
        id: defaultTier._id.toString(),
        name: defaultTier.name,
        isDefault: defaultTier.isDefault,
      },
      billingInterval: null,
      nextRenewalDate: null,
      subscriptionStatus: subscription?.status ?? SubscriptionStatus.EXPIRED,
      cancelAtPeriodEnd: false,
      pendingDowngrade: null,
    };
  }

  async getInvoiceHistory(userId: string) {
    const customerId = await this.findPaddleCustomerId(userId);

    if (!customerId) {
      return { items: [] };
    }

    const transactions = await this.callPaddle('list transactions', () =>
      this.paddleClient.listRecentTransactions({ customerId }),
    );

    const items = transactions.map((tx) => ({
      id: tx.id,
      plan: tx.details?.lineItems?.[0]?.product?.name ?? null,
      amount: tx.details?.totals?.grandTotal ?? null,
      subtotal: tx.details?.totals?.subtotal ?? null,
      tax: tx.details?.totals?.grandTotalTax ?? null,
      currency: tx.currencyCode,
      status: tx.status,
      date: tx.billedAt ?? tx.createdAt,
      invoiceAvailable: hasInvoicePdf(tx),
    }));

    return { items };
  }

  async getInvoicePdfUrl(userId: string, transactionId: string) {
    // The id comes from the client and is sent to Paddle as a path segment.
    if (!PADDLE_TRANSACTION_ID.test(transactionId)) {
      throw new NotFoundException(INVOICE_NOT_FOUND);
    }

    const customerId = await this.findPaddleCustomerId(userId);
    if (!customerId) {
      throw new NotFoundException(INVOICE_NOT_FOUND);
    }

    const transaction = await this.callPaddle('get transaction', () =>
      this.paddleClient.getTransaction(transactionId),
    );

    // Answers the same as a missing id, so another customer's id reveals nothing.
    if (transaction.customerId !== customerId || !hasInvoicePdf(transaction)) {
      throw new NotFoundException(INVOICE_NOT_FOUND);
    }

    const url = await this.callPaddle('get invoice PDF', () =>
      this.paddleClient.getInvoicePdfUrl(transactionId),
    );

    return { url };
  }

  private async findPaddleCustomerId(userId: string) {
    const billingCustomer = await this.billingCustomerModel
      .findOne({
        user: new Types.ObjectId(userId),
        provider: PaymentProvider.PADDLE,
      })
      .lean();

    return billingCustomer?.providerCustomerId ?? null;
  }

  /** Logs why Paddle failed, and gives the client a 503 instead of a 500. */
  private async callPaddle<T>(
    action: string,
    request: () => Promise<T>,
  ): Promise<T> {
    try {
      return await request();
    } catch (error) {
      if (error instanceof ApiError && error.code === 'not_found') {
        throw new NotFoundException(INVOICE_NOT_FOUND);
      }
      this.logger.error(`Paddle: ${action} failed: ${describeError(error)}`);
      throw new ServiceUnavailableException(
        'Billing information is unavailable right now',
      );
    }
  }

  async getUsageSummary(userId: string) {
    return this.featureGatingService.getDashboardUsage(userId);
  }

  async cancelSubscription(userId: string) {
    const userObjectId = new Types.ObjectId(userId);
    const subscription = await this.subscriptionModel
      .findOne({ userId: userObjectId })
      .lean();

    if (!subscription) {
      throw new NotFoundException('Subscription not found');
    }

    if (!subscription.paddleSubscriptionId) {
      throw new UnprocessableEntityException(
        'Subscription is missing Paddle reference. Please contact support.',
      );
    }

    if (
      subscription.cancelAtPeriodEnd ||
      subscription.status === SubscriptionStatus.CANCELED ||
      subscription.status === SubscriptionStatus.EXPIRED
    ) {
      return this.getBillingSummary(userId);
    }

    await this.paddleClient.cancelSubscriptionAtPeriodEnd(
      subscription.paddleSubscriptionId,
    );

    await this.subscriptionModel.findOneAndUpdate(
      { userId: userObjectId },
      { $set: { cancelAtPeriodEnd: true }, $unset: CLEAR_PENDING_DOWNGRADE },
      { new: true },
    );

    return this.getBillingSummary(userId);
  }

  /**
   * Moves a subscriber to the plan with this monthly price. A more expensive
   * plan applies now and Paddle charges the difference for the rest of the
   * period; a cheaper one is saved as pending and applied at renewal, so
   * nothing is credited back for credits already used.
   */
  async changePlan(userId: string, priceId: string) {
    const userObjectId = new Types.ObjectId(userId);
    const now = new Date();
    const subscription = await this.subscriptionModel
      .findOne({ userId: userObjectId })
      .lean();

    if (
      !subscription ||
      !hasPaidAccess(subscription, now) ||
      !subscription.paddleSubscriptionId
    ) {
      throw new ConflictException(
        'You have no paid subscription to change. Choose a plan to subscribe.',
      );
    }
    if (subscription.status === SubscriptionStatus.PAST_DUE) {
      throw new ConflictException(
        'Your last payment failed. Update your payment method before changing plans.',
      );
    }

    const [currentTier, targetTier] = await Promise.all([
      this.tierModel.findById(subscription.tierId).lean(),
      this.tierModel
        .findOne({ isActive: true, paddleMonthlyPriceId: priceId })
        .lean(),
    ]);
    if (!targetTier) {
      throw new BadRequestException(
        'priceId does not belong to an active billing tier',
      );
    }
    if (!currentTier) {
      throw new UnprocessableEntityException(
        'Your current plan is no longer available. Please contact support.',
      );
    }
    if (targetTier._id.equals(currentTier._id)) {
      throw new ConflictException('You are already on this plan.');
    }

    if (targetTier.monthlyPrice > currentTier.monthlyPrice) {
      let updated: PaddleSubscription;
      try {
        updated = await this.paddleClient.changeSubscriptionPrice(
          subscription.paddleSubscriptionId,
          priceId,
          'prorated_immediately',
        );
      } catch (error) {
        this.logger.error(`Paddle: upgrade failed: ${describeError(error)}`);
        if (error instanceof ApiError) {
          throw new UnprocessableEntityException(
            'Your plan was not changed. If the payment failed, update your payment method and try again.',
          );
        }
        throw new ServiceUnavailableException(
          'Billing is unavailable right now. Try again in a minute.',
        );
      }
      await this.subscriptionModel.findOneAndUpdate(
        { userId: userObjectId },
        {
          $set: {
            tierId: targetTier._id,
            paddleUpdatedAt: new Date(updated.updatedAt),
          },
          $unset: CLEAR_PENDING_DOWNGRADE,
        },
      );
      return this.getBillingSummary(userId);
    }

    if (subscription.cancelAtPeriodEnd) {
      throw new ConflictException(
        'Your subscription is set to end at the close of this billing period, so there is nothing to downgrade.',
      );
    }
    await this.subscriptionModel.findOneAndUpdate(
      { userId: userObjectId },
      {
        $set: {
          pendingTierId: targetTier._id,
          pendingPriceId: priceId,
          pendingChangeAt: subscription.currentPeriodEnd,
        },
      },
    );
    // Too close to the renewal for the worker's next pass: switch it now.
    if (
      subscription.currentPeriodEnd.getTime() - now.getTime() <=
      DOWNGRADE_LEAD_MS
    ) {
      await this.callPaddle('apply downgrade', () =>
        this.applyDowngrade({
          _id: subscription._id,
          paddleSubscriptionId: subscription.paddleSubscriptionId,
          pendingPriceId: priceId,
          pendingTierId: targetTier._id,
        }),
      );
    }
    return this.getBillingSummary(userId);
  }

  /** Keeps the current plan. Safe to call when nothing is pending. */
  async cancelPendingDowngrade(userId: string) {
    await this.subscriptionModel.findOneAndUpdate(
      { userId: new Types.ObjectId(userId) },
      { $unset: CLEAR_PENDING_DOWNGRADE },
    );
    return this.getBillingSummary(userId);
  }

  /**
   * The worker's pass: switches the price of every pending downgrade whose
   * renewal is within `DOWNGRADE_LEAD_MS`, so the renewal bills the cheaper
   * plan. A failure is counted and retried on the next pass.
   */
  async applyDueDowngrades(
    now = new Date(),
  ): Promise<{ applied: number; failed: number }> {
    const due = await this.subscriptionModel
      .find({
        pendingPriceId: { $exists: true },
        status: SubscriptionStatus.ACTIVE,
        cancelAtPeriodEnd: { $ne: true },
        currentPeriodEnd: {
          $gt: now,
          $lte: new Date(now.getTime() + DOWNGRADE_LEAD_MS),
        },
      })
      .lean();

    let applied = 0;
    let failed = 0;
    for (const subscription of due) {
      try {
        await this.applyDowngrade(subscription);
        applied++;
      } catch (error) {
        failed++;
        this.logger.error(
          `Pending downgrade of ${subscription.paddleSubscriptionId} failed: ${describeError(error)}`,
        );
      }
    }
    return { applied, failed };
  }

  /**
   * Switches the Paddle price with `do_not_bill`: nothing is charged or
   * credited now, and the renewal bills the new price.
   */
  private async applyDowngrade(subscription: DueDowngrade) {
    const { paddleSubscriptionId, pendingPriceId } = subscription;
    if (!paddleSubscriptionId || !pendingPriceId) return;

    const updated = await this.paddleClient.changeSubscriptionPrice(
      paddleSubscriptionId,
      pendingPriceId,
      'do_not_bill',
    );
    // Matches only if the user hasn't undone it meanwhile.
    await this.subscriptionModel.findOneAndUpdate(
      { _id: subscription._id, pendingPriceId },
      {
        $set: {
          tierId: subscription.pendingTierId,
          paddleUpdatedAt: new Date(updated.updatedAt),
        },
        $unset: CLEAR_PENDING_DOWNGRADE,
      },
    );
    this.logger.log(
      `Downgraded subscription ${paddleSubscriptionId} to ${pendingPriceId} before renewal`,
    );
  }

  private isSubscriptionEvent(eventType: string): boolean {
    return [
      'subscription.created',
      'subscription.activated',
      'subscription.updated',
      'subscription.canceled',
      'subscription.paused',
      'subscription.resumed',
      'subscription.past_due',
      'transaction.completed',
    ].includes(eventType);
  }

  private isAdjustmentEvent(eventType: string): boolean {
    return ['adjustment.created', 'adjustment.updated'].includes(eventType);
  }

  /**
   * A full refund ends the subscription at once, so the customer loses the paid
   * tier and isn't charged again. Paddle sends approved refunds either as
   * `adjustment.created` (auto-approved) or as `adjustment.updated` (approved
   * after review). Partial refunds are goodwill gestures and keep the plan.
   * Adjustments carry no customData, so the user is found by subscription ID.
   */
  private async endSubscriptionForApprovedRefund(
    adjustment: Pick<
      AdjustmentNotification,
      'id' | 'action' | 'type' | 'status' | 'subscriptionId'
    >,
    eventId: string,
  ) {
    if (
      adjustment.action !== 'refund' ||
      adjustment.status !== 'approved' ||
      adjustment.type !== 'full'
    ) {
      return;
    }

    const paddleSubscriptionId = adjustment.subscriptionId;
    if (!paddleSubscriptionId) {
      this.logger.warn(
        `Refund ${adjustment.id} has no subscription; nothing to cancel (${eventId})`,
      );
      return;
    }

    const subscription = await this.subscriptionModel
      .findOne({ paddleSubscriptionId })
      .lean();
    if (!subscription) {
      this.logger.warn(
        `Refund ${adjustment.id} names unknown subscription ${paddleSubscriptionId} (${eventId})`,
      );
      return;
    }

    await this.paddleClient.cancelSubscriptionImmediately(paddleSubscriptionId);
    await this.subscriptionModel.findOneAndUpdate(
      { paddleSubscriptionId },
      {
        $set: { status: SubscriptionStatus.CANCELED, cancelAtPeriodEnd: false },
        $unset: CLEAR_PENDING_DOWNGRADE,
      },
      { new: true },
    );
    this.logger.log(
      `Canceled subscription ${paddleSubscriptionId} after refund ${adjustment.id} (${eventId})`,
    );
  }

  private async syncSubscriptionFromEvent(data: any, eventType: string) {
    const customData = data?.customData ?? {};
    const userId: string | undefined = customData.userId;

    if (!userId) {
      throw new BadRequestException(
        'Webhook payload missing userId in customData',
      );
    }

    const customerId: string | undefined = data?.customerId;

    if (customerId) {
      await this.billingCustomerModel.findOneAndUpdate(
        { user: new Types.ObjectId(userId), provider: PaymentProvider.PADDLE },
        {
          user: new Types.ObjectId(userId),
          provider: PaymentProvider.PADDLE,
          providerCustomerId: customerId,
        },
        { upsert: true, new: true },
      );
    }

    // transaction.completed confirms payment but carries no subscription period data
    if (eventType === 'transaction.completed') return;

    const paddleSubscriptionId: string = data?.id;
    const status = this.mapPaddleStatus(data?.status ?? null);

    const currentPeriodStart = data?.currentBillingPeriod?.startsAt
      ? new Date(data.currentBillingPeriod.startsAt)
      : new Date();
    const currentPeriodEnd = data?.currentBillingPeriod?.endsAt
      ? new Date(data.currentBillingPeriod.endsAt)
      : new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);

    const cancelAtPeriodEnd = data?.scheduledChange?.action === 'cancel';

    const priceId: string | undefined = data?.items?.[0]?.price?.id;
    const tierAndInterval = await this.resolveTierAndIntervalByPriceId(
      priceId ?? null,
    );

    if (!tierAndInterval) {
      throw new BadRequestException('Unable to map Paddle price ID to tier');
    }

    const userObjectId = new Types.ObjectId(userId);
    const existing = await this.subscriptionModel
      .findOne({ userId: userObjectId })
      .lean();
    const sameSubscription =
      existing?.paddleSubscriptionId === paddleSubscriptionId;

    // Paddle doesn't deliver webhooks in order; an older version must not
    // overwrite a newer one.
    const rawUpdatedAt = (data as { updatedAt?: string } | null)?.updatedAt;
    const updatedAt = rawUpdatedAt ? new Date(rawUpdatedAt) : null;
    if (
      sameSubscription &&
      updatedAt &&
      existing?.paddleUpdatedAt &&
      updatedAt < existing.paddleUpdatedAt
    ) {
      this.logger.warn(
        `Ignoring stale ${eventType} for ${paddleSubscriptionId} (updated ${updatedAt.toISOString()})`,
      );
      return;
    }

    const set: Record<string, unknown> = {
      userId: userObjectId,
      tierId: new Types.ObjectId(tierAndInterval.tierId),
      billingInterval: tierAndInterval.billingInterval,
      status,
      currentPeriodStart,
      currentPeriodEnd,
      cancelAtPeriodEnd,
      paddleSubscriptionId,
    };
    if (updatedAt) set.paddleUpdatedAt = updatedAt;

    // A pending downgrade survives only while the subscription it belongs to
    // is still running, renewing, and not yet on the new price.
    let unsetPending = false;
    if (existing?.pendingPriceId) {
      const stillPending =
        sameSubscription &&
        (status === SubscriptionStatus.ACTIVE ||
          status === SubscriptionStatus.PAST_DUE) &&
        !cancelAtPeriodEnd &&
        priceId !== existing.pendingPriceId;
      if (!stillPending) {
        unsetPending = true;
      } else if (
        existing.pendingChangeAt &&
        currentPeriodStart > existing.pendingChangeAt
      ) {
        this.logger.error(
          `Pending downgrade of ${paddleSubscriptionId} missed the renewal on ${existing.pendingChangeAt.toISOString()}: ` +
            'the customer was billed the old price. Refund the difference; the downgrade now applies at the next renewal.',
        );
        set.pendingChangeAt = currentPeriodEnd;
      }
    }

    await this.subscriptionModel.findOneAndUpdate(
      { userId: userObjectId },
      unsetPending
        ? { $set: set, $unset: CLEAR_PENDING_DOWNGRADE }
        : { $set: set },
      { upsert: true, new: true },
    );
  }

  private async resolveTierAndIntervalByPriceId(
    priceId: string | null,
  ): Promise<{
    tierId: string;
    billingInterval: BillingInterval;
  } | null> {
    if (!priceId) return null;

    const tier = await this.tierModel
      .findOne({
        $or: [
          { paddleMonthlyPriceId: priceId },
          { paddleYearlyPriceId: priceId },
        ],
      })
      .lean();
    if (!tier) return null;

    if (tier.paddleMonthlyPriceId === priceId) {
      return {
        tierId: tier._id.toString(),
        billingInterval: BillingInterval.MONTHLY,
      };
    }

    return {
      tierId: tier._id.toString(),
      billingInterval: BillingInterval.YEARLY,
    };
  }

  private mapPaddleStatus(status: string | null): SubscriptionStatus {
    switch ((status ?? '').toLowerCase()) {
      case 'active':
      case 'trialing':
        return SubscriptionStatus.ACTIVE;
      case 'past_due':
        return SubscriptionStatus.PAST_DUE;
      case 'canceled':
      case 'cancelled':
        return SubscriptionStatus.CANCELED;
      case 'paused':
        return SubscriptionStatus.EXPIRED;
      default:
        return SubscriptionStatus.EXPIRED;
    }
  }

  private async storeWebhookTypeIfNew(
    key: string,
    eventType: string,
  ): Promise<boolean> {
    const client = this.redisService.getClient();
    const response = await client.set(
      key,
      eventType,
      'EX',
      WEBHOOK_DEDUPE_TTL_SECONDS,
      'NX',
    );
    return response === 'OK';
  }
}
