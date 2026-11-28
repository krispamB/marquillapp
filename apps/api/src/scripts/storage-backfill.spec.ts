import { backfillStorage } from './storage-backfill';

const reconciled = (
  userId: string,
  previousUsedBytes: number | null,
  usedBytes: number,
) => ({
  userId,
  previousUsedBytes,
  usedBytes,
  driftBytes: usedBytes - (previousUsedBytes ?? 0),
  versionsMeasured: previousUsedBytes === usedBytes ? 0 : 2,
  applied: true,
});

describe('backfillStorage', () => {
  it('should reconcile every user, total what they store, and carry on past a failure', async () => {
    const store = {
      listUserIds: jest.fn().mockResolvedValue(['a', 'b', 'c']),
      reconcileUser: jest
        .fn()
        .mockResolvedValueOnce(reconciled('a', null, 5_000))
        .mockRejectedValueOnce(new Error('R2 timeout'))
        .mockResolvedValueOnce(reconciled('c', 700, 700)),
    };

    await expect(backfillStorage(store, { apply: true })).resolves.toEqual({
      applied: true,
      users: 3,
      usersWithDrift: 1,
      totalBytes: 5_700,
      versionsMeasured: 2,
      failedUserIds: ['b'],
    });
    expect(store.reconcileUser).toHaveBeenCalledTimes(3);
    expect(store.reconcileUser).toHaveBeenCalledWith('a', { apply: true });
  });

  it('should only report when not applying', async () => {
    const store = {
      listUserIds: jest.fn().mockResolvedValue(['a']),
      reconcileUser: jest.fn().mockResolvedValue(reconciled('a', 0, 10)),
    };

    await backfillStorage(store, { apply: false });

    expect(store.reconcileUser).toHaveBeenCalledWith('a', { apply: false });
  });
});
