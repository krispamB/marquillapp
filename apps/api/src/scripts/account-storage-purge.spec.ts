import {
  parseAccountPurgeArgs,
  purgeAccountStorage,
} from './account-storage-purge';

const makeStore = () => ({
  findUserId: jest.fn().mockResolvedValue('user-1'),
  listArtifacts: jest.fn().mockResolvedValue([
    { id: 'live', type: 'DOCUMENT', deleted: false, purged: false, bytes: 10 },
    { id: 'gone', type: 'DOCUMENT', deleted: true, purged: true, bytes: 0 },
  ]),
  countObjects: jest.fn().mockResolvedValue(3),
  purge: jest.fn().mockResolvedValue(undefined),
  deleteObjects: jest.fn().mockResolvedValue(undefined),
  usedBytes: jest.fn().mockResolvedValue(10),
  resetCounter: jest.fn().mockResolvedValue(undefined),
});

describe('parseAccountPurgeArgs', () => {
  it('should default to a dry run and reject anything unknown', () => {
    expect(parseAccountPurgeArgs(['--user', 'a@b.com'])).toEqual({
      user: 'a@b.com',
      apply: false,
    });
    expect(() => parseAccountPurgeArgs(['--user', 'a', '--aply'])).toThrow(
      'Unknown argument',
    );
    expect(() => parseAccountPurgeArgs(['--apply'])).toThrow('--user');
    expect(() => parseAccountPurgeArgs(['--user', '--apply'])).toThrow(
      '--user',
    );
  });
});

describe('purgeAccountStorage', () => {
  it('should delete nothing on a dry run', async () => {
    const store = makeStore();

    await expect(
      purgeAccountStorage(store, { user: 'user-1', apply: false }),
    ).resolves.toMatchObject({ artifacts: 2, objects: 6 });

    expect(store.purge).not.toHaveBeenCalled();
    expect(store.deleteObjects).not.toHaveBeenCalled();
    expect(store.resetCounter).not.toHaveBeenCalled();
  });

  it("should purge every Artifact's objects and zero the counter when applying", async () => {
    const store = makeStore();

    await purgeAccountStorage(store, { user: 'user-1', apply: true });

    expect(store.purge.mock.calls).toEqual([['user-1', 'live']]);
    expect(store.deleteObjects.mock.calls).toEqual([['live'], ['gone']]);
    expect(store.resetCounter).toHaveBeenCalledWith('user-1');
  });

  it('should keep the counter when an Artifact could not be purged', async () => {
    const store = makeStore();
    store.purge.mockRejectedValue(new Error('R2 is down'));

    await expect(
      purgeAccountStorage(store, { user: 'user-1', apply: true }),
    ).resolves.toMatchObject({ failedArtifactIds: ['live'] });

    expect(store.resetCounter).not.toHaveBeenCalled();
  });
});
