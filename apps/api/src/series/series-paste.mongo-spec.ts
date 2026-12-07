import 'dotenv/config';
import { randomUUID } from 'node:crypto';
import os from 'node:os';
import mongoose, { Connection, Model, Types } from 'mongoose';
import { Artifact, ArtifactSchema } from '../database/schemas/artifact.schema';
import {
  ConnectedAccount,
  ConnectedAccountSchema,
} from '../database/schemas/connected-account.schema';
import {
  MemoryEntrySchema,
  MemoryEntryStatus,
  StoredMemoryEntry,
} from '../database/schemas/memory-entry.schema';
import { Post, PostSchema } from '../database/schemas/post.schema';
import { Series, SeriesSchema } from '../database/schemas/series.schema';
import { User, UserSchema } from '../database/schemas/user.schema';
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
import { SeriesPastedLimitReachedException } from './series-pasted-limit-reached.exception';
import { SeriesUpcomingService } from './series-upcoming.service';
import { SeriesService } from './series.service';

/**
 * Pasting a post published elsewhere, against real transactions and the real
 * job processor with a fake LLM. Not part of `bun run check`; run it with the
 * compose Mongo up: `bun run test:mongo`.
 */
const MONGO_URI = process.env.MONGO_URI;
if (!MONGO_URI) {
  throw new Error(
    'test:mongo needs a Mongo replica set: start `docker compose up -d` and keep MONGO_URI in apps/api/.env',
  );
}

const PASTED = {
  text: 'We shipped team billing in v2. Thanks to the 40 beta teams.',
  publishedOn: '2026-01-12',
  link: 'https://www.linkedin.com/posts/someone_v2-activity-1',
};
const JOB_TEXT = {
  whatItSaid: 'Version 2 shipped team billing, tested by 40 beta teams.',
  howItWasTold: 'Opened with the release and closed with thanks.',
};
const written = (): Promise<CompletionResult> =>
  Promise.resolve({
    text: JSON.stringify(JOB_TEXT),
    usage: { promptTokens: 1, completionTokens: 1, totalTokens: 2 },
  });

