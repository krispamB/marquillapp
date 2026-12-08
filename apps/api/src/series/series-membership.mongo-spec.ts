import 'dotenv/config';
import { randomUUID } from 'node:crypto';
import os from 'node:os';
import mongoose, { Connection, Model, Types } from 'mongoose';
import {
  Artifact,
  ArtifactSchema,
  ArtifactType,
  VersionStatus,
} from '../database/schemas/artifact.schema';
import {
  ConnectedAccount,
  ConnectedAccountSchema,
} from '../database/schemas/connected-account.schema';
import {
  MemoryEntrySchema,
  MemoryEntryStatus,
  StoredMemoryEntry,
} from '../database/schemas/memory-entry.schema';
import type {
  MemoryEntryJob,
  MemoryEntryQueue,
} from '../workflow/memory-entry.queue';
import { SeriesEntriesService } from './series-entries.service';
import { SeriesMemoryService } from './series-memory.service';
import { Post, PostSchema, PostStatus } from '../database/schemas/post.schema';
import { Series, SeriesSchema } from '../database/schemas/series.schema';
import { User, UserSchema } from '../database/schemas/user.schema';
import { SeriesMembershipService } from './series-membership.service';
import { SeriesUpcomingService } from './series-upcoming.service';
import { SeriesService } from './series.service';

/**
 * What mocks cannot show about Series membership: the transactions, and that
 * Mongoose leaves `updatedAt` alone. Not part of `bun run check`; run it with
 * the compose Mongo up: `bun run test:mongo` (reads `MONGO_URI` from `.env`).
 *
 * It works in a database of its own, which it drops at the end.
 */
const MONGO_URI = process.env.MONGO_URI;
if (!MONGO_URI) {
  throw new Error(
    'test:mongo needs a Mongo replica set: start `docker compose up -d` and keep MONGO_URI in apps/api/.env',
  );
}

