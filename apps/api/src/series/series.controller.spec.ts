import {
  CanActivate,
  ExecutionContext,
  INestApplication,
  ValidationPipe,
} from '@nestjs/common';
import { getConnectionToken, getModelToken } from '@nestjs/mongoose';
import { ThrottlerModule, minutes } from '@nestjs/throttler';
import { Test } from '@nestjs/testing';
import type { Server } from 'http';
import { Types } from 'mongoose';
import request from 'supertest';

jest.mock('../auth/clerk/clerk-auth.guard', () => ({
  ClerkAuthGuard: class ClerkAuthGuard {},
}));

import { ClerkAuthGuard } from '../auth/clerk/clerk-auth.guard';
import { Artifact } from '../database/schemas/artifact.schema';
import { Post } from '../database/schemas/post.schema';
import { Series } from '../database/schemas/series.schema';
import { ConnectedAccount } from '../database/schemas/connected-account.schema';
import {
  MemoryEntryStatus,
  StoredMemoryEntry,
} from '../database/schemas/memory-entry.schema';
import { MemoryEntryQueue } from '../workflow/memory-entry.queue';
import { SeriesEntriesService } from './series-entries.service';
import { SeriesMemoryService } from './series-memory.service';
import { User } from '../database/schemas/user.schema';
import { SeriesController } from './series.controller';
import { SeriesMembershipService } from './series-membership.service';
import { SeriesUpcomingService } from './series-upcoming.service';
import { SeriesService } from './series.service';

interface Row {
  _id: Types.ObjectId;
  user: Types.ObjectId;
  name: string;
  brief?: string;
}
type Filter = { _id?: Types.ObjectId; user: Types.ObjectId };
type Change = { $set: Partial<Row>; $unset?: { brief: '' } };

/** The few Series model calls the service makes, over an array. */
const makeSeriesModel = (rows: Row[]) => {
  const matching = ({ _id, user }: Filter) =>
    rows.filter(
      (row) => row.user.equals(user) && (!_id || row._id.equals(_id)),
    );
  const lean = <T>(value: T) => ({ lean: () => Promise.resolve(value) });
  return {
    find: (filter: Filter) => ({
      sort: () => lean(matching(filter).reverse()),
    }),
    findOne: (filter: Filter) => lean(matching(filter)[0] ?? null),
    countDocuments: (filter: Filter) =>
      Promise.resolve(matching(filter).length),
    create: (docs: Omit<Row, '_id'>[]) => {
      const created = docs.map((doc) => ({
        _id: new Types.ObjectId(),
        ...doc,
      }));
      rows.push(...created);
      return Promise.resolve(created);
    },
    findOneAndUpdate: (filter: Filter, { $set, $unset }: Change) => {
      const [row] = matching(filter);
      if (!row) return lean(null);
      Object.assign(row, $set);
      if ($unset) delete row.brief;
      return lean(row);
    },
    exists: (filter: Filter) => Promise.resolve(matching(filter)[0] ?? null),
    deleteOne: (filter: Filter) => {
      const [row] = matching(filter);
      if (row) rows.splice(rows.indexOf(row), 1);
      return Promise.resolve({ deletedCount: row ? 1 : 0 });
    },
  };
};

