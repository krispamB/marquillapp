import {
  BadRequestException,
  ConflictException,
  NotFoundException,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { ApiError } from '@paddle/paddle-node-sdk';
import { Types } from 'mongoose';

// Bun does not hoist jest.mock — use manual module resolution instead
const mockSchemas = {
  BillingInterval: {
    MONTHLY: 'monthly',
    YEARLY: 'yearly',
  },
  PaymentProvider: {
    PADDLE: 'PADDLE',
  },
  SubscriptionStatus: {
    ACTIVE: 'ACTIVE',
    CANCELED: 'CANCELED',
    EXPIRED: 'EXPIRED',
    PAST_DUE: 'PAST_DUE',
  },
  User: class User {},
  Tier: class Tier {},
  Subscription: class Subscription {},
  BillingCustomer: class BillingCustomer {},
  Usage: class Usage {},
  Artifact: class Artifact {},
  ArtifactType: { POST: 'POST', POLL: 'POLL', DOCUMENT: 'DOCUMENT' },
};

jest.mock('../database/schemas', () => mockSchemas, { virtual: true });

import { PaymentService } from './payment.service';
import { SubscriptionStatus } from '../database/schemas';

describe('PaymentService', () => {
  describe('createCheckoutSession', () => {
    const priceId = 'pri_01gm81eqze2vmmvhpjg13bfeqg';

    const makeService = () => {
      const userModel = { findById: jest.fn() };
      const tierModel = { findOne: jest.fn() };
      const subscriptionModel = {
        findOne: jest.fn().mockReturnValue({
          lean: jest.fn().mockResolvedValue(null),
        }),
      };
      const billingCustomerModel = {};
      const paddleClient = { createTransaction: jest.fn() };
      const configService = {};
      const redisService = { getClient: jest.fn() };
      const featureGatingService = { getDashboardUsage: jest.fn() };

      const service = new PaymentService(
        userModel as any,
        tierModel as any,
        subscriptionModel as any,
        billingCustomerModel as any,
        paddleClient as any,
        configService as any,
        redisService as any,
        featureGatingService as any,
      );

      return {
        service,
        mocks: { userModel, tierModel, subscriptionModel, paddleClient },
      };
    };

    let service: PaymentService;
    let mocks: ReturnType<typeof makeService>['mocks'];

    beforeEach(() => {
      ({ service, mocks } = makeService());
    });

    it('should return a transaction ID when price belongs to an active tier', async () => {
      const userId = new Types.ObjectId();
      const tierId = new Types.ObjectId();
      const user = { _id: userId, name: 'Ada Lovelace' };
      const tier = {
        _id: tierId,
        name: 'Pro',
        isActive: true,
        paddleMonthlyPriceId: priceId,
        paddleYearlyPriceId: 'pri_01gm81eqze2vmmvhpjg13bfeqh',
      };

      mocks.userModel.findById.mockReturnValue({
        lean: jest.fn().mockResolvedValue(user),
      });
      mocks.tierModel.findOne.mockReturnValue({
        lean: jest.fn().mockResolvedValue(tier),
      });
      mocks.paddleClient.createTransaction.mockResolvedValue({
        transactionId: 'txn_01h0j589qt1nee24210teqtz57',
      });

      const result = await service.createCheckoutSession(
        userId.toString(),
        priceId,
      );

      expect(mocks.tierModel.findOne).toHaveBeenCalledWith({
        isActive: true,
        $or: [
          { paddleMonthlyPriceId: priceId },
          { paddleYearlyPriceId: priceId },
        ],
      });
      expect(mocks.paddleClient.createTransaction).toHaveBeenCalledWith({
        priceId,
        userData: { userId: userId.toString(), name: 'Ada Lovelace' },
      });
      expect(result).toEqual({
        transactionId: 'txn_01h0j589qt1nee24210teqtz57',
        tier: { id: tierId.toString(), name: 'Pro' },
        billingInterval: 'monthly',
      });
    });

    it('should throw when the authenticated user does not exist', async () => {
      const userId = new Types.ObjectId();

      mocks.userModel.findById.mockReturnValue({
        lean: jest.fn().mockResolvedValue(null),
      });

      await expect(
        service.createCheckoutSession(userId.toString(), priceId),
      ).rejects.toBeInstanceOf(NotFoundException);
      expect(mocks.paddleClient.createTransaction).not.toHaveBeenCalled();
    });

    it('should reject a price when it does not belong to an active tier', async () => {
      const userId = new Types.ObjectId();

      mocks.userModel.findById.mockReturnValue({
        lean: jest.fn().mockResolvedValue({ _id: userId, name: 'Ada' }),
      });
      mocks.tierModel.findOne.mockReturnValue({
        lean: jest.fn().mockResolvedValue(null),
      });

      await expect(
        service.createCheckoutSession(userId.toString(), priceId),
      ).rejects.toThrow('priceId does not belong to an active billing tier');
      expect(mocks.paddleClient.createTransaction).not.toHaveBeenCalled();
    });

    it('should refuse a second subscription when the user already has a paid one', async () => {
      const userId = new Types.ObjectId();

      mocks.userModel.findById.mockReturnValue({
        lean: jest.fn().mockResolvedValue({ _id: userId, name: 'Ada' }),
      });
      mocks.subscriptionModel.findOne.mockReturnValue({
        lean: jest.fn().mockResolvedValue({
          status: SubscriptionStatus.ACTIVE,
          currentPeriodEnd: new Date(Date.now() + 86_400_000),
        }),
      });

      await expect(
        service.createCheckoutSession(userId.toString(), priceId),
      ).rejects.toBeInstanceOf(ConflictException);
      expect(mocks.paddleClient.createTransaction).not.toHaveBeenCalled();
    });
  });
});

describe('PaymentService.cancelSubscription', () => {
  const makeService = () => {
    const userModel = {};
    const tierModel = {};
    const subscriptionModel = {
      findOne: jest.fn(),
      findOneAndUpdate: jest.fn(),
    };
    const billingCustomerModel = {};
    const paddleClient = {
      cancelSubscriptionAtPeriodEnd: jest.fn(),
    };
    const configService = {};
    const redisService = {
      getClient: jest.fn(),
    };
    const featureGatingService = {
      getDashboardUsage: jest.fn(),
    };

    const service = new PaymentService(
      userModel as any,
      tierModel as any,
      subscriptionModel as any,
      billingCustomerModel as any,
      paddleClient as any,
      configService as any,
      redisService as any,
      featureGatingService as any,
    );

    return {
      service,
      mocks: {
        subscriptionModel,
        paddleClient,
        featureGatingService,
      },
    };
  };

  it('cancels active subscription at period end', async () => {
    const { service, mocks } = makeService();
    const userId = new Types.ObjectId().toString();
    const subscription = {
      status: SubscriptionStatus.ACTIVE,
      cancelAtPeriodEnd: false,
      paddleSubscriptionId: 'sub_123',
    };

    mocks.subscriptionModel.findOne.mockReturnValue({
      lean: jest.fn().mockResolvedValue(subscription),
    });

    const billingSummary = { ok: true };
    jest
      .spyOn(service, 'getBillingSummary')
      .mockResolvedValue(billingSummary as any);

    const result = await service.cancelSubscription(userId);

    expect(
      mocks.paddleClient.cancelSubscriptionAtPeriodEnd,
    ).toHaveBeenCalledWith('sub_123');
    expect(mocks.subscriptionModel.findOneAndUpdate).toHaveBeenCalledWith(
      { userId: expect.any(Types.ObjectId) },
      {
        $set: { cancelAtPeriodEnd: true },
        $unset: { pendingTierId: '', pendingPriceId: '', pendingChangeAt: '' },
      },
      { new: true },
    );
    expect(result).toBe(billingSummary);
  });

  it('is idempotent when already set to cancel at period end', async () => {
    const { service, mocks } = makeService();
    const userId = new Types.ObjectId().toString();
    const subscription = {
      status: SubscriptionStatus.ACTIVE,
      cancelAtPeriodEnd: true,
      paddleSubscriptionId: 'sub_123',
    };

    mocks.subscriptionModel.findOne.mockReturnValue({
      lean: jest.fn().mockResolvedValue(subscription),
    });

    const billingSummary = { ok: true };
    jest
      .spyOn(service, 'getBillingSummary')
      .mockResolvedValue(billingSummary as any);

    const result = await service.cancelSubscription(userId);

    expect(
      mocks.paddleClient.cancelSubscriptionAtPeriodEnd,
    ).not.toHaveBeenCalled();
    expect(mocks.subscriptionModel.findOneAndUpdate).not.toHaveBeenCalled();
    expect(result).toBe(billingSummary);
  });

  it('throws when subscription is missing', async () => {
    const { service, mocks } = makeService();
    const userId = new Types.ObjectId().toString();

    mocks.subscriptionModel.findOne.mockReturnValue({
      lean: jest.fn().mockResolvedValue(null),
    });

    await expect(service.cancelSubscription(userId)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('throws when subscription is missing Paddle reference', async () => {
    const { service, mocks } = makeService();
    const userId = new Types.ObjectId().toString();
    const subscription = {
      status: SubscriptionStatus.ACTIVE,
      cancelAtPeriodEnd: false,
      paddleSubscriptionId: undefined,
    };

    mocks.subscriptionModel.findOne.mockReturnValue({
      lean: jest.fn().mockResolvedValue(subscription),
    });

    await expect(service.cancelSubscription(userId)).rejects.toBeInstanceOf(
      UnprocessableEntityException,
    );
  });
});

describe('PaymentService.getInvoiceHistory', () => {
  const userId = new Types.ObjectId().toString();
  const transactionId = `txn_${'a'.repeat(26)}`;
  const paidTransaction = {
    id: transactionId,
    customerId: 'ctm_123',
    status: 'completed',
    collectionMode: 'automatic',
    currencyCode: 'EUR',
    billedAt: '2026-10-02T00:00:00.000Z',
    createdAt: '2026-10-01T00:00:00.000Z',
    details: {
      totals: {
        subtotal: '2400',
        tax: '500',
        grandTotal: '2900',
        grandTotalTax: '500',
      },
      lineItems: [{ product: { name: 'Pro' } }],
    },
  };

  const makeService = (
    billingCustomer: unknown = { providerCustomerId: 'ctm_123' },
  ) => {
    const billingCustomerModel = {
      findOne: jest.fn().mockReturnValue({
        lean: jest.fn().mockResolvedValue(billingCustomer),
      }),
    };
    const paddleClient = {
      listRecentTransactions: jest.fn().mockResolvedValue([paidTransaction]),
      getTransaction: jest.fn().mockResolvedValue(paidTransaction),
      getInvoicePdfUrl: jest
        .fn()
        .mockResolvedValue('https://paddle.test/a.pdf'),
    };
    const service = new PaymentService(
      {} as any,
      {} as any,
      {} as any,
      billingCustomerModel as any,
      paddleClient as any,
      {} as any,
      { getClient: jest.fn() } as any,
      {} as any,
    );

    return { service, paddleClient };
  };

  describe('getInvoiceHistory', () => {
    it('should return the fields the payment history shows when a charge exists', async () => {
      const { service, paddleClient } = makeService();

      await expect(service.getInvoiceHistory(userId)).resolves.toEqual({
        items: [
          {
            id: transactionId,
            plan: 'Pro',
            amount: '2900',
            subtotal: '2400',
            tax: '500',
            currency: 'EUR',
            status: 'completed',
            date: '2026-10-02T00:00:00.000Z',
            invoiceAvailable: true,
          },
        ],
      });
      expect(paddleClient.listRecentTransactions).toHaveBeenCalledWith({
        customerId: 'ctm_123',
      });
    });

    it('should return the tax in the amount charged when credit paid part of it', async () => {
      const { service, paddleClient } = makeService();
      paddleClient.listRecentTransactions.mockResolvedValue([
        {
          ...paidTransaction,
          details: {
            ...paidTransaction.details,
            totals: {
              subtotal: '2400',
              tax: '500',
              credit: '1450',
              grandTotal: '1450',
              grandTotalTax: '250',
            },
          },
        },
      ]);

      const { items } = await service.getInvoiceHistory(userId);

      expect(items[0]).toMatchObject({
        amount: '1450',
        subtotal: '2400',
        tax: '250',
      });
    });

    it('should return null subtotal and tax when Paddle sends no totals', async () => {
      const { service, paddleClient } = makeService();
      paddleClient.listRecentTransactions.mockResolvedValue([
        { ...paidTransaction, details: null },
      ]);

      const { items } = await service.getInvoiceHistory(userId);

      expect(items[0]).toMatchObject({
        amount: null,
        subtotal: null,
        tax: null,
      });
    });

    it.each([
      ['an automatic charge is not completed', { status: 'past_due' }],
      [
        'the charge is zero-value',
        {
          details: {
            totals: { subtotal: '0', grandTotal: '0' },
            lineItems: [],
          },
        },
      ],
    ])('should mark no invoice available when %s', async (_name, overrides) => {
      const { service, paddleClient } = makeService();
      paddleClient.listRecentTransactions.mockResolvedValue([
        { ...paidTransaction, ...overrides },
      ]);

      const { items } = await service.getInvoiceHistory(userId);

      expect(items[0].invoiceAvailable).toBe(false);
    });

    it('should return an empty list without calling Paddle when the user has no customer', async () => {
      const { service, paddleClient } = makeService(null);

      await expect(service.getInvoiceHistory(userId)).resolves.toEqual({
        items: [],
      });
      expect(paddleClient.listRecentTransactions).not.toHaveBeenCalled();
    });

    it('should answer 503 when Paddle cannot be reached', async () => {
      const { service, paddleClient } = makeService();
      paddleClient.listRecentTransactions.mockRejectedValue(
        new TypeError('fetch failed', { cause: { code: 'ETIMEDOUT' } }),
      );

      await expect(service.getInvoiceHistory(userId)).rejects.toBeInstanceOf(
        ServiceUnavailableException,
      );
    });
  });

  describe('getInvoicePdfUrl', () => {
    it('should return the link when the transaction belongs to the user', async () => {
      const { service, paddleClient } = makeService();

      await expect(
        service.getInvoicePdfUrl(userId, transactionId),
      ).resolves.toEqual({ url: 'https://paddle.test/a.pdf' });
      expect(paddleClient.getInvoicePdfUrl).toHaveBeenCalledWith(transactionId);
    });

    it("should answer 404 without fetching a PDF when the transaction is another customer's", async () => {
      const { service, paddleClient } = makeService();
      paddleClient.getTransaction.mockResolvedValue({
        ...paidTransaction,
        customerId: 'ctm_other',
      });

      await expect(
        service.getInvoicePdfUrl(userId, transactionId),
      ).rejects.toBeInstanceOf(NotFoundException);
      expect(paddleClient.getInvoicePdfUrl).not.toHaveBeenCalled();
    });

    it('should answer 404 without calling Paddle when the id is malformed', async () => {
      const { service, paddleClient } = makeService();

      await expect(
        service.getInvoicePdfUrl(userId, '../customers/ctm_123'),
      ).rejects.toBeInstanceOf(NotFoundException);
      expect(paddleClient.getTransaction).not.toHaveBeenCalled();
    });

    it('should answer 404 when the transaction has no invoice', async () => {
      const { service, paddleClient } = makeService();
      paddleClient.getTransaction.mockResolvedValue({
        ...paidTransaction,
        status: 'past_due',
      });

      await expect(
        service.getInvoicePdfUrl(userId, transactionId),
      ).rejects.toBeInstanceOf(NotFoundException);
      expect(paddleClient.getInvoicePdfUrl).not.toHaveBeenCalled();
    });

    it('should answer 404 when the user has no customer', async () => {
      const { service, paddleClient } = makeService(null);

      await expect(
        service.getInvoicePdfUrl(userId, transactionId),
      ).rejects.toBeInstanceOf(NotFoundException);
      expect(paddleClient.getTransaction).not.toHaveBeenCalled();
    });

    it('should answer 404 when Paddle does not know the transaction', async () => {
      const { service, paddleClient } = makeService();
      paddleClient.getTransaction.mockRejectedValue(
        new ApiError(
          {
            type: 'request_error',
            code: 'not_found',
            detail: 'Not found',
          } as any,
          null,
        ),
      );

      await expect(
        service.getInvoicePdfUrl(userId, transactionId),
      ).rejects.toBeInstanceOf(NotFoundException);
    });
  });
});

describe('PaymentService.getUsageSummary', () => {
  it('returns dashboard usage summary from feature gating service', async () => {
    const userModel = {};
    const tierModel = {};
    const subscriptionModel = {};
    const billingCustomerModel = {};
    const paddleClient = {};
    const configService = {};
    const redisService = {
      getClient: jest.fn(),
    };
    const usageSummary = {
      tier: { id: 'tier-id', name: 'Free' },
      billingCycle: {
        start: new Date('2026-04-01T00:00:00.000Z'),
        end: new Date('2026-05-01T00:00:00.000Z'),
        source: 'default',
      },
      usage: {
        connected_accounts: { used: 1, limit: 1, remaining: 0 },
        scheduled_posts: { used: 0, limit: 3, remaining: 3 },
        credits: { used: 200, limit: 2000, remaining: 1800 },
      },
      artifactsCreated: { posts: 3, polls: 2, documents: 1 },
    };
    const featureGatingService = {
      getDashboardUsage: jest.fn().mockResolvedValue(usageSummary),
    };

    const service = new PaymentService(
      userModel as any,
      tierModel as any,
      subscriptionModel as any,
      billingCustomerModel as any,
      paddleClient as any,
      configService as any,
      redisService as any,
      featureGatingService as any,
    );
    const userId = new Types.ObjectId().toString();

    const result = await service.getUsageSummary(userId);

    expect(featureGatingService.getDashboardUsage).toHaveBeenCalledWith(userId);
    expect(result).toEqual(usageSummary);
  });
});

describe('PaymentService.handlePaddleWebhook (refunds)', () => {
  const makeService = (
    adjustment: Record<string, unknown>,
    eventType = 'adjustment.updated',
  ) => {
    const subscriptionModel = {
      findOne: jest.fn().mockReturnValue({
        lean: jest.fn().mockResolvedValue({
          paddleSubscriptionId: 'sub_123',
          status: SubscriptionStatus.ACTIVE,
        }),
      }),
      findOneAndUpdate: jest.fn().mockResolvedValue({}),
    };
    const unmarshal = jest.fn().mockResolvedValue({
      eventId: 'evt_1',
      eventType,
      data: adjustment,
    });
    const paddleClient = {
      getWebhooksHelper: jest.fn().mockReturnValue({ unmarshal }),
      cancelSubscriptionImmediately: jest.fn().mockResolvedValue(undefined),
    };
    const configService = { getOrThrow: jest.fn().mockReturnValue('secret') };
    const redisClient = {
      set: jest.fn().mockResolvedValue('OK'),
      del: jest.fn().mockResolvedValue(1),
    };
    const redisService = { getClient: jest.fn().mockReturnValue(redisClient) };

    const service = new PaymentService(
      {} as any,
      {} as any,
      subscriptionModel as any,
      {} as any,
      paddleClient as any,
      configService as any,
      redisService as any,
      {} as any,
    );

    return { service, mocks: { subscriptionModel, paddleClient, redisClient } };
  };

  const approvedFullRefund = {
    id: 'adj_1',
    action: 'refund',
    type: 'full',
    status: 'approved',
    subscriptionId: 'sub_123',
    transactionId: 'txn_1',
  };

  const send = (service: PaymentService) =>
    service.handlePaddleWebhook(Buffer.from('{}'), 'ts=1;h1=abc');

  it.each(['adjustment.created', 'adjustment.updated'])(
    'should cancel the subscription immediately when a full refund is approved (%s)',
    async (eventType) => {
      const { service, mocks } = makeService(approvedFullRefund, eventType);

      await expect(send(service)).resolves.toEqual({
        processed: true,
        duplicate: false,
        eventId: 'evt_1',
      });

      expect(mocks.subscriptionModel.findOne).toHaveBeenCalledWith({
        paddleSubscriptionId: 'sub_123',
      });
      expect(
        mocks.paddleClient.cancelSubscriptionImmediately,
      ).toHaveBeenCalledWith('sub_123');
      expect(mocks.subscriptionModel.findOneAndUpdate).toHaveBeenCalledWith(
        { paddleSubscriptionId: 'sub_123' },
        {
          $set: {
            status: SubscriptionStatus.CANCELED,
            cancelAtPeriodEnd: false,
          },
          $unset: {
            pendingTierId: '',
            pendingPriceId: '',
            pendingChangeAt: '',
          },
        },
        { new: true },
      );
    },
  );

  it.each([
    ['the refund is pending approval', { status: 'pending_approval' }],
    ['the refund was rejected', { status: 'rejected' }],
    ['the refund is partial', { type: 'partial' }],
    ['the adjustment is a credit', { action: 'credit' }],
    ['the adjustment is a chargeback', { action: 'chargeback' }],
  ])('should leave the subscription alone when %s', async (_, override) => {
    const { service, mocks } = makeService({
      ...approvedFullRefund,
      ...override,
    });

    await expect(send(service)).resolves.toMatchObject({ processed: true });

    expect(
      mocks.paddleClient.cancelSubscriptionImmediately,
    ).not.toHaveBeenCalled();
    expect(mocks.subscriptionModel.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it('should acknowledge without canceling when the refund has no subscription', async () => {
    const { service, mocks } = makeService({
      ...approvedFullRefund,
      subscriptionId: null,
    });

    await expect(send(service)).resolves.toMatchObject({ processed: true });

    expect(mocks.subscriptionModel.findOne).not.toHaveBeenCalled();
    expect(
      mocks.paddleClient.cancelSubscriptionImmediately,
    ).not.toHaveBeenCalled();
  });

  it('should acknowledge without canceling when the subscription is unknown', async () => {
    const { service, mocks } = makeService(approvedFullRefund);
    mocks.subscriptionModel.findOne.mockReturnValue({
      lean: jest.fn().mockResolvedValue(null),
    });

    await expect(send(service)).resolves.toMatchObject({ processed: true });

    expect(
      mocks.paddleClient.cancelSubscriptionImmediately,
    ).not.toHaveBeenCalled();
    expect(mocks.subscriptionModel.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it('should release the dedup key so Paddle retries when the cancel fails', async () => {
    const { service, mocks } = makeService(approvedFullRefund);
    mocks.paddleClient.cancelSubscriptionImmediately.mockRejectedValue(
      new Error('Paddle down'),
    );

    await expect(send(service)).rejects.toThrow('Paddle down');

    expect(mocks.redisClient.del).toHaveBeenCalledWith(
      'billing:webhook:paddle:id:evt_1',
    );
    expect(mocks.subscriptionModel.findOneAndUpdate).not.toHaveBeenCalled();
  });
});

describe('PaymentService plan changes', () => {
  const now = new Date('2026-12-01T12:00:00Z');
  const periodStart = new Date('2026-11-20T00:00:00Z');
  const periodEnd = new Date('2026-12-20T00:00:00Z');
  const STARTER_PRICE = 'pri_01starter0000000000000000a';
  const CREATOR_PRICE = 'pri_01creator0000000000000000b';
  const PRO_PRICE = 'pri_01prowriter00000000000000c';
  const CLEAR = { pendingTierId: '', pendingPriceId: '', pendingChangeAt: '' };

  const tiers = {
    starter: {
      _id: new Types.ObjectId(),
      name: 'Starter',
      monthlyPrice: 9.99,
      paddleMonthlyPriceId: STARTER_PRICE,
      isDefault: false,
    },
    creator: {
      _id: new Types.ObjectId(),
      name: 'Creator',
      monthlyPrice: 19.99,
      paddleMonthlyPriceId: CREATOR_PRICE,
      isDefault: false,
    },
    pro: {
      _id: new Types.ObjectId(),
      name: 'Pro Writer',
      monthlyPrice: 29.99,
      paddleMonthlyPriceId: PRO_PRICE,
      isDefault: false,
    },
  };
  const allTiers = Object.values(tiers);
  const byId = (id: unknown) =>
    allTiers.find((t) => t._id.equals(id as Types.ObjectId)) ?? null;

  const makeService = (subscriptionOverrides: Record<string, unknown> = {}) => {
    const subscription = {
      _id: new Types.ObjectId(),
      userId: new Types.ObjectId(),
      tierId: tiers.creator._id,
      status: SubscriptionStatus.ACTIVE,
      currentPeriodStart: periodStart,
      currentPeriodEnd: periodEnd,
      cancelAtPeriodEnd: false,
      paddleSubscriptionId: 'sub_123',
      ...subscriptionOverrides,
    };
    const subscriptionModel = {
      findOne: jest.fn().mockImplementation(() => {
        const result = Promise.resolve(subscription);
        return {
          lean: jest.fn().mockReturnValue(result),
          sort: jest.fn().mockReturnValue({
            lean: jest.fn().mockReturnValue(result),
          }),
        };
      }),
      find: jest.fn().mockReturnValue({
        lean: jest.fn().mockResolvedValue([subscription]),
      }),
      findOneAndUpdate: jest.fn().mockResolvedValue({}),
    };
    const tierModel = {
      findById: jest.fn().mockImplementation((id: unknown) => ({
        lean: jest.fn().mockResolvedValue(byId(id)),
      })),
      findOne: jest
        .fn()
        .mockImplementation(
          (query: {
            paddleMonthlyPriceId?: string;
            $or?: { paddleMonthlyPriceId?: string }[];
          }) => {
            const price =
              query.paddleMonthlyPriceId ??
              query.$or?.[0]?.paddleMonthlyPriceId;
            return {
              lean: jest
                .fn()
                .mockResolvedValue(
                  allTiers.find((t) => t.paddleMonthlyPriceId === price) ??
                    null,
                ),
            };
          },
        ),
    };
    const paddleClient = {
      changeSubscriptionPrice: jest
        .fn()
        .mockResolvedValue({ updatedAt: '2026-12-01T12:00:01Z' }),
    };

    const configService = {};
    const redisService = {};
    const billingCustomerModel = {};

    const service = new PaymentService(
      {} as any,
      tierModel as any,
      subscriptionModel as any,
      billingCustomerModel as any,
      paddleClient as any,
      configService as any,
      redisService as any,
      {} as any,
    );

    return {
      service,
      subscription,
      mocks: {
        subscriptionModel,
        tierModel,
        paddleClient,
        configService,
        redisService,
        billingCustomerModel,
      },
    };
  };

  beforeEach(() => jest.useFakeTimers().setSystemTime(now));
  afterEach(() => jest.useRealTimers());

  describe('changePlan', () => {
    it('should charge the prorated difference and switch the tier now when upgrading', async () => {
      const { service, subscription, mocks } = makeService();

      const summary = await service.changePlan(
        subscription.userId.toString(),
        PRO_PRICE,
      );

      expect(mocks.paddleClient.changeSubscriptionPrice).toHaveBeenCalledWith(
        'sub_123',
        PRO_PRICE,
        'prorated_immediately',
      );
      expect(mocks.subscriptionModel.findOneAndUpdate).toHaveBeenCalledWith(
        { userId: expect.any(Types.ObjectId) },
        {
          $set: {
            tierId: tiers.pro._id,
            paddleUpdatedAt: new Date('2026-12-01T12:00:01Z'),
          },
          $unset: CLEAR,
        },
      );
      expect(summary).toHaveProperty('pendingDowngrade');
    });

    it('should save the downgrade as pending without calling Paddle when the renewal is more than an hour away', async () => {
      const { service, subscription, mocks } = makeService();

      await service.changePlan(subscription.userId.toString(), STARTER_PRICE);

      expect(mocks.paddleClient.changeSubscriptionPrice).not.toHaveBeenCalled();
      expect(mocks.subscriptionModel.findOneAndUpdate).toHaveBeenCalledWith(
        { userId: expect.any(Types.ObjectId) },
        {
          $set: {
            pendingTierId: tiers.starter._id,
            pendingPriceId: STARTER_PRICE,
            pendingChangeAt: periodEnd,
          },
        },
      );
    });

    it('should switch the price without billing right away when the renewal is within the hour', async () => {
      const { service, subscription, mocks } = makeService({
        currentPeriodEnd: new Date(now.getTime() + 30 * 60_000),
      });

      await service.changePlan(subscription.userId.toString(), STARTER_PRICE);

      expect(mocks.paddleClient.changeSubscriptionPrice).toHaveBeenCalledWith(
        'sub_123',
        STARTER_PRICE,
        'do_not_bill',
      );
      expect(mocks.subscriptionModel.findOneAndUpdate).toHaveBeenLastCalledWith(
        { _id: subscription._id, pendingPriceId: STARTER_PRICE },
        {
          $set: {
            tierId: tiers.starter._id,
            paddleUpdatedAt: new Date('2026-12-01T12:00:01Z'),
          },
          $unset: CLEAR,
        },
      );
    });

    it('should refuse a downgrade when the subscription is set to end', async () => {
      const { service, subscription, mocks } = makeService({
        cancelAtPeriodEnd: true,
      });

      await expect(
        service.changePlan(subscription.userId.toString(), STARTER_PRICE),
      ).rejects.toBeInstanceOf(ConflictException);
      expect(mocks.subscriptionModel.findOneAndUpdate).not.toHaveBeenCalled();
    });

    it('should refuse the plan the user is already on', async () => {
      const { service, subscription } = makeService();

      await expect(
        service.changePlan(subscription.userId.toString(), CREATOR_PRICE),
      ).rejects.toThrow('You are already on this plan.');
    });

    it('should refuse when the last payment failed', async () => {
      const { service, subscription, mocks } = makeService({
        status: SubscriptionStatus.PAST_DUE,
      });

      await expect(
        service.changePlan(subscription.userId.toString(), PRO_PRICE),
      ).rejects.toBeInstanceOf(ConflictException);
      expect(mocks.paddleClient.changeSubscriptionPrice).not.toHaveBeenCalled();
    });

    it('should refuse when the user has no paid subscription', async () => {
      const { service, subscription } = makeService({
        status: SubscriptionStatus.CANCELED,
      });

      await expect(
        service.changePlan(subscription.userId.toString(), PRO_PRICE),
      ).rejects.toBeInstanceOf(ConflictException);
    });

    it('should reject a price that belongs to no active tier', async () => {
      const { service, subscription } = makeService();

      await expect(
        service.changePlan(
          subscription.userId.toString(),
          'pri_01unknown00000000000000000',
        ),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('should leave the plan unchanged and answer 422 when Paddle refuses the upgrade', async () => {
      const { service, subscription, mocks } = makeService();
      mocks.paddleClient.changeSubscriptionPrice.mockRejectedValue(
        new ApiError(
          {
            type: 'request_error',
            code: 'subscription_payment_declined',
            detail: 'Payment declined',
            documentation_url: '',
          },
          null,
        ),
      );

      await expect(
        service.changePlan(subscription.userId.toString(), PRO_PRICE),
      ).rejects.toBeInstanceOf(UnprocessableEntityException);
      expect(mocks.subscriptionModel.findOneAndUpdate).not.toHaveBeenCalled();
    });
  });

  describe('cancelPendingDowngrade', () => {
    it('should clear the pending downgrade', async () => {
      const { service, subscription, mocks } = makeService();

      await service.cancelPendingDowngrade(subscription.userId.toString());

      expect(mocks.subscriptionModel.findOneAndUpdate).toHaveBeenCalledWith(
        { userId: expect.any(Types.ObjectId) },
        { $unset: CLEAR },
      );
    });
  });

  describe('applyDueDowngrades', () => {
    it('should switch every downgrade whose renewal is within the hour', async () => {
      const { service, subscription, mocks } = makeService({
        pendingTierId: tiers.starter._id,
        pendingPriceId: STARTER_PRICE,
        pendingChangeAt: periodEnd,
      });

      await expect(service.applyDueDowngrades(now)).resolves.toEqual({
        applied: 1,
        failed: 0,
      });

      expect(mocks.subscriptionModel.find).toHaveBeenCalledWith({
        pendingPriceId: { $exists: true },
        status: SubscriptionStatus.ACTIVE,
        cancelAtPeriodEnd: { $ne: true },
        currentPeriodEnd: {
          $gt: now,
          $lte: new Date(now.getTime() + 60 * 60 * 1000),
        },
      });
      expect(mocks.paddleClient.changeSubscriptionPrice).toHaveBeenCalledWith(
        'sub_123',
        STARTER_PRICE,
        'do_not_bill',
      );
      expect(mocks.subscriptionModel.findOneAndUpdate).toHaveBeenCalledWith(
        { _id: subscription._id, pendingPriceId: STARTER_PRICE },
        {
          $set: {
            tierId: tiers.starter._id,
            paddleUpdatedAt: new Date('2026-12-01T12:00:01Z'),
          },
          $unset: CLEAR,
        },
      );
    });

    it('should count a failure and keep the downgrade pending when Paddle fails', async () => {
      const { service, mocks } = makeService({
        pendingTierId: tiers.starter._id,
        pendingPriceId: STARTER_PRICE,
        pendingChangeAt: periodEnd,
      });
      mocks.paddleClient.changeSubscriptionPrice.mockRejectedValue(
        new Error('fetch failed'),
      );

      await expect(service.applyDueDowngrades(now)).resolves.toEqual({
        applied: 0,
        failed: 1,
      });
      expect(mocks.subscriptionModel.findOneAndUpdate).not.toHaveBeenCalled();
    });
  });

  describe('getBillingSummary', () => {
    it('should report the pending downgrade and when it takes effect', async () => {
      const { service, subscription } = makeService({
        pendingTierId: tiers.starter._id,
        pendingPriceId: STARTER_PRICE,
        pendingChangeAt: periodEnd,
      });

      await expect(
        service.getBillingSummary(subscription.userId.toString()),
      ).resolves.toMatchObject({
        tier: { name: 'Creator' },
        cancelAtPeriodEnd: false,
        pendingDowngrade: {
          tier: { id: tiers.starter._id.toString(), name: 'Starter' },
          effectiveAt: periodEnd,
        },
      });
    });
  });

  describe('handlePaddleWebhook (subscription sync)', () => {
    const send = (
      service: PaymentService,
      mocks: ReturnType<typeof makeService>['mocks'],
      data: Record<string, unknown>,
    ) => {
      Object.assign(mocks.paddleClient, {
        getWebhooksHelper: jest.fn().mockReturnValue({
          unmarshal: jest.fn().mockResolvedValue({
            eventId: 'evt_9',
            eventType: 'subscription.updated',
            data,
          }),
        }),
      });
      Object.assign(mocks.configService, {
        getOrThrow: jest.fn().mockReturnValue('secret'),
      });
      Object.assign(mocks.redisService, {
        getClient: jest.fn().mockReturnValue({
          set: jest.fn().mockResolvedValue('OK'),
          del: jest.fn(),
        }),
      });
      Object.assign(mocks.billingCustomerModel, {
        findOneAndUpdate: jest.fn().mockResolvedValue({}),
      });
      return service.handlePaddleWebhook(Buffer.from('{}'), 'sig');
    };

    const event = (overrides: Record<string, unknown> = {}) => ({
      id: 'sub_123',
      status: 'active',
      customData: { userId: new Types.ObjectId().toString() },
      customerId: 'ctm_1',
      updatedAt: '2026-12-01T10:00:00Z',
      currentBillingPeriod: {
        startsAt: periodStart.toISOString(),
        endsAt: periodEnd.toISOString(),
      },
      scheduledChange: null,
      items: [{ price: { id: CREATOR_PRICE } }],
      ...overrides,
    });

    it('should ignore an event older than the version already applied', async () => {
      const { service, mocks } = makeService({
        paddleUpdatedAt: new Date('2026-12-01T11:00:00Z'),
      });

      await send(service, mocks, event());

      expect(mocks.subscriptionModel.findOneAndUpdate).not.toHaveBeenCalled();
    });

    it('should clear the pending downgrade when the event shows the new price', async () => {
      const { service, mocks } = makeService({
        pendingTierId: tiers.starter._id,
        pendingPriceId: STARTER_PRICE,
        pendingChangeAt: periodEnd,
      });

      await send(
        service,
        mocks,
        event({ items: [{ price: { id: STARTER_PRICE } }] }),
      );

      expect(mocks.subscriptionModel.findOneAndUpdate).toHaveBeenCalledWith(
        { userId: expect.any(Types.ObjectId) },
        expect.objectContaining({
          $set: expect.objectContaining({ tierId: tiers.starter._id }),
          $unset: CLEAR,
        }),
        { upsert: true, new: true },
      );
    });

    it('should keep the pending downgrade and move it to the next renewal when a renewal missed it', async () => {
      const nextEnd = new Date('2027-01-20T00:00:00Z');
      const { service, mocks } = makeService({
        pendingTierId: tiers.starter._id,
        pendingPriceId: STARTER_PRICE,
        pendingChangeAt: periodStart,
      });

      await send(
        service,
        mocks,
        event({
          currentBillingPeriod: {
            startsAt: periodEnd.toISOString(),
            endsAt: nextEnd.toISOString(),
          },
        }),
      );

      expect(mocks.subscriptionModel.findOneAndUpdate).toHaveBeenCalledWith(
        { userId: expect.any(Types.ObjectId) },
        {
          $set: expect.objectContaining({ pendingChangeAt: nextEnd }),
        },
        { upsert: true, new: true },
      );
    });
  });
});
