import 'dotenv/config';
import { randomUUID } from 'node:crypto';
import os from 'node:os';
import { Logger } from '@nestjs/common';
import mongoose, { Connection, Model, Types } from 'mongoose';
import { TrashService } from '../artifact/trash.service';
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
import { Post, PostSchema, PostStatus } from '../database/schemas/post.schema';
import { Series, SeriesSchema } from '../database/schemas/series.schema';
import type { CompletionResult } from '../llm/interfaces';
import type { LLMService } from '../llm/llm.service';
import { ResponseParserService } from '../llm/parsers/responseParser.service';
import type {
  MemoryEntryJob,
  MemoryEntryQueue,
} from '../workflow/memory-entry.queue';
import { MemoryEntryProcessor } from '../workflow/workers/memory-entry.worker.handler';
import { accountSeriesStore } from '../scripts/account-series-store';
import { SeriesEntriesService } from './series-entries.service';
import { SeriesMembershipService } from './series-membership.service';
import {
  MAX_WRITE_REQUEUES,
  SeriesMemorySweepService,
  STUCK_WRITE_MS,
} from './series-memory-sweep.service';
import { SeriesMemoryService } from './series-memory.service';

/**
 * Memory following deleted Posts and Artifacts, a publish racing a move, and
 * the hourly sweep. Not part of `bun run check`; run it with the compose Mongo
 * up: `bun run test:mongo`.
 */
const MONGO_URI = process.env.MONGO_URI;
if (!MONGO_URI) {
  throw new Error(
    'test:mongo needs a Mongo replica set: start `docker compose up -d` and keep MONGO_URI in apps/api/.env',
  );
}

