import 'dotenv/config';
import { randomUUID } from 'node:crypto';
import os from 'node:os';
import mongoose, { Connection, Model, Types } from 'mongoose';
import {
  Artifact,
  ArtifactSchema,
  ArtifactType,
} from '../database/schemas/artifact.schema';
import {
  MemoryEntrySchema,
  MemoryEntryStatus,
  StoredMemoryEntry,
} from '../database/schemas/memory-entry.schema';
import { Post, PostSchema } from '../database/schemas/post.schema';
import { Series, SeriesSchema } from '../database/schemas/series.schema';
import { SeriesContextService } from './series-context.service';
import { SeriesEntriesService } from './series-entries.service';

/**
 * Which Memory Entries a run reads: a query mocks cannot check, and the one
 * `GET /series/:id` has to agree with. Run with `bun run test:mongo`; it works
 * in a database of its own, which it drops at the end.
 */
const MONGO_URI = process.env.MONGO_URI;
if (!MONGO_URI) {
  throw new Error(
    'test:mongo needs a Mongo replica set: start `docker compose up -d` and keep MONGO_URI in apps/api/.env',
  );
}

describe('What a run reads of its Series, against Mongo', () => {
  const owner = new Types.ObjectId();
  let connection: Connection;
  let artifacts: Model<Artifact>;
  let series: Model<Series>;
  let entries: Model<StoredMemoryEntry>;
  let reader: SeriesContextService;
  let timeline: SeriesEntriesService;

  beforeAll(async () => {
    connection = await mongoose
      .createConnection(MONGO_URI, {
        dbName: `series_context_test_${randomUUID()}`,
        // The driver loads this with import(), which Jest does not allow.
        runtimeAdapters: { os },
      })
      .asPromise();
    artifacts = connection.model(
      Artifact.name,
      ArtifactSchema,
    ) as unknown as Model<Artifact>;
    series = connection.model(
      Series.name,
      SeriesSchema,
    ) as unknown as Model<Series>;
    entries = connection.model(
      StoredMemoryEntry.name,
      MemoryEntrySchema,
    ) as unknown as Model<StoredMemoryEntry>;
    const posts = connection.model(
      Post.name,
      PostSchema,
    ) as unknown as Model<Post>;
    await Promise.all([artifacts.init(), series.init(), entries.init()]);
    reader = new SeriesContextService(artifacts, series, entries);
    // Counting needs no accounts and no queue.
    timeline = new SeriesEntriesService(
      entries,
      series,
      artifacts,
      posts,
      undefined as never,
      undefined as never,
      connection,
    );
  });

  afterAll(async () => {
    await connection.dropDatabase();
    await connection.close();
  });

  const newSeries = async (brief?: string) =>
    (
      await series.create({
        user: owner,
        name: 'Weekly releases',
        ...(brief ? { brief } : {}),
      })
    )._id;

  const newArtifact = async (seriesId?: Types.ObjectId) =>
    (
      await artifacts.create({
        user: owner,
        type: ArtifactType.POST,
        source: { prompt: 'We shipped', withResearch: false },
        ...(seriesId ? { series: seriesId } : {}),
      })
    )._id;

  const entry = (
    seriesId: Types.ObjectId,
    day: number,
    fields: Partial<StoredMemoryEntry> = {},
  ) => ({
    user: owner,
    series: seriesId,
    status: MemoryEntryStatus.WRITTEN,
    whatItSaid: `said ${day}`,
    howItWasTold: `told ${day}`,
    publishedAt: new Date(Date.UTC(2026, 0, day)),
    artifact: new Types.ObjectId(),
    writeId: randomUUID(),
    writeStartedAt: new Date(),
    ...fields,
  });

  const said = async (artifactId: Types.ObjectId) =>
    (await reader.readForArtifact(artifactId.toString()))?.entries.map(
      ({ whatItSaid }) => whatItSaid,
    );

  it('reads the newest 50, oldest first, with how it was told on the newest 10', async () => {
    const seriesId = await newSeries('For founders');
    const artifactId = await newArtifact(seriesId);
    // Stored out of order: only `publishedAt` may decide.
    const days = Array.from({ length: 53 }, (_, index) => index + 1);
    await entries.insertMany(
      [...days.filter((day) => day % 2), ...days.filter((day) => !(day % 2))]
        // A pasted post has no Artifact and counts like any other.
        .map((day) =>
          entry(
            seriesId,
            day,
            day === 53 ? { artifact: undefined, pasted: {} } : {},
          ),
        ),
    );

    const context = await reader.readForArtifact(artifactId.toString());

    expect(context).toMatchObject({
      name: 'Weekly releases',
      brief: 'For founders',
    });
    expect(context?.entries.map(({ whatItSaid }) => whatItSaid)).toEqual(
      days.slice(3).map((day) => `said ${day}`),
    );
    expect(
      context?.entries.flatMap(({ howItWasTold }) => howItWasTold ?? []),
    ).toEqual(days.slice(-10).map((day) => `told ${day}`));
  });

  it("drops the Artifact's own entry before it counts to 50 and to 10", async () => {
    const seriesId = await newSeries();
    const artifactId = await newArtifact(seriesId);
    await entries.insertMany([
      ...Array.from({ length: 51 }, (_, index) => entry(seriesId, index + 1)),
      entry(seriesId, 52, { artifact: artifactId }),
    ]);

    const context = await reader.readForArtifact(artifactId.toString());

    expect(context).not.toHaveProperty('brief');
    expect(context?.entries).toHaveLength(50);
    expect(context?.entries.at(-1)?.whatItSaid).toBe('said 51');
    expect(
      context?.entries.filter(({ howItWasTold }) => howItWasTold),
    ).toHaveLength(10);
  });

  it('reads only written entries of this Series, the ones GET /series/:id counts', async () => {
    const seriesId = await newSeries();
    const other = await newSeries();
    const artifactId = await newArtifact(seriesId);
    const unwritten = { whatItSaid: undefined, howItWasTold: undefined };
    await entries.insertMany([
      entry(seriesId, 1),
      entry(seriesId, 2, { status: MemoryEntryStatus.WRITING, ...unwritten }),
      entry(seriesId, 3, { status: MemoryEntryStatus.FAILED, ...unwritten }),
      entry(seriesId, 4, { status: MemoryEntryStatus.DELETED, ...unwritten }),
      entry(seriesId, 5, { howItWasTold: undefined }),
      entry(seriesId, 6, { publishedAt: undefined }),
      entry(other, 7),
      entry(seriesId, 8, { user: new Types.ObjectId() }),
    ]);

    const context = await reader.readForArtifact(artifactId.toString());
    const counts = await timeline.counts(owner.toString(), [seriesId]);

    expect(context?.entries).toEqual([
      {
        publishedAt: new Date(Date.UTC(2026, 0, 1)),
        whatItSaid: 'said 1',
        howItWasTold: 'told 1',
      },
      { publishedAt: new Date(Date.UTC(2026, 0, 5)), whatItSaid: 'said 5' },
    ]);
    expect(counts.get(seriesId.toString())?.writtenCount).toBe(
      context?.entries.length,
    );
  });

  it('follows the Artifact to the Series it is in now, and to none', async () => {
    const [first, second] = [await newSeries(), await newSeries()];
    await entries.insertMany([entry(first, 1), entry(second, 2)]);
    const artifactId = await newArtifact(first);
    expect(await said(artifactId)).toEqual(['said 1']);

    await artifacts.updateOne({ _id: artifactId }, { series: second });
    expect(await said(artifactId)).toEqual(['said 2']);

    // A launch can race the delete and keep the reference.
    await series.deleteOne({ _id: second });
    expect(await said(artifactId)).toBeUndefined();
    expect(await said(await newArtifact())).toBeUndefined();
  });
});