describe('Pasting a post against Mongo', () => {
  const owner = new Types.ObjectId();
  const user = owner.toString();
  let connection: Connection;
  let seriesModel: Model<Series>;
  let entries: Model<StoredMemoryEntry>;
  let timeline: SeriesEntriesService;
  let series: SeriesService;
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
        dbName: `series_paste_test_${randomUUID()}`,
        // The driver loads this with import(), which Jest does not allow.
        runtimeAdapters: { os },
      })
      .asPromise();
    const artifacts = connection.model(
      Artifact.name,
      ArtifactSchema,
    ) as unknown as Model<Artifact>;
    seriesModel = connection.model(
      Series.name,
      SeriesSchema,
    ) as unknown as Model<Series>;
    const posts = connection.model(
      Post.name,
      PostSchema,
    ) as unknown as Model<Post>;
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
      users.init(),
      accounts.init(),
      entries.init(),
    ]);
    const memory = new SeriesMemoryService(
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
    series = new SeriesService(
      seriesModel,
      users,
      connection,
      new SeriesMembershipService(
        artifacts,
        seriesModel,
        connection,
        memory,
        queue,
      ),
      new SeriesUpcomingService(artifacts, posts),
      timeline,
      entries,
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

  const addSeries = async () =>
    (
      await seriesModel.create({ user: owner, name: 'Weekly releases' })
    )._id.toString();

  /** Fills the Series with pasted entries directly, as earlier pastes would. */
  const addPasted = (seriesId: string, count: number) =>
    entries.insertMany(
      Array.from({ length: count }, (_, index) => ({
        user: owner,
        series: new Types.ObjectId(seriesId),
        status:
          index % 2 ? MemoryEntryStatus.FAILED : MemoryEntryStatus.WRITTEN,
        publishedAt: new Date('2026-01-05'),
        // Mongoose would drop an empty `pasted` on insert.
        pasted: { link: PASTED.link },
        writeId: randomUUID(),
        writeStartedAt: new Date(),
      })),
    );

  const stored = (id: string) => entries.findById(id).lean();
  const lastJob = () => enqueue.mock.calls.at(-1)![0];

  it('should leave no entry behind when a paste races a Series delete', async () => {
    for (let round = 0; round < 20; round += 1) {
      const id = await addSeries();
      await addPasted(id, round % 3);

      const results = await Promise.allSettled([
        timeline.paste(user, id, PASTED),
        series.delete(user, id),
        timeline.paste(user, id, PASTED),
        timeline.paste(user, id, PASTED),
      ]);

      expect(results[1].status).toBe('fulfilled');
      for (const result of results)
        if (result.status === 'rejected')
          expect(result.reason).toMatchObject({ status: 404 });
      expect(await seriesModel.exists({ _id: id })).toBeNull();
      expect(
        await entries.countDocuments({ series: new Types.ObjectId(id) }),
      ).toBe(0);
    }
  });

  it('should leave exactly 50 pasted entries when pastes race for the last place', async () => {
    for (let round = 0; round < 10; round += 1) {
      const id = await addSeries();
      await addPasted(id, 49);

      const results = await Promise.allSettled(
        Array.from({ length: 5 }, () => timeline.paste(user, id, PASTED)),
      );

      const fulfilled = results.filter(({ status }) => status === 'fulfilled');
      expect(fulfilled).toHaveLength(1);
      for (const result of results)
        if (result.status === 'rejected')
          expect(result.reason).toBeInstanceOf(
            SeriesPastedLimitReachedException,
          );
      expect(
        await entries.countDocuments({ series: new Types.ObjectId(id) }),
      ).toBe(50);
    }
  });

  it('should free a place when a pasted entry is deleted', async () => {
    const id = await addSeries();
    await addPasted(id, 49);
    const last = await timeline.paste(user, id, PASTED);
    await expect(timeline.paste(user, id, PASTED)).rejects.toBeInstanceOf(
      SeriesPastedLimitReachedException,
    );

    await timeline.delete(user, id, last.id);

    expect(await stored(last.id)).toBeNull();
    await expect(timeline.paste(user, id, PASTED)).resolves.toMatchObject({
      status: 'WRITING',
    });
  });

  it('should write the entry from the pasted text, then drop the text', async () => {
    const id = await addSeries();
    complete.mockImplementationOnce(written);

    const pasted = await timeline.paste(user, id, PASTED);
    expect(lastJob()).toEqual({
      entryId: pasted.id,
      writeId: expect.any(String) as string,
    });
    expect((await stored(pasted.id))?.pasted?.text).toBe(PASTED.text);
    await processor.process({ data: lastJob() });

    const [, messages] = complete.mock.calls[0];
    expect(messages.at(-1)).toMatchObject({ content: PASTED.text });
    const entry = await stored(pasted.id);
    expect(entry).toMatchObject({
      status: MemoryEntryStatus.WRITTEN,
      ...JOB_TEXT,
      publishedAt: new Date('2026-01-12T00:00:00.000Z'),
      pasted: { link: PASTED.link },
    });
    expect(entry?.pasted).not.toHaveProperty('text');
    const shown = await timeline.get(user, id, pasted.id);
    expect(shown).toMatchObject({
      status: 'WRITTEN',
      canRetry: false,
      pasted: { link: PASTED.link },
    });
    expect(JSON.stringify(shown)).not.toContain(PASTED.text);
  });

  it('should keep the text when the write fails, so Try again can write it', async () => {
    const id = await addSeries();
    complete.mockRejectedValue(new Error('provider down'));
    const pasted = await timeline.paste(user, id, PASTED);
    const job = lastJob();

    await expect(processor.process({ data: job })).rejects.toThrow(
      'provider down',
    );
    await processor.onFailed(
      { data: job, attemptsMade: 5, opts: { attempts: 5 } },
      new Error('provider down'),
    );

    expect(await stored(pasted.id)).toMatchObject({
      status: MemoryEntryStatus.FAILED,
      pasted: { text: PASTED.text, link: PASTED.link },
    });
    const failed = await timeline.get(user, id, pasted.id);
    expect(failed).toMatchObject({ status: 'FAILED', canRetry: true });
    expect(JSON.stringify(failed)).not.toContain(PASTED.text);

    complete.mockReset();
    complete.mockImplementationOnce(written);
    await expect(timeline.retry(user, id, pasted.id)).resolves.toMatchObject({
      status: 'WRITING',
      canRetry: false,
    });
    expect(lastJob().writeId).not.toBe(job.writeId);
    await processor.process({ data: lastJob() });

    const entry = await stored(pasted.id);
    expect(entry).toMatchObject({
      status: MemoryEntryStatus.WRITTEN,
      ...JOB_TEXT,
    });
    expect(entry?.pasted).not.toHaveProperty('text');
  });

  it('should drop the text when the user writes the entry, and the job then saves nothing', async () => {
    const id = await addSeries();
    const pasted = await timeline.paste(user, id, { ...PASTED, link: '' });

    await timeline.edit(user, id, pasted.id, {
      whatItSaid: 'Written by hand.',
    });
    complete.mockImplementationOnce(written);
    await processor.process({ data: lastJob() });

    const entry = await stored(pasted.id);
    expect(entry).toMatchObject({
      status: MemoryEntryStatus.WRITTEN,
      whatItSaid: 'Written by hand.',
      pasted: {},
    });
    expect(entry).not.toHaveProperty('howItWasTold');
    expect(complete).not.toHaveBeenCalled();
    await expect(timeline.get(user, id, pasted.id)).resolves.toMatchObject({
      pasted: {},
      canRetry: false,
    });
  });

  it('should keep the entry when it cannot be queued, for the sweep to re-queue', async () => {
    const id = await addSeries();
    enqueue.mockRejectedValueOnce(new Error('Redis is down'));

    const pasted = await timeline.paste(user, id, PASTED);

    expect(await stored(pasted.id)).toMatchObject({
      status: MemoryEntryStatus.WRITING,
      pasted: { text: PASTED.text },
    });
  });
});
