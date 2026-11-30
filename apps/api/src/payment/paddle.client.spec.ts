import { PaddleClient } from './paddle.client';

describe('PaddleClient', () => {
  const makeClient = () => {
    const next = jest.fn().mockResolvedValue([{ id: 'txn_1' }]);
    const list = jest.fn().mockReturnValue({ next });
    const client = Object.create(PaddleClient.prototype) as PaddleClient;
    Object.assign(client, { paddle: { transactions: { list } } });
    return { client, mocks: { list, next } };
  };

  describe('listRecentTransactions', () => {
    it('should ask for one page of real charges for that customer when listing', async () => {
      const { client, mocks } = makeClient();

      await expect(
        client.listRecentTransactions({ customerId: 'ctm_123' }),
      ).resolves.toEqual([{ id: 'txn_1' }]);

      expect(mocks.list).toHaveBeenCalledWith({
        customerId: ['ctm_123'],
        status: ['billed', 'paid', 'completed', 'past_due', 'canceled'],
        orderBy: 'created_at[DESC]',
        perPage: 30,
      });
      expect(mocks.next).toHaveBeenCalledTimes(1);
    });
  });

  describe('cancelSubscriptionImmediately', () => {
    const makeSubscriptionsClient = (status: string) => {
      const get = jest.fn().mockResolvedValue({ id: 'sub_123', status });
      const cancel = jest.fn().mockResolvedValue({});
      const client = Object.create(PaddleClient.prototype) as PaddleClient;
      Object.assign(client, { paddle: { subscriptions: { get, cancel } } });
      return { client, mocks: { get, cancel } };
    };

    it('should cancel effective immediately when the subscription is active', async () => {
      const { client, mocks } = makeSubscriptionsClient('active');

      await client.cancelSubscriptionImmediately('sub_123');

      expect(mocks.cancel).toHaveBeenCalledWith('sub_123', {
        effectiveFrom: 'immediately',
      });
    });

    it('should not call cancel when Paddle already canceled the subscription', async () => {
      const { client, mocks } = makeSubscriptionsClient('canceled');

      await client.cancelSubscriptionImmediately('sub_123');

      expect(mocks.get).toHaveBeenCalledWith('sub_123');
      expect(mocks.cancel).not.toHaveBeenCalled();
    });
  });

  describe('changeSubscriptionPrice', () => {
    it('should replace the only item and keep the subscription unchanged when payment fails', async () => {
      const update = jest.fn().mockResolvedValue({ id: 'sub_123' });
      const client = Object.create(PaddleClient.prototype) as PaddleClient;
      Object.assign(client, { paddle: { subscriptions: { update } } });

      await client.changeSubscriptionPrice(
        'sub_123',
        'pri_new',
        'prorated_immediately',
      );

      expect(update).toHaveBeenCalledWith('sub_123', {
        items: [{ priceId: 'pri_new', quantity: 1 }],
        prorationBillingMode: 'prorated_immediately',
        onPaymentFailure: 'prevent_change',
      });
    });
  });
});