// Requests go through the real pipe, DTOs and SeriesService, so these also
// cover the service. Only Mongo and the guards are replaced. What a Series does
// to its Artifacts needs real transactions: series-membership.mongo-spec.ts.
describe('SeriesController', () => {
  const owner = new Types.ObjectId();
  const stranger = new Types.ObjectId();
  let rows: Row[];
  let entries: StoredMemoryEntry[];
  let app: INestApplication<Server>;

  /** Stands in for ClerkAuthGuard: attaches the user named by a header. */
  const headerUser: CanActivate = {
    canActivate: (context: ExecutionContext) => {
      const req = context.switchToHttp().getRequest<{
        headers: Record<string, string>;
        user?: { _id: Types.ObjectId };
      }>();
      req.user = { _id: new Types.ObjectId(req.headers['x-user']) };
      return true;
    },
  };

  const send = (
    method: 'get' | 'post' | 'patch' | 'delete',
    path: string,
    body?: object,
    user = owner,
  ) =>
    request(app.getHttpServer())
      [method](path)
      .set('x-user', user.toString())
      .send(body);

  const addSeries = (fields: Partial<Row> = {}) => {
    const row = {
      _id: new Types.ObjectId(),
      user: owner,
      name: 'Weekly releases',
      ...fields,
    };
    rows.push(row);
    const id = row._id.toString();
    return { id, path: `/series/${id}` };
  };

  const addEntry = (
    seriesId: string,
    status: MemoryEntryStatus,
    user = owner,
  ) => {
    const entry: StoredMemoryEntry = {
      _id: new Types.ObjectId(),
      series: new Types.ObjectId(seriesId),
      user,
      status,
      writeId: 'old-write',
      writeStartedAt: new Date(),
    };
    entries.push(entry);
    return entry._id.toString();
  };

  beforeEach(async () => {
    rows = [];
    entries = [];
    const moduleRef = await Test.createTestingModule({
      imports: [ThrottlerModule.forRoot([{ ttl: minutes(1), limit: 120 }])],
      controllers: [SeriesController],
      providers: [
        SeriesService,
        SeriesMembershipService,
        SeriesUpcomingService,
        SeriesEntriesService,
        { provide: SeriesMemoryService, useValue: { sync: jest.fn() } },
        { provide: MemoryEntryQueue, useValue: { enqueue: jest.fn() } },
        { provide: getModelToken(ConnectedAccount.name), useValue: {} },
        {
          provide: getModelToken(StoredMemoryEntry.name),
          useValue: {
            aggregate: () => Promise.resolve([]),
            deleteMany: () => Promise.resolve({ deletedCount: 0 }),
            findOne: ({
              _id,
              user,
              series,
            }: {
              _id: Types.ObjectId;
              user: Types.ObjectId;
              series: Types.ObjectId;
            }) => ({
              lean: () =>
                Promise.resolve(
                  entries.find(
                    (entry) =>
                      entry._id.equals(_id) &&
                      entry.user.equals(user) &&
                      entry.series.equals(series),
                  ) ?? null,
                ),
            }),
          },
        },
        {
          provide: getModelToken(Artifact.name),
          useValue: {
            collection: { name: 'artifacts' },
            find: () => ({
              sort: () => ({ lean: () => Promise.resolve([]) }),
              lean: () => Promise.resolve([]),
            }),
            updateMany: () => Promise.resolve({ matchedCount: 0 }),
          },
        },
        {
          provide: getModelToken(Post.name),
          useValue: { collection: { name: 'posts' } },
        },
        {
          provide: getModelToken(Series.name),
          useValue: makeSeriesModel(rows),
        },
        {
          provide: getModelToken(User.name),
          useValue: { updateOne: jest.fn() },
        },
        {
          provide: getConnectionToken(),
          useValue: { transaction: (run: () => unknown) => run() },
        },
      ],
    })
      .overrideGuard(ClerkAuthGuard)
      .useValue(headerUser)
      .compile();
    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ transform: true }));
    await app.init();
  });

  afterEach(() => app.close());

  describe('POST /series', () => {
    it('should trim the text and return the new Series', async () => {
      const body: unknown = (
        await send('post', '/series', {
          name: '  Weekly releases ',
          brief: ' For founders. ',
        }).expect(201)
      ).body;

      expect(body).toMatchObject({
        statusCode: 201,
        data: {
          id: rows[0]._id.toString(),
          name: 'Weekly releases',
          brief: 'For founders.',
          entryCount: 0,
          pastedCount: 0,
          reads: { read: 0, skipped: 0, scheduled: 0 },
        },
      });
    });

    it('should store no brief when it is blank', async () => {
      const body: unknown = (
        await send('post', '/series', {
          name: 'Weekly releases',
          brief: '   ',
        }).expect(201)
      ).body;

      expect(rows[0]).not.toHaveProperty('brief');
      expect(body).not.toHaveProperty('data.brief');
    });

    it('should accept a name and brief exactly at their limits', () =>
      send('post', '/series', {
        name: 'n'.repeat(100),
        brief: 'b'.repeat(1000),
      }).expect(201));

    it.each([
      ['a missing name', {}],
      ['a blank name', { name: '   ' }],
      ['a name over 100 characters', { name: 'n'.repeat(101) }],
      ['a brief over 1,000 characters', { name: 'n', brief: 'b'.repeat(1001) }],
      ['a null brief', { name: 'n', brief: null }],
    ])('should refuse %s', async (_case, body) => {
      await send('post', '/series', body).expect(400);
      expect(rows).toHaveLength(0);
    });

    it('should refuse a 51st Series, and count only the caller’s own', async () => {
      for (let i = 0; i < 50; i += 1) addSeries();

      const body: unknown = (
        await send('post', '/series', {
          name: 'One more',
        })
      ).body;

      expect(body).toEqual({
        statusCode: 409,
        code: 'series.limit_reached',
        limit: 50,
        message:
          'You have 50 Series, the most you can keep. Delete one to start another.',
      });
      expect(rows).toHaveLength(50);
      await send('post', '/series', { name: 'Mine' }, stranger).expect(201);
    });
  });

  describe('GET /series', () => {
    it('should list only the caller’s Series', async () => {
      const mine = addSeries({ brief: 'For founders.' });
      addSeries({ user: stranger });

      const body: unknown = (await send('get', '/series').expect(200)).body;

      expect(body).toMatchObject({ statusCode: 200 });
      expect((body as { data: unknown }).data).toEqual([
        {
          id: mine.id,
          name: 'Weekly releases',
          postCount: 0,
          failedCount: 0,
        },
      ]);
    });
  });

  describe('PATCH /series/:id', () => {
    it('should change only the fields it is given', async () => {
      const { path } = addSeries({ brief: 'For founders.' });

      await send('patch', path, { name: 'Releases' }).expect(200);
      expect(rows[0]).toMatchObject({
        name: 'Releases',
        brief: 'For founders.',
      });

      await send('patch', path, { brief: 'For CTOs.' }).expect(200);
      expect(rows[0]).toMatchObject({ name: 'Releases', brief: 'For CTOs.' });
    });

    it('should remove the brief when it is emptied', async () => {
      const { path } = addSeries({ brief: 'For founders.' });

      const body: unknown = (
        await send('patch', path, {
          brief: ' ',
        }).expect(200)
      ).body;

      expect(rows[0]).not.toHaveProperty('brief');
      expect(body).not.toHaveProperty('data.brief');
    });

    it.each([{ name: '' }, { name: null }, { brief: null }])(
      'should refuse %j',
      async (body) => {
        const { path } = addSeries();
        await send('patch', path, body).expect(400);
        expect(rows[0].name).toBe('Weekly releases');
      },
    );
  });

  describe('DELETE /series/:id', () => {
    it('should delete the Series, and answer 404 the second time', async () => {
      const { path } = addSeries();

      await send('delete', path).expect(200);

      expect(rows).toHaveLength(0);
      await send('delete', path).expect(404);
    });
  });

  describe('Memory Entry routes', () => {
    it('should answer 404 for another user’s Series or entry', async () => {
      const own = addSeries();
      const other = addSeries({ user: stranger });
      const strangerEntry = addEntry(
        other.id,
        MemoryEntryStatus.FAILED,
        stranger,
      );

      await send('get', `${other.path}/entries`).expect(404);
      await send('get', `${other.path}/entries/${strangerEntry}`).expect(404);
      await send('post', `${other.path}/entries/${strangerEntry}/retry`).expect(
        404,
      );
      await send('post', `${own.path}/entries/${strangerEntry}/retry`).expect(
        404,
      );
      await send('get', `${own.path}/entries/invalid`).expect(404);
      await send('get', `${own.path}/entries?page=0`).expect(400);
    });

    it('should distinguish a non-failed entry from a missing source', async () => {
      const { id, path } = addSeries();
      const writing = addEntry(id, MemoryEntryStatus.WRITING);
      const failed = addEntry(id, MemoryEntryStatus.FAILED);

      await send('post', `${path}/entries/${writing}/retry`)
        .expect(409)
        .expect(({ body }) => {
          expect(body).toMatchObject({ code: 'series.entry_not_failed' });
        });
      await send('post', `${path}/entries/${failed}/retry`)
        .expect(409)
        .expect(({ body }) => {
          expect(body).toMatchObject({ code: 'series.source_unavailable' });
        });
    });

    it('should limit retries to 30 per user per hour', async () => {
      const { id, path } = addSeries();
      const entry = addEntry(id, MemoryEntryStatus.WRITING);
      for (let attempt = 0; attempt < 30; attempt++) {
        await send('post', `${path}/entries/${entry}/retry`).expect(409);
      }
      await send('post', `${path}/entries/${entry}/retry`).expect(429);
      await send(
        'post',
        `${path}/entries/${entry}/retry`,
        undefined,
        stranger,
      ).expect(404);
    });
  });

  describe('ownership', () => {
    it.each(['get', 'patch', 'delete'] as const)(
      'should answer 404 to %s of another user’s Series, and change nothing',
      async (method) => {
        const { path } = addSeries({ user: stranger });
        const body = method === 'patch' ? { name: 'Taken' } : undefined;

        await send(method, path, body).expect(404);

        expect(rows).toHaveLength(1);
        expect(rows[0].name).toBe('Weekly releases');
      },
    );

    it('should answer 404 for what is upcoming in another user’s Series', async () => {
      const { path } = addSeries({ user: stranger });

      await send('get', `${path}/upcoming`).expect(404);
      await send('get', `${path}/upcoming`, undefined, stranger).expect(200);
    });

    it('should answer 404 to an id that is not one', () =>
      send('get', '/series/not-an-id').expect(404));
  });
});