describe('Memory following deletions against Mongo', () => {
  const owner = new Types.ObjectId();
  const user = owner.toString();
  let connection: Connection;
  let artifacts: Model<Artifact>;
  let seriesModel: Model<Series>;
  let posts: Model<Post>;
  let entries: Model<StoredMemoryEntry>;
  let memory: SeriesMemoryService;
  let timeline: SeriesEntriesService;
  let membership: SeriesMembershipService;
  let sweeper: SeriesMemorySweepService;
  let trash: TrashService;
  let processor: MemoryEntryProcessor;
  const enqueue = jest.fn<Promise<void>, [MemoryEntryJob]>();
  const queue = { enqueue } as unknown as MemoryEntryQueue;
  const complete = jest.fn<
    Promise<CompletionResult>,
    Parameters<LLMService['complete']>
  >();

  beforeAll(async () => {
    connection = await mongoose
      .createConnection(MONGO_URI, {
        dbName: `series_follows_test_${randomUUID()}`,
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
    entries = connection.model(
      StoredMemoryEntry.name,
      MemoryEntrySchema,
    ) as unknown as Model<StoredMemoryEntry>;
    const accounts = connection.model(
      ConnectedAccount.name,
      ConnectedAccountSchema.clone().set('autoIndex', false),
    ) as unknown as Model<ConnectedAccount>;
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
    sweeper = new SeriesMemorySweepService(artifacts, entries, memory, queue);
    trash = new TrashService(artifacts, { get: () => undefined } as never);
    processor = new MemoryEntryProcessor({
      entries,
      artifacts,
      posts,
      series: seriesModel,
      objects: { get: jest.fn() },
      llm: { complete },
      parser: new ResponseParserService(),
      config: {
        get: jest.fn(() => undefined),
        getOrThrow: jest.fn().mockReturnValue('fake-model'),
      },
      logger: { log: jest.fn(), warn: jest.fn() },
    });
  });

  afterAll(async () => {
    if (connection) {
      await connection.dropDatabase();
      await connection.close();
    }
  });

  beforeEach(async () => {
    await Promise.all([
      artifacts.deleteMany({}),
      seriesModel.deleteMany({}),
      posts.deleteMany({}),
      entries.deleteMany({}),
    ]);
    enqueue.mockReset().mockResolvedValue(undefined);
    complete.mockReset().mockResolvedValue({
      text: JSON.stringify({ whatItSaid: 'Mark’s summary.' }),
      usage: { promptTokens: 1, completionTokens: 1, totalTokens: 2, cost: 0 },
    });
  });

  const addSeries = async (name: string) =>
    (await seriesModel.create({ user: owner, name }))._id;
  const addArtifact = async (series?: Types.ObjectId) =>
    (
      await artifacts.create({
        user: owner,
        type: ArtifactType.POST,
        source: { prompt: 'Ship it', withResearch: false },
        versions: [1, 2].map((version) => ({
          version,
          status: VersionStatus.READY,
          content: { commentary: `Version ${version}` },
        })),
        ...(series ? { series } : {}),
      })
    )._id;
  const publish = (
    artifact: Types.ObjectId,
    iso: string,
    version = 1,
  ): Promise<Post> =>
    posts.create({
      user: owner,
      connectedAccount: new Types.ObjectId(),
      artifacts: [{ artifact, version }],
      status: PostStatus.PUBLISHED,
      publishedAt: new Date(iso),
    });
  const entryOf = (
    artifact: Types.ObjectId,
  ): Promise<StoredMemoryEntry | null> =>
    entries.findOne({ artifact }).lean<StoredMemoryEntry>().exec();
  const write = (artifact: Types.ObjectId) =>
    entries.updateOne(
      { artifact },
      { status: MemoryEntryStatus.WRITTEN, whatItSaid: 'It shipped.' },
    );
  /** What `PostService.deletePost` does to Mongo. */
  const deletePost = async (post: Post) => {
    await posts.deleteOne({ _id: post._id });
    await memory.sync(post.artifacts[0].artifact);
  };
  const losesEntry = (post: Post) =>
    memory.seriesLosingEntryWith({
      _id: post._id,
      user: owner,
      status: post.status,
      artifacts: post.artifacts,
    });

  describe('deleting a Post', () => {
    it('should drop only that publication, and the entry with the last one', async () => {
      const series = await addSeries('Weekly releases');
      const artifact = await addArtifact(series);
      const first = await publish(artifact, '2026-01-12');
      const second = await publish(artifact, '2026-01-13');
      await memory.sync(artifact);
      await write(artifact);
      const before = await entryOf(artifact);
      expect(await losesEntry(first)).toBeUndefined();

      await deletePost(first);

      expect(await entryOf(artifact)).toEqual({
        ...before,
        publishedAt: second.publishedAt,
      });
      const { data } = await timeline.list(user, series.toString());
      expect(data).toMatchObject([
        {
          whatItSaid: 'It shipped.',
          publishedAt: '2026-01-13T00:00:00.000Z',
          publications: [{ postId: second._id.toString() }],
        },
      ]);
      expect(data[0].publications).toHaveLength(1);
      expect(await losesEntry(second)).toEqual({
        id: series.toString(),
        name: 'Weekly releases',
      });

      await deletePost(second);
      expect(await entryOf(artifact)).toBeNull();
      expect(enqueue).toHaveBeenCalledTimes(1);
    });

    it('should announce no loss for a marker, a draft or an Artifact outside any Series', async () => {
      const series = await addSeries('Weekly releases');
      const artifact = await addArtifact(series);
      const post = await publish(artifact, '2026-01-12');
      await memory.sync(artifact);
      expect(await losesEntry(post)).toBeDefined();

      post.status = PostStatus.DRAFT;
      expect(await losesEntry(post)).toBeUndefined();
      post.status = PostStatus.PUBLISHED;
      const entry = await entryOf(artifact);
      await timeline.delete(user, series.toString(), entry!._id.toString());
      expect(await losesEntry(post)).toBeUndefined();
      expect(
        await losesEntry(await publish(await addArtifact(), '2026-01-12')),
      ).toBeUndefined();

      // The marker outlives the Post, so a later publish stays deleted.
      await deletePost(post);
      expect(await entryOf(artifact)).toMatchObject({
        status: MemoryEntryStatus.DELETED,
      });
      expect(await entryOf(artifact)).not.toHaveProperty('publishedAt');
    });

    it('should point an unwritten entry at the first remaining Post', async () => {
      const series = await addSeries('Weekly releases');
      const artifact = await addArtifact(series);
      const first = await publish(artifact, '2026-01-12');
      const second = await publish(artifact, '2026-01-13', 2);
      await memory.sync(artifact);
      const { _id, writeId } = (await entryOf(artifact))!;
      await entries.updateOne(
        { _id },
        { status: MemoryEntryStatus.FAILED, sourceUnavailable: true },
      );

      await deletePost(first);

      const entry = await entryOf(artifact);
      expect(entry).toMatchObject({
        _id,
        writeId,
        status: MemoryEntryStatus.FAILED,
        source: { post: second._id, version: 2 },
      });
      expect(entry).not.toHaveProperty('sourceUnavailable');
      await expect(
        timeline.get(user, series.toString(), _id.toString()),
      ).resolves.toMatchObject({ canRetry: true });
    });

    it('should finish a write whose source Post is deleted while the job reads it', async () => {
      const series = await addSeries('Weekly releases');
      const artifact = await addArtifact(series);
      const first = await publish(artifact, '2026-01-12');
      await publish(artifact, '2026-01-13', 2);
      await memory.sync(artifact);
      const [[data]] = enqueue.mock.calls;

      // The job has read the entry, and not yet its Post.
      jest
        .spyOn(seriesModel, 'exists')
        .mockReturnValueOnce(
          deletePost(first).then(() => ({ _id: series })) as never,
        );
      await expect(processor.process({ data })).rejects.toThrow('new source');
      expect(await entryOf(artifact)).toMatchObject({
        status: MemoryEntryStatus.WRITING,
      });

      await processor.process({ data });
      expect(complete.mock.calls[0][1][1].content).toBe('Version 2');
      expect(await entryOf(artifact)).toMatchObject({
        status: MemoryEntryStatus.WRITTEN,
        whatItSaid: 'Mark’s summary.',
      });
    });
  });

  describe('deleting the Artifact', () => {
    it('should keep its entry, to edit or delete but not to move or take out', async () => {
      const series = await addSeries('Weekly releases');
      const other = await addSeries('Customer calls');
      const id = series.toString();
      const artifact = await addArtifact(series);
      await publish(artifact, '2026-01-12');
      await memory.sync(artifact);
      await write(artifact);
      const entryId = (await entryOf(artifact))!._id.toString();

      for (const state of [
        { deletedAt: new Date() },
        { purgeStartedAt: new Date(), purgedAt: new Date() },
      ]) {
        await artifacts.updateOne({ _id: artifact }, state);
        await memory.sync(artifact);
        for (const target of [other.toString(), null]) {
          await expect(
            membership.change(user, artifact.toString(), target),
          ).rejects.toMatchObject({ status: 404 });
        }
        await expect(
          timeline.edit(user, id, entryId, { whatItSaid: 'Corrected.' }),
        ).resolves.toMatchObject({
          whatItSaid: 'Corrected.',
          artifact: { deleted: true },
        });
      }
      expect((await sweeper.sweep()).synced).toBe(0);
      await timeline.delete(user, id, entryId);
      expect((await timeline.list(user, id)).data).toEqual([]);
    });

    it('should leave the entry as it was after a restore, and movable again', async () => {
      const series = await addSeries('Weekly releases');
      const other = await addSeries('Customer calls');
      const artifact = await addArtifact(series);
      await publish(artifact, '2026-01-12');
      await memory.sync(artifact);
      await write(artifact);
      const before = await entryOf(artifact);
      await artifacts.updateOne({ _id: artifact }, { deletedAt: new Date() });

      await trash.restore(user, artifact.toString());

      expect((await sweeper.sweep()).synced).toBe(0);
      expect(await entryOf(artifact)).toEqual(before);
      await membership.change(user, artifact.toString(), other.toString());
      expect(await entryOf(artifact)).toEqual({ ...before, series: other });
    });
  });

  describe('racing', () => {
    it('should end with the entry the table asks for when a publish races a move', async () => {
      const from = await addSeries('From');
      const to = await addSeries('To');
      for (let round = 0; round < 25; round += 1) {
        const artifact = await addArtifact(from);
        const target = round % 5 === 4 ? null : to;
        enqueue.mockClear();

        const [published] = await Promise.all([
          publish(artifact, '2026-01-12').then(async (post) => {
            await memory.sync(artifact);
            return post;
          }),
          membership.change(
            user,
            artifact.toString(),
            target?.toString() ?? null,
          ),
        ]);

        const stored = await entries.find({ artifact }).lean();
        if (!target) {
          expect(stored).toEqual([]);
          continue;
        }
        expect(stored).toMatchObject([
          {
            series: to,
            status: MemoryEntryStatus.WRITING,
            source: { post: published._id, version: 1 },
            publishedAt: published.publishedAt,
          },
        ]);
        // One write was queued, and it is the one the entry is waiting for.
        expect(enqueue.mock.calls).toEqual([
          [{ entryId: stored[0]._id.toString(), writeId: stored[0].writeId }],
        ]);
      }
    });

    it('should keep one entry when deleting a Post races publishing another', async () => {
      const series = await addSeries('Weekly releases');
      for (let round = 0; round < 15; round += 1) {
        const artifact = await addArtifact(series);
        const first = await publish(artifact, '2026-01-12');
        await memory.sync(artifact);

        const [second] = await Promise.all([
          publish(artifact, '2026-01-13', 2).then(async (post) => {
            await memory.sync(artifact);
            return post;
          }),
          deletePost(first),
        ]);

        expect(await entries.find({ artifact }).lean()).toMatchObject([
          {
            series,
            source: { post: second._id, version: 2 },
            publishedAt: second.publishedAt,
          },
        ]);
      }
    });
  });

  describe('the sweep', () => {
    const ago = (ms: number) => new Date(Date.now() - ms);
    const everything = async () => ({
      artifacts: await artifacts.find().sort({ _id: 1 }).lean(),
      series: await seriesModel.find().sort({ _id: 1 }).lean(),
      entries: await entries.find().sort({ _id: 1 }).lean(),
    });

    it('should repair a missed publish, a missed Post delete and leftover entries, and then write nothing', async () => {
      const series = await addSeries('Weekly releases');
      const member = async (...dates: string[]) => {
        const artifact = await addArtifact(series);
        const published: Post[] = [];
        for (const date of dates) published.push(await publish(artifact, date));
        await memory.sync(artifact);
        return { artifact, published };
      };
      const fine = await member('2026-01-10');
      const draft = await member();
      const missedDelete = await member('2026-01-11');
      await posts.deleteOne({ _id: missedDelete.published[0]._id });
      const oneOfTwo = await member('2026-01-12', '2026-01-13');
      await write(oneOfTwo.artifact);
      await posts.deleteOne({ _id: oneOfTwo.published[0]._id });
      const takenOut = await member('2026-01-14');
      await artifacts.updateOne(
        { _id: takenOut.artifact },
        { $unset: { series: '' } },
      );
      const gone = await member('2026-01-15');
      await artifacts.deleteOne({ _id: gone.artifact });
      const deletedSeries = await addSeries('Deleted');
      const orphan = await addArtifact(deletedSeries);
      await publish(orphan, '2026-01-16');
      await memory.sync(orphan);
      await seriesModel.deleteOne({ _id: deletedSeries });
      const missedPublish = await addArtifact(series);
      const unseen = await publish(missedPublish, '2026-01-17');
      enqueue.mockClear();

      await expect(sweeper.sweep()).resolves.toEqual({
        synced: 6,
        requeued: 0,
        abandoned: 0,
        failed: 0,
      });

      expect(await entryOf(missedPublish)).toMatchObject({
        series,
        status: MemoryEntryStatus.WRITING,
        source: { post: unseen._id },
      });
      expect(enqueue).toHaveBeenCalledTimes(1);
      expect(await entryOf(oneOfTwo.artifact)).toMatchObject({
        whatItSaid: 'It shipped.',
        publishedAt: oneOfTwo.published[1].publishedAt,
      });
      expect(await entryOf(fine.artifact)).not.toBeNull();
      for (const artifact of [
        draft.artifact,
        missedDelete.artifact,
        takenOut.artifact,
        gone.artifact,
        orphan,
      ]) {
        expect(await entryOf(artifact)).toBeNull();
      }

      // Every sync increments `seriesRevision`, so this catches one that
      // changed nothing else.
      const settled = await everything();
      enqueue.mockClear();
      await expect(sweeper.sweep()).resolves.toEqual({
        synced: 0,
        requeued: 0,
        abandoned: 0,
        failed: 0,
      });
      expect(await everything()).toEqual(settled);
      expect(enqueue).not.toHaveBeenCalled();
    });

    it('should queue a stuck write again, pasted ones included, and give up in the end', async () => {
      const series = await addSeries('Weekly releases');
      const artifact = await addArtifact(series);
      await publish(artifact, '2026-01-12');
      await memory.sync(artifact);
      const stuckSince = ago(STUCK_WRITE_MS + 60_000);
      await entries.updateOne({ artifact }, { writeStartedAt: stuckSince });
      const pasted = (fields: Record<string, unknown>) =>
        entries.create({
          user: owner,
          series,
          status: MemoryEntryStatus.WRITING,
          pasted: { text: 'From elsewhere' },
          publishedAt: new Date('2026-01-01'),
          writeId: randomUUID(),
          writeStartedAt: stuckSince,
          ...fields,
        });
      const stuck = await pasted({});
      const recent = await pasted({
        writeStartedAt: ago(STUCK_WRITE_MS - 60_000),
      });
      const hopeless = await pasted({ writeRequeues: MAX_WRITE_REQUEUES });
      const entry = (await entryOf(artifact))!;
      enqueue.mockClear();

      await expect(sweeper.sweep()).resolves.toEqual({
        synced: 0,
        requeued: 2,
        abandoned: 1,
        failed: 0,
      });

      expect(enqueue.mock.calls.map(([job]) => job)).toEqual(
        expect.arrayContaining([
          { entryId: entry._id.toString(), writeId: entry.writeId },
          { entryId: stuck._id.toString(), writeId: stuck.writeId },
        ]),
      );
      expect(enqueue).toHaveBeenCalledTimes(2);
      const requeued = await entryOf(artifact);
      expect(requeued).toMatchObject({
        status: MemoryEntryStatus.WRITING,
        writeId: entry.writeId,
        writeRequeues: 1,
      });
      expect(requeued!.writeStartedAt > stuckSince).toBe(true);
      expect(await entries.findById(recent._id).lean()).toEqual(
        recent.toObject(),
      );
      await expect(
        timeline.get(user, series.toString(), hopeless._id.toString()),
      ).resolves.toMatchObject({
        status: MemoryEntryStatus.FAILED,
        canRetry: true,
      });

      // Queued just now, so it is not stuck again.
      expect((await sweeper.sweep()).requeued).toBe(0);
      // A retry is a new write, with its own count.
      await timeline.retry(user, series.toString(), hopeless._id.toString());
      expect(await entries.findById(hopeless._id).lean()).not.toHaveProperty(
        'writeRequeues',
      );
    });

    it('should repair the rest when one item fails, and that one next time', async () => {
      const series = await addSeries('Weekly releases');
      const missed = [await addArtifact(series), await addArtifact(series)];
      for (const artifact of missed) await publish(artifact, '2026-01-12');
      const stuck = await entries.create({
        user: owner,
        series,
        status: MemoryEntryStatus.WRITING,
        pasted: { text: 'From elsewhere' },
        publishedAt: new Date('2026-01-01'),
        writeId: randomUUID(),
        writeStartedAt: ago(2 * STUCK_WRITE_MS),
      });
      const logged = jest.spyOn(Logger.prototype, 'error').mockReturnValue();
      enqueue.mockRejectedValueOnce(new Error('Redis is down'));
      jest
        .spyOn(memory, 'sync')
        .mockRejectedValueOnce(new Error('Mongo is down'));

      await expect(sweeper.sweep()).resolves.toEqual({
        synced: 1,
        requeued: 0,
        abandoned: 0,
        failed: 2,
      });
      expect(logged).toHaveBeenCalledTimes(2);
      logged.mockRestore();

      await expect(sweeper.sweep()).resolves.toEqual({
        synced: 1,
        requeued: 1,
        abandoned: 0,
        failed: 0,
      });
      for (const artifact of missed)
        expect(await entryOf(artifact)).not.toBeNull();
      expect(enqueue).toHaveBeenCalledWith({
        entryId: stuck._id.toString(),
        writeId: stuck.writeId,
      });
    });
  });

  it('should count and delete one user’s Series and entries in the account purge', async () => {
    const series = await addSeries('Weekly releases');
    const artifact = await addArtifact(series);
    await publish(artifact, '2026-01-12');
    await memory.sync(artifact);
    const stranger = new Types.ObjectId();
    const theirs = await seriesModel.create({ user: stranger, name: 'Theirs' });
    await entries.create({
      user: stranger,
      series: theirs._id,
      status: MemoryEntryStatus.WRITTEN,
      whatItSaid: 'Theirs.',
      pasted: {},
      writeId: randomUUID(),
      writeStartedAt: new Date(),
    });
    const store = accountSeriesStore({
      artifacts,
      series: seriesModel,
      entries,
    });
    expect(await store.countSeries(user)).toEqual({
      series: 1,
      memoryEntries: 1,
    });

    await store.deleteSeries(user);

    expect(await store.countSeries(user)).toEqual({
      series: 0,
      memoryEntries: 0,
    });
    expect(await store.countSeries(stranger.toString())).toEqual({
      series: 1,
      memoryEntries: 1,
    });
    // Its Post is still published, so the sweep must not write it again.
    expect((await sweeper.sweep()).synced).toBe(0);
    expect(await artifacts.findById(artifact).lean()).not.toHaveProperty(
      'series',
    );
  });
});