describe('Series membership against Mongo', () => {
  const owner = new Types.ObjectId();
  const stranger = new Types.ObjectId();
  const LAST_EDIT = new Date('2026-01-02T03:04:05.000Z');
  let connection: Connection;
  let artifacts: Model<Artifact>;
  let seriesModel: Model<Series>;
  let posts: Model<Post>;
  let membership: SeriesMembershipService;
  let series: SeriesService;
  let memory: SeriesMemoryService;
  let timeline: SeriesEntriesService;
  let entries: Model<StoredMemoryEntry>;
  const enqueue = jest
    .fn<Promise<void>, [MemoryEntryJob]>()
    .mockResolvedValue(undefined);
  const queue = { enqueue } as unknown as MemoryEntryQueue;

  beforeAll(async () => {
    connection = await mongoose
      .createConnection(MONGO_URI, {
        dbName: `series_test_${randomUUID()}`,
        // The driver loads this with import(), which Jest does not allow.
        runtimeAdapters: { os },
      })
      .asPromise();
    artifacts = connection.model(
      Artifact.name,
      ArtifactSchema,
    ) as unknown as Model<Artifact>;
    seriesModel = connection.model(
      Series.name,
      SeriesSchema,
    ) as unknown as Model<Series>;
    posts = connection.model(Post.name, PostSchema) as unknown as Model<Post>;
    const users = connection.model(
      User.name,
      UserSchema,
    ) as unknown as Model<User>;
    const accounts = connection.model(
      ConnectedAccount.name,
      ConnectedAccountSchema.clone().set('autoIndex', false),
    ) as unknown as Model<ConnectedAccount>;
    entries = connection.model(
      StoredMemoryEntry.name,
      MemoryEntrySchema,
    ) as unknown as Model<StoredMemoryEntry>;
    await Promise.all([
      artifacts.init(),
      seriesModel.init(),
      posts.init(),
      entries.init(),
      accounts.init(),
    ]);
    memory = new SeriesMemoryService(
      artifacts,
      seriesModel,
      posts,
      entries,
      connection,
      queue,
    );
    timeline = new SeriesEntriesService(
      entries,
      seriesModel,
      artifacts,
      posts,
      accounts,
      queue,
      connection,
    );
    membership = new SeriesMembershipService(
      artifacts,
      seriesModel,
      connection,
      memory,
      queue,
    );
    series = new SeriesService(
      seriesModel,
      users,
      connection,
      membership,
      new SeriesUpcomingService(artifacts, posts),
      timeline,
      entries,
    );
  });

  afterAll(async () => {
    if (connection) {
      await connection.dropDatabase();
      await connection.close();
    }
  });

  const addSeries = async (name: string, user = owner) =>
    (await seriesModel.create({ user, name }))._id.toString();

  const addArtifact = async (fields: Record<string, unknown> = {}) => {
    const created = new artifacts({
      user: owner,
      type: ArtifactType.POST,
      source: { prompt: 'Ship it', withResearch: false },
      createdAt: LAST_EDIT,
      updatedAt: LAST_EDIT,
      ...fields,
    });
    await created.save({ timestamps: false });
    return created._id.toString();
  };
  const read = (id: string) =>
    artifacts.findById(id).lean<Artifact & { updatedAt: Date }>().orFail();
  const seriesOf = async (id: string) => (await read(id)).series?.toString();

  const publish = (
    id: string,
    iso: string,
    fields: Partial<
      Pick<Post, 'channelPostId' | 'status' | 'scheduledAt'>
    > = {},
  ): Promise<Post> =>
    posts.create({
      user: owner,
      connectedAccount: new Types.ObjectId(),
      artifacts: [{ artifact: new Types.ObjectId(id), version: 1 }],
      status: PostStatus.PUBLISHED,
      publishedAt: new Date(iso),
      ...fields,
    });
  const entryFor = (id: string): Promise<StoredMemoryEntry | null> =>
    entries
      .findOne({ artifact: new Types.ObjectId(id) })
      .lean<StoredMemoryEntry>()
      .exec();
  const user = owner.toString();

  beforeEach(() => enqueue.mockClear());

  it('should create on join, preserve edits on a move, and remove on leaving', async () => {
    const first = await addSeries('First');
    const second = await addSeries('Second');
    const id = await addArtifact();
    const post = await publish(id, '2026-01-12');

    await expect(membership.change(user, id, first)).resolves.toMatchObject({
      series: { id: first, hasEntry: true },
    });
    const created = await entryFor(id);
    expect(created).toMatchObject({
      series: new Types.ObjectId(first),
      source: { post: post._id, version: 1 },
      status: MemoryEntryStatus.WRITING,
      publishedAt: post.publishedAt,
    });
    expect(enqueue).toHaveBeenCalledTimes(1);
    expect(enqueue).toHaveBeenCalledWith({
      entryId: created?._id.toString(),
      writeId: created?.writeId,
    });
    const editedAt = new Date();
    await entries.updateOne(
      { _id: created?._id },
      {
        status: MemoryEntryStatus.WRITTEN,
        whatItSaid: 'User text',
        editedAt,
      },
    );

    await membership.change(user, id, second);
    expect(await entryFor(id)).toMatchObject({
      _id: created?._id,
      series: new Types.ObjectId(second),
      status: MemoryEntryStatus.WRITTEN,
      whatItSaid: 'User text',
      editedAt,
    });
    expect(
      (await series.findArtifactRefs(user, [await read(id)])).get(id),
    ).toMatchObject({ hasEntry: true });
    expect(enqueue).toHaveBeenCalledTimes(1);

    await membership.change(user, id, null);
    expect(await entryFor(id)).toBeNull();
    expect((await read(id)).updatedAt).toEqual(LAST_EDIT);
  });

  it('should replace a deleted marker when the Artifact moves to another Series', async () => {
    const first = await addSeries('First');
    const second = await addSeries('Second');
    const id = await addArtifact();
    await publish(id, '2026-01-12');
    await membership.change(user, id, first);
    const marker = await entryFor(id);
    await entries.updateOne(
      { _id: marker?._id },
      { status: MemoryEntryStatus.DELETED },
    );

    expect(
      (await series.findArtifactRefs(user, [await read(id)])).get(id),
    ).toMatchObject({ hasEntry: false });
    await membership.change(user, id, second);
    const replacement = await entryFor(id);
    expect(replacement).toMatchObject({
      status: MemoryEntryStatus.WRITING,
      series: new Types.ObjectId(second),
    });
    expect(replacement?._id).not.toEqual(marker?._id);
    expect(enqueue).toHaveBeenCalledTimes(2);
  });

  it('should keep the first write and derive both publications when cross-posted', async () => {
    const seriesId = await addSeries('Cross-posted');
    const id = await addArtifact({ series: new Types.ObjectId(seriesId) });
    const first = await publish(id, '2026-01-12', {
      channelPostId: 'urn:li:share:123',
    });
    await Promise.all([
      memory.sync(new Types.ObjectId(id)),
      memory.sync(new Types.ObjectId(id)),
    ]);
    const written = await entryFor(id);
    expect(written?.source?.post).toEqual(first._id);
    expect(enqueue).toHaveBeenCalledTimes(1);
    const second = await publish(id, '2026-01-13');
    await memory.sync(new Types.ObjectId(id));

    expect(await entryFor(id)).toEqual(written);
    expect(enqueue).toHaveBeenCalledTimes(1);
    const page = await timeline.list(user, seriesId);
    expect(page).toMatchObject({
      page: 1,
      pages: 1,
      data: [
        {
          status: MemoryEntryStatus.WRITING,
          artifact: { id, deleted: false },
          publishedAt: '2026-01-12T00:00:00.000Z',
          publications: [
            {
              postId: first._id.toString(),
              url: 'https://www.linkedin.com/feed/update/urn:li:share:123/',
            },
            { postId: second._id.toString(), accountName: 'LinkedIn account' },
          ],
        },
      ],
    });
  });

  it('should retry with a fresh write ID when the pinned content can be read', async () => {
    const seriesId = await addSeries('Retry');
    const id = await addArtifact({
      series: new Types.ObjectId(seriesId),
      versions: [
        {
          version: 1,
          status: VersionStatus.READY,
          content: { commentary: 'Approved text' },
        },
      ],
    });
    await publish(id, '2026-01-12');
    await memory.sync(new Types.ObjectId(id));
    const original = await entries
      .findOneAndUpdate(
        { artifact: new Types.ObjectId(id) },
        { status: MemoryEntryStatus.FAILED },
      )
      .orFail();
    const entryId = original._id.toString();

    expect(await timeline.get(user, seriesId, entryId)).toMatchObject({
      canRetry: true,
    });
    const results = await Promise.allSettled([
      timeline.retry(user, seriesId, entryId),
      timeline.retry(user, seriesId, entryId),
    ]);

    const winner = results.find((result) => result.status === 'fulfilled');
    const loser = results.find((result) => result.status === 'rejected');
    expect(winner?.value).toMatchObject({
      id: entryId,
      status: MemoryEntryStatus.WRITING,
      canRetry: false,
    });
    expect(loser?.reason).toMatchObject({
      response: { code: 'series.entry_not_failed' },
    });
    const retried = await entryFor(id);
    expect(retried?.writeId).not.toBe(original.writeId);
    expect(enqueue).toHaveBeenCalledTimes(2);
    expect(enqueue).toHaveBeenLastCalledWith({
      entryId,
      writeId: retried?.writeId,
    });
  });

  it('should count and list only visible markers, and keep ordinary entries in Trash', async () => {
    const seriesId = await addSeries('Counts');
    const seriesRef = new Types.ObjectId(seriesId);
    const row = async (
      date: string,
      status: MemoryEntryStatus,
      deletedAt?: Date,
    ) => {
      const id = await addArtifact({
        series: seriesRef,
        ...(deletedAt ? { deletedAt } : {}),
      });
      await publish(id, date);
      await memory.sync(new Types.ObjectId(id));
      await entries.updateOne({ artifact: new Types.ObjectId(id) }, { status });
      return id;
    };
    const failed = await row(
      '2026-01-12',
      MemoryEntryStatus.FAILED,
      new Date(),
    );
    const visible = await row('2026-01-13', MemoryEntryStatus.DELETED);
    await row('2026-01-14', MemoryEntryStatus.DELETED, new Date());
    const last = await row('2026-01-15', MemoryEntryStatus.WRITTEN);
    const removed = await row('2026-01-16', MemoryEntryStatus.DELETED);
    await posts.deleteOne({
      'artifacts.artifact': new Types.ObjectId(removed),
    });
    await memory.sync(new Types.ObjectId(removed));
    expect(await entryFor(removed)).not.toHaveProperty('publishedAt');

    const scheduled = await addArtifact({ series: seriesRef });
    await publish(scheduled, '2026-01-20', {
      status: PostStatus.SCHEDULED,
      scheduledAt: new Date('2027-01-20'),
    });
    expect(
      (await timeline.list(user, seriesId)).data.map(
        (entry) => entry.artifact?.id,
      ),
    ).toEqual([last, visible, failed]);
    expect(await series.get(user, seriesId)).toMatchObject({
      entryCount: 2,
      pastedCount: 0,
      reads: { read: 1, skipped: 1, scheduled: 1 },
    });
    expect(
      (await series.list(user)).find(({ id }) => id === seriesId),
    ).toMatchObject({
      postCount: 3,
      failedCount: 1,
      lastPublishedAt: new Date('2026-01-15'),
    });
  });

  it('should join, move and take out without touching updatedAt', async () => {
    const releases = await addSeries('Weekly releases');
    const calls = await addSeries('Customer calls');
    const id = await addArtifact();
    const user = owner.toString();

    await expect(membership.change(user, id, releases)).resolves.toEqual({
      id,
      series: { id: releases, name: 'Weekly releases', hasEntry: false },
    });
    await membership.change(user, id, calls);
    expect(await seriesOf(id)).toBe(calls);
    await expect(membership.change(user, id, null)).resolves.toEqual({ id });

    const stored = await read(id);
    expect(stored).not.toHaveProperty('series');
    expect(stored.updatedAt).toEqual(LAST_EDIT);
  });

  it('should leave the Artifact where it was when it cannot join', async () => {
    const home = await addSeries('Weekly releases');
    const theirs = await addSeries('Not yours', stranger);
    const series = new Types.ObjectId(home);
    const id = await addArtifact({ series });
    const trashed = await addArtifact({ series, deletedAt: new Date() });
    const user = owner.toString();

    for (const unknown of [theirs, new Types.ObjectId().toString(), 'nope']) {
      await expect(membership.change(user, id, unknown)).rejects.toMatchObject({
        status: 404,
      });
    }
    await expect(
      membership.change(stranger.toString(), id, theirs),
    ).rejects.toMatchObject({ status: 404 });
    await expect(membership.change(user, trashed, null)).rejects.toMatchObject({
      status: 404,
    });
    expect(await seriesOf(id)).toBe(home);
    expect(await seriesOf(trashed)).toBe(home);
  });

  it('should take every Artifact out when the Series is deleted, Trash included', async () => {
    const doomed = new Types.ObjectId(await addSeries('Weekly releases'));
    const other = await addSeries('Customer calls');
    const live = await addArtifact({ series: doomed });
    const trashed = await addArtifact({
      series: doomed,
      deletedAt: new Date(),
    });
    const elsewhere = await addArtifact({ series: new Types.ObjectId(other) });

    await publish(live, '2026-01-12');
    await publish(trashed, '2026-01-13');
    await memory.sync(new Types.ObjectId(live));
    await memory.sync(new Types.ObjectId(trashed));
    expect(await entries.countDocuments({ series: doomed })).toBe(2);

    await series.delete(owner.toString(), doomed.toString());
    expect(await entries.countDocuments({ series: doomed })).toBe(0);
    expect(
      await posts.countDocuments({
        'artifacts.artifact': {
          $in: [live, trashed].map((id) => new Types.ObjectId(id)),
        },
      }),
    ).toBe(2);

    for (const id of [live, trashed]) {
      const stored = await read(id);
      expect(stored).not.toHaveProperty('series');
      expect(stored.updatedAt).toEqual(LAST_EDIT);
    }
    expect(await seriesOf(elsewhere)).toBe(other);
  });

  it('should delete nothing when clearing the Artifacts fails', async () => {
    const id = await addSeries('Weekly releases');
    const artifact = await addArtifact({ series: new Types.ObjectId(id) });
    const clear = membership.clear.bind(
      membership,
    ) as SeriesMembershipService['clear'];
    jest.spyOn(membership, 'clear').mockImplementationOnce(async (...args) => {
      await clear(...args);
      throw new Error('connection lost');
    });

    await expect(series.delete(owner.toString(), id)).rejects.toThrow(
      'connection lost',
    );

    expect(await seriesModel.exists({ _id: id })).not.toBeNull();
    expect(await seriesOf(artifact)).toBe(id);
  });

  it('should leave no Artifact in a Series deleted while it was joining', async () => {
    const user = owner.toString();
    for (let round = 0; round < 10; round += 1) {
      const id = await addSeries('Weekly releases');
      const joining = await Promise.all(
        Array.from({ length: 3 }, () => addArtifact()),
      );

      await Promise.allSettled([
        ...joining.map((artifact) => membership.change(user, artifact, id)),
        series.delete(user, id),
      ]);

      expect(await seriesModel.exists({ _id: id })).toBeNull();
      expect(
        await artifacts.countDocuments({ series: new Types.ObjectId(id) }),
      ).toBe(0);
    }
  });

  it('should list scheduled Artifacts by date, then drafts, oldest first', async () => {
    const id = await addSeries('Weekly releases');
    const member = (day: number, fields: Record<string, unknown> = {}) =>
      addArtifact({
        series: new Types.ObjectId(id),
        createdAt: new Date(Date.UTC(2026, 0, day)),
        ...fields,
      });
    const post = (artifact: string, status: PostStatus, scheduledAt?: Date) =>
      posts.create({
        user: owner,
        connectedAccount: new Types.ObjectId(),
        artifacts: [{ artifact: new Types.ObjectId(artifact), version: 1 }],
        status,
        scheduledAt,
      });
    const newDraft = await member(5);
    const published = await member(1);
    const later = await member(2);
    const sooner = await member(3);
    const oldDraft = await member(4);
    await member(6, { deletedAt: new Date() });
    await post(later, PostStatus.SCHEDULED, new Date('2027-02-02'));
    await post(sooner, PostStatus.SCHEDULED, new Date('2027-02-01'));
    // Scheduled to a second account, but already out on the first.
    await post(published, PostStatus.PUBLISHED);
    await post(published, PostStatus.SCHEDULED, new Date('2027-01-01'));
    await post(oldDraft, PostStatus.DRAFT);

    const { data, pages } = await series.listUpcoming(owner.toString(), id);

    expect(data.map((row) => row.id)).toEqual([
      sooner,
      later,
      oldDraft,
      newDraft,
    ]);
    expect(pages).toBe(1);
    expect((await series.get(owner.toString(), id)).reads.scheduled).toBe(2);
  });
});
