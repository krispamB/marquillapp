import { Injectable, InternalServerErrorException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  Environment,
  Paddle,
  type Subscription as PaddleSubscription,
  type Transaction,
  type TransactionStatus,
} from '@paddle/paddle-node-sdk';

// `draft` and `ready` are unfinished checkouts, not charges.
const INVOICE_HISTORY_STATUSES: TransactionStatus[] = [
  'billed',
  'paid',
  'completed',
  'past_due',
  'canceled',
];
const INVOICE_HISTORY_PAGE_SIZE = 30;

@Injectable()
export class PaddleClient {
  private readonly paddle: Paddle;

  constructor(private readonly configService: ConfigService) {
    const apiKey = this.configService.getOrThrow<string>('PADDLE_API_KEY');
    const environment =
      this.configService.get<string>('PADDLE_ENVIRONMENT') === 'production'
        ? Environment.production
        : Environment.sandbox;

    this.paddle = new Paddle(apiKey, { environment });
  }

  async createTransaction(input: {
    priceId: string;
    userData: {
      userId: string;
      name: string;
    };
  }): Promise<{ transactionId: string }> {
    const transaction = await this.paddle.transactions.create({
      items: [{ priceId: input.priceId, quantity: 1 }],
      customData: {
        userId: input.userData.userId,
        userName: input.userData.name,
      },
    });

    if (!transaction.id) {
      throw new InternalServerErrorException(
        'Paddle did not return a transaction ID',
      );
    }

    return { transactionId: transaction.id };
  }

  /** The customer's most recent page of transactions, newest first. */
  async listRecentTransactions(input: {
    customerId: string;
  }): Promise<Transaction[]> {
    return this.paddle.transactions
      .list({
        customerId: [input.customerId],
        status: INVOICE_HISTORY_STATUSES,
        orderBy: 'created_at[DESC]',
        perPage: INVOICE_HISTORY_PAGE_SIZE,
      })
      .next();
  }

  async getTransaction(transactionId: string): Promise<Transaction> {
    return this.paddle.transactions.get(transactionId);
  }

  /** A link to the invoice PDF. Paddle expires it after an hour. */
  async getInvoicePdfUrl(transactionId: string): Promise<string> {
    const { url } = await this.paddle.transactions.getInvoicePDF(
      transactionId,
      { disposition: 'attachment' },
    );
    return url;
  }

  async cancelSubscriptionAtPeriodEnd(subscriptionId: string): Promise<void> {
    await this.paddle.subscriptions.cancel(subscriptionId, {
      effectiveFrom: 'next_billing_period',
    });
  }

  /**
   * Ends the subscription now. A subscription Paddle has already canceled is
   * left alone, because Paddle rejects changes to it.
   */
  async cancelSubscriptionImmediately(subscriptionId: string): Promise<void> {
    const subscription = await this.paddle.subscriptions.get(subscriptionId);
    if (subscription.status === 'canceled') return;

    await this.paddle.subscriptions.cancel(subscriptionId, {
      effectiveFrom: 'immediately',
    });
  }

  /**
   * Replaces the subscription's only item with `priceId`. `prorated_immediately`
   * charges the difference for the rest of the period now (an upgrade);
   * `do_not_bill` charges nothing now and bills the new price at renewal (a
   * downgrade). A failed charge leaves the subscription unchanged.
   */
  async changeSubscriptionPrice(
    subscriptionId: string,
    priceId: string,
    prorationBillingMode: 'prorated_immediately' | 'do_not_bill',
  ): Promise<PaddleSubscription> {
    return this.paddle.subscriptions.update(subscriptionId, {
      items: [{ priceId, quantity: 1 }],
      prorationBillingMode,
      onPaymentFailure: 'prevent_change',
    });
  }

  getWebhooksHelper() {
    return this.paddle.webhooks;
  }
}
