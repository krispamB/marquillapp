import 'dotenv/config';
import { randomUUID } from 'node:crypto';
import os from 'node:os';
import mongoose, { Connection, Model, Types } from 'mongoose';
import {
  Artifact,
  ArtifactSchema,
  ArtifactType,
} from '../database/schemas/artifact.schema';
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
    await Promise.all([artifacts.init(), seriesModel.init(), posts.init()]);
    membership = new SeriesMembershipService(
      artifacts,
      seriesModel,
      connection,
    );
    series = new SeriesService(
      seriesModel,
      users,
      connection,
      membership,
      new SeriesUpcomingService(artifacts, posts),
    );
  });

  afterAll(async () => {
    await connection.dropDatabase();
    await connection.close();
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

  it('should join, move and take out without touching updatedAt', async () => {
    const releases = await addSeries('Weekly releases');
    const calls = await addSeries('Customer calls');
    const id = await addArtifact();
    const user = owner.toString();

    await expect(membership.change(user, id, releases)).resolves.toEqual({
      id,
      series: { id: releases, name: 'Weekly releases' },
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

    await series.delete(owner.toString(), doomed.toString());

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
