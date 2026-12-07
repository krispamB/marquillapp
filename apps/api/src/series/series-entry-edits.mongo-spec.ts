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
import { SeriesEntriesService } from './series-entries.service';
import { SeriesMembershipService } from './series-membership.service';
import { SeriesMemoryService } from './series-memory.service';

/**
 * Editing and deleting a Memory Entry against the real job processor, with a
 * fake LLM that holds the job mid-write. Not part of `bun run check`; run it
 * with the compose Mongo up: `bun run test:mongo`.
 */
const MONGO_URI = process.env.MONGO_URI;
if (!MONGO_URI) {
  throw new Error(
    'test:mongo needs a Mongo replica set: start `docker compose up -d` and keep MONGO_URI in apps/api/.env',
  );
}

const JOB_TEXT = {
  whatItSaid: 'Mark’s summary of the release.',
  howItWasTold: 'Mark’s note on the opening.',
};

describe('Memory Entry edits against Mongo', () => {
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
  let processor: MemoryEntryProcessor;
  const enqueue = jest
    .fn<Promise<void>, [MemoryEntryJob]>()
    .mockResolvedValue(undefined);
  const queue = { enqueue } as unknown as MemoryEntryQueue;
  const complete = jest.fn<
    Promise<CompletionResult>,
    Parameters<LLMService['complete']>
  >();

  beforeAll(async () => {
    connection = await mongoose
      .createConnection(MONGO_URI, {
        dbName: `series_edits_test_${randomUUID()}`,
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

  beforeEach(() => {
    enqueue.mockClear();
    complete.mockReset();
  });

  /** The next LLM call waits until `finish` is called. */
  const holdTheJob = () => {
    let finish!: () => void;
    let started!: () => void;
    const finished = new Promise<void>((resolve) => (finish = resolve));
    const midWrite = new Promise<void>((resolve) => (started = resolve));
    complete.mockImplementationOnce(async () => {
      started();
      await finished;
      return {
        text: JSON.stringify(JOB_TEXT),
        usage: { promptTokens: 1, completionTokens: 1, totalTokens: 2 },
      };
    });
    return { midWrite, finish };
  };

  const addSeries = async (name: string) =>
    (await seriesModel.create({ user: owner, name }))._id.toString();

  const publish = (artifact: string, iso: string) =>
    posts.create({
      user: owner,
      connectedAccount: new Types.ObjectId(),
      artifacts: [{ artifact: new Types.ObjectId(artifact), version: 1 }],
      status: PostStatus.PUBLISHED,
      publishedAt: new Date(iso),
    });

  /** A published POST in the Series, with its entry WRITING and its job. */
  const publishedInSeries = async (seriesId: string) => {
    const artifact = await artifacts.create({
      user: owner,
      type: ArtifactType.POST,
      source: { prompt: 'Ship it', withResearch: false },
      series: new Types.ObjectId(seriesId),
      versions: [
        {
          version: 1,
          status: VersionStatus.READY,
          content: { commentary: 'We shipped v2 today.' },
        },
      ],
    });
    const id = artifact._id.toString();
    await publish(id, '2026-01-12');
    await memory.sync(artifact._id);
    const [job] = enqueue.mock.lastCall!;
    return { id, entryId: job.entryId, job };
  };

  const entryFor = (artifact: string) =>
    entries
      .findOne({ artifact: new Types.ObjectId(artifact) })
      .lean<StoredMemoryEntry>()
      .exec();

  it('should keep the user’s text when they write the entry while the job is mid-write', async () => {
    const seriesId = await addSeries('Edit wins');
    const { id, entryId, job } = await publishedInSeries(seriesId);
    const { midWrite, finish } = holdTheJob();

    const running = processor.process({ data: job });
    await midWrite;
    await expect(
      timeline.edit(user, seriesId, entryId, { whatItSaid: 'User text' }),
    ).resolves.toMatchObject({
      status: MemoryEntryStatus.WRITTEN,
      whatItSaid: 'User text',
    });
    finish();
    await running;

    const stored = await entryFor(id);
    expect(stored).toMatchObject({
      status: MemoryEntryStatus.WRITTEN,
      whatItSaid: 'User text',
      editedAt: expect.any(Date) as Date,
    });
    expect(stored).not.toHaveProperty('howItWasTold');
  });

  it('should refuse only how it was told mid-write, then add it to the job’s text', async () => {
    const seriesId = await addSeries('Partial edit');
    const { id, entryId, job } = await publishedInSeries(seriesId);
    const { midWrite, finish } = holdTheJob();

    const running = processor.process({ data: job });
    await midWrite;
    await expect(
      timeline.edit(user, seriesId, entryId, { howItWasTold: 'User note' }),
    ).rejects.toMatchObject({
      response: { code: 'series.what_it_said_required' },
    });
    expect(await entryFor(id)).toMatchObject({
      status: MemoryEntryStatus.WRITING,
    });
    finish();
    await running;
    expect(await entryFor(id)).toMatchObject({
      status: MemoryEntryStatus.WRITTEN,
      ...JOB_TEXT,
    });

    await timeline.edit(user, seriesId, entryId, { howItWasTold: 'User note' });
    expect(await entryFor(id)).toMatchObject({
      status: MemoryEntryStatus.WRITTEN,
      whatItSaid: JOB_TEXT.whatItSaid,
      howItWasTold: 'User note',
    });
  });

  it('should never leave a WRITTEN entry without what it said when a partial edit races the job', async () => {
    const seriesId = await addSeries('Race');
    for (let round = 0; round < 10; round += 1) {
      const { id, entryId, job } = await publishedInSeries(seriesId);
      complete.mockResolvedValueOnce({
        text: JSON.stringify(JOB_TEXT),
        usage: { promptTokens: 1, completionTokens: 1, totalTokens: 2 },
      });

      const [edit] = await Promise.allSettled([
        timeline.edit(user, seriesId, entryId, { howItWasTold: 'User note' }),
        processor.process({ data: job }),
      ]);

      const stored = await entryFor(id);
      expect(stored).toMatchObject({
        status: MemoryEntryStatus.WRITTEN,
        whatItSaid: JOB_TEXT.whatItSaid,
        howItWasTold:
          edit.status === 'fulfilled' ? 'User note' : JOB_TEXT.howItWasTold,
      });
    }
  });

  it('should keep the marker when the entry is deleted while the job is mid-write', async () => {
    const seriesId = await addSeries('Delete wins');
    const { id, entryId, job } = await publishedInSeries(seriesId);
    const { midWrite, finish } = holdTheJob();

    const running = processor.process({ data: job });
    await midWrite;
    await expect(timeline.delete(user, seriesId, entryId)).resolves.toEqual({
      id: entryId,
    });
    finish();
    await running;

    const marker = await entryFor(id);
    expect(marker).toMatchObject({
      status: MemoryEntryStatus.DELETED,
      series: new Types.ObjectId(seriesId),
      publishedAt: new Date('2026-01-12'),
    });
    for (const field of ['whatItSaid', 'howItWasTold', 'editedAt', 'source'])
      expect(marker).not.toHaveProperty(field);
    await expect(
      timeline.delete(user, seriesId, entryId),
    ).rejects.toMatchObject({ status: 404 });
    await expect(
      timeline.edit(user, seriesId, entryId, { whatItSaid: 'Back' }),
    ).rejects.toMatchObject({ status: 404 });
  });

  it('should keep the marker when the Artifact is published again', async () => {
    const seriesId = await addSeries('Republished');
    const { id, entryId } = await publishedInSeries(seriesId);
    await timeline.edit(user, seriesId, entryId, { whatItSaid: 'User text' });
    await timeline.delete(user, seriesId, entryId);
    enqueue.mockClear();

    await publish(id, '2026-01-10');
    await memory.sync(new Types.ObjectId(id));

    expect(await entryFor(id)).toMatchObject({
      _id: new Types.ObjectId(entryId),
      status: MemoryEntryStatus.DELETED,
      publishedAt: new Date('2026-01-10'),
    });
    expect(enqueue).not.toHaveBeenCalled();
    expect(await timeline.get(user, seriesId, entryId)).toMatchObject({
      status: MemoryEntryStatus.DELETED,
      publications: [{}, {}],
    });
    expect(await timeline.get(user, seriesId, entryId)).not.toHaveProperty(
      'whatItSaid',
    );
  });

  it('should write a new entry when a deleted entry’s Artifact moves to another Series', async () => {
    const first = await addSeries('First');
    const second = await addSeries('Second');
    const { id, entryId } = await publishedInSeries(first);
    await timeline.delete(user, first, entryId);
    enqueue.mockClear();

    await membership.change(user, id, second);

    const replacement = await entryFor(id);
    expect(replacement).toMatchObject({
      status: MemoryEntryStatus.WRITING,
      series: new Types.ObjectId(second),
    });
    expect(replacement?._id.toString()).not.toBe(entryId);
    expect(enqueue).toHaveBeenCalledWith({
      entryId: replacement?._id.toString(),
      writeId: replacement?.writeId,
    });
  });

  it('should write a new entry when a deleted entry’s Artifact leaves and rejoins', async () => {
    const seriesId = await addSeries('Rejoined');
    const { id, entryId } = await publishedInSeries(seriesId);
    await timeline.delete(user, seriesId, entryId);

    await membership.change(user, id, null);
    expect(await entryFor(id)).toBeNull();
    enqueue.mockClear();
    await membership.change(user, id, seriesId);

    const fresh = await entryFor(id);
    expect(fresh).toMatchObject({
      status: MemoryEntryStatus.WRITING,
      series: new Types.ObjectId(seriesId),
    });
    expect(fresh?._id.toString()).not.toBe(entryId);
    expect(enqueue).toHaveBeenCalledTimes(1);
  });
});
