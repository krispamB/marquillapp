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
type EntryFilter = {
  _id: Types.ObjectId;
  user: Types.ObjectId;
  series: Types.ObjectId;
  status?: { $ne: MemoryEntryStatus };
  whatItSaid?: { $exists: true };
  artifact?: { $type: 'objectId' } | { $exists: false };
};
type EntryUpdate = {
  $set: Partial<StoredMemoryEntry>;
  $unset?: Record<string, ''>;
};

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
  let enqueue: jest.Mock;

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
    fields: Partial<StoredMemoryEntry> = {},
  ) => {
    const entry: StoredMemoryEntry = {
      _id: new Types.ObjectId(),
      series: new Types.ObjectId(seriesId),
      user,
      status,
      writeId: 'old-write',
      writeStartedAt: new Date(),
      publishedAt: new Date('2026-01-12'),
      ...fields,
    };
    entries.push(entry);
    return entry._id.toString();
  };

  /** The filters SeriesEntriesService uses, over the `entries` array. */
  const findEntry = (filter: EntryFilter) =>
    entries.find(
      (entry) =>
        entry._id.equals(filter._id) &&
        entry.user.equals(filter.user) &&
        entry.series.equals(filter.series) &&
        (!filter.status || entry.status !== filter.status.$ne) &&
        (!filter.whatItSaid || entry.whatItSaid !== undefined) &&
        (!filter.artifact ||
          ('$type' in filter.artifact ? !!entry.artifact : !entry.artifact)),
    ) ?? null;
  const applyUpdate = (
    entry: StoredMemoryEntry,
    { $set, $unset = {} }: EntryUpdate,
  ) => {
    Object.assign(entry, $set);
    for (const key of Object.keys($unset)) {
      if (key === 'pasted.text') delete entry.pasted?.text;
      else delete (entry as unknown as Record<string, unknown>)[key];
    }
  };

  beforeEach(async () => {
    rows = [];
    entries = [];
    enqueue = jest.fn().mockResolvedValue(undefined);
    const moduleRef = await Test.createTestingModule({
      imports: [ThrottlerModule.forRoot([{ ttl: minutes(1), limit: 120 }])],
      controllers: [SeriesController],
      providers: [
        SeriesService,
        SeriesMembershipService,
        SeriesUpcomingService,
        SeriesEntriesService,
        { provide: SeriesMemoryService, useValue: { sync: jest.fn() } },
        { provide: MemoryEntryQueue, useValue: { enqueue } },
        { provide: getModelToken(ConnectedAccount.name), useValue: {} },
        {
          provide: getModelToken(StoredMemoryEntry.name),
          useValue: {
            aggregate: () => Promise.resolve([]),
            deleteMany: () => Promise.resolve({ deletedCount: 0 }),
            countDocuments: (filter: {
              series: Types.ObjectId;
              pasted: { $exists: true };
            }) =>
              Promise.resolve(
                entries.filter(
                  (entry) => entry.series.equals(filter.series) && entry.pasted,
                ).length,
              ),
            create: (docs: StoredMemoryEntry[]) => {
              entries.push(...docs.map((doc) => ({ ...doc })));
              return Promise.resolve(docs);
            },
            findOne: (filter: EntryFilter) => ({
              lean: () => Promise.resolve(findEntry(filter)),
            }),
            findOneAndUpdate: (filter: EntryFilter, update: EntryUpdate) => {
              const entry = findEntry(filter);
              if (entry) applyUpdate(entry, update);
              return { lean: () => Promise.resolve(entry) };
            },
            updateOne: (filter: EntryFilter, update: EntryUpdate) => {
              const entry = findEntry(filter);
              if (entry) applyUpdate(entry, update);
              return Promise.resolve({ matchedCount: entry ? 1 : 0 });
            },
            deleteOne: (filter: EntryFilter) => {
              const entry = findEntry(filter);
              if (entry) entries.splice(entries.indexOf(entry), 1);
              return Promise.resolve({ deletedCount: entry ? 1 : 0 });
            },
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
      for (const path of [other.path, own.path]) {
        await send('patch', `${path}/entries/${strangerEntry}`, {
          whatItSaid: 'Taken',
        }).expect(404);
        await send('delete', `${path}/entries/${strangerEntry}`).expect(404);
      }
      expect(entries).toEqual([
        expect.objectContaining({ status: MemoryEntryStatus.FAILED }),
      ]);
      expect(entries[0]).not.toHaveProperty('whatItSaid');
      await send('get', `${own.path}/entries/invalid`).expect(404);
      await send('patch', `${own.path}/entries/invalid`, {
        whatItSaid: 'Text',
      }).expect(404);
      await send('delete', `${own.path}/entries/invalid`).expect(404);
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

  describe('POST /series/:id/entries', () => {
    const paste = (path: string, body: object, user = owner) =>
      send('post', `${path}/entries`, body, user);
    const post = {
      text: 'We shipped v2 today.',
      publishedOn: '2026-01-12',
    };

    it('should create a WRITING entry from trimmed text, queue it, and never return the text', async () => {
      const { id, path } = addSeries();

      const { body } = (await paste(path, {
        text: '  We shipped v2 today.  ',
        publishedOn: '2026-01-12',
        link: ' https://www.LinkedIn.com/posts/someone_v2-activity-1 ',
      }).expect(201)) as { body: { data: unknown } };

      expect(entries).toEqual([
        expect.objectContaining({
          series: new Types.ObjectId(id),
          user: owner,
          status: MemoryEntryStatus.WRITING,
          publishedAt: new Date('2026-01-12T00:00:00.000Z'),
          pasted: {
            text: 'We shipped v2 today.',
            link: 'https://www.linkedin.com/posts/someone_v2-activity-1',
          },
        }),
      ]);
      const [entry] = entries;
      expect(enqueue).toHaveBeenCalledWith({
        entryId: entry._id.toString(),
        writeId: entry.writeId,
      });
      expect(body.data).toEqual({
        id: entry._id.toString(),
        status: 'WRITING',
        publishedAt: '2026-01-12T00:00:00.000Z',
        canRetry: false,
        publications: [],
        pasted: {
          link: 'https://www.linkedin.com/posts/someone_v2-activity-1',
        },
      });
      expect(JSON.stringify(body)).not.toContain('shipped');
    });

    it('should store no link when it is omitted or empty', async () => {
      const { path } = addSeries();

      await paste(path, post).expect(201);
      await paste(path, { ...post, link: '' })
        .expect(201)
        .expect(({ body }) =>
          expect(body).toMatchObject({ data: { pasted: {} } }),
        );

      expect(entries.map(({ pasted }) => pasted)).toEqual([
        { text: post.text },
        { text: post.text },
      ]);
    });

    it.each([
      ['empty text', { text: '' }],
      ['blank text', { text: '   ' }],
      ['text over 3,000 characters', { text: 'a'.repeat(3001) }],
      ['null text', { text: null }],
      ['no date', { publishedOn: undefined }],
      ['a date that does not exist', { publishedOn: '2026-02-30' }],
      ['a leap day in a common year', { publishedOn: '2025-02-29' }],
      ['an unpadded date', { publishedOn: '2026-1-12' }],
      ['a timestamp', { publishedOn: '2026-01-12T00:00:00Z' }],
      ['a date before LinkedIn', { publishedOn: '2002-12-31' }],
      ['a null link', { link: null }],
      ['an http link', { link: 'http://www.linkedin.com/posts/x' }],
      ['a lookalike host', { link: 'https://linkedin.com.evil.test/posts/x' }],
      ['a lookalike domain', { link: 'https://evil-linkedin.com/posts/x' }],
      ['credentials', { link: 'https://linkedin.com@evil.test/posts/x' }],
      ['a user on the host', { link: 'https://user@www.linkedin.com/x' }],
      ['a port', { link: 'https://www.linkedin.com:8443/x' }],
      ['an empty label', { link: 'https://evil..linkedin.com/x' }],
      ['another scheme', { link: 'javascript://www.linkedin.com/%0Aalert(1)' }],
      ['a relative link', { link: '/posts/x' }],
      [
        'a link over 1,000 characters',
        { link: `https://www.linkedin.com/${'a'.repeat(1000)}` },
      ],
    ])(
      'should refuse %s with 400 and create nothing',
      async (_case, change) => {
        const { path } = addSeries();

        await paste(path, { ...post, ...change }).expect(400);

        expect(entries).toHaveLength(0);
        expect(enqueue).not.toHaveBeenCalled();
      },
    );

    it('should accept text of exactly 3,000 characters and a 2024 leap day', async () => {
      const { path } = addSeries();

      await paste(path, {
        text: 'a'.repeat(3000),
        publishedOn: '2024-02-29',
        link: 'https://linkedin.com/feed/update/urn:li:activity:1',
      }).expect(201);
    });

    it('should accept a date that is already today in UTC+14, and refuse the day after', async () => {
      const { path } = addSeries();
      // 10:00 UTC on 1 March is midnight on 2 March in UTC+14.
      const now = jest
        .spyOn(Date, 'now')
        .mockReturnValue(Date.parse('2026-03-01T10:00:00Z'));
      try {
        await paste(path, { ...post, publishedOn: '2026-03-02' }).expect(201);
        await paste(path, { ...post, publishedOn: '2026-03-03' }).expect(400);
        now.mockReturnValue(Date.parse('2026-03-01T09:59:59Z'));
        await paste(path, { ...post, publishedOn: '2026-03-02' }).expect(400);
      } finally {
        now.mockRestore();
      }
      expect(entries).toHaveLength(1);
    });

    it('should refuse a 51st pasted post with series.pasted_limit_reached, whatever their status', async () => {
      const { id, path } = addSeries();
      const other = addSeries();
      const statuses = [MemoryEntryStatus.WRITING, MemoryEntryStatus.FAILED];
      for (let index = 0; index < 49; index++) {
        addEntry(id, statuses[index % 2] ?? MemoryEntryStatus.WRITTEN, owner, {
          pasted: index % 3 ? { text: 'Pasted' } : {},
        });
      }
      // Entries for Artifacts and other Series' pasted posts do not count.
      addEntry(id, MemoryEntryStatus.WRITTEN, owner, {
        artifact: new Types.ObjectId(),
      });
      addEntry(other.id, MemoryEntryStatus.WRITING, owner, {
        pasted: { text: 'Pasted' },
      });

      await paste(path, post).expect(201);
      await paste(path, post)
        .expect(409)
        .expect(({ body }) =>
          expect(body).toEqual({
            statusCode: 409,
            code: 'series.pasted_limit_reached',
            limit: 50,
            message:
              'This Series has 50 posts from elsewhere, the most it can keep. Delete one to add another.',
          }),
        );
      expect(entries).toHaveLength(52);
      expect(enqueue).toHaveBeenCalledTimes(1);
      await paste(other.path, post).expect(201);
    });

    it('should answer 404 for another user’s Series or an id that is not one', async () => {
      const { path } = addSeries({ user: stranger });

      await paste(path, post).expect(404);
      await paste('/series/not-an-id', post).expect(404);

      expect(entries).toHaveLength(0);
      await paste(path, post, stranger).expect(201);
    });

    it('should keep the entry and answer 201 when it cannot be queued', async () => {
      const { path } = addSeries();
      enqueue.mockRejectedValueOnce(new Error('Redis is down'));

      await paste(path, post)
        .expect(201)
        .expect(({ body }) =>
          expect(body).toMatchObject({ data: { status: 'WRITING' } }),
        );

      expect(entries).toHaveLength(1);
    });

    it('should limit pastes to 60 per user per hour', async () => {
      const { path } = addSeries();
      for (let attempt = 0; attempt < 60; attempt++) {
        await paste(path, { ...post, text: '' }).expect(400);
      }
      await paste(path, post).expect(429);
      await paste(path, post, stranger).expect(404);
    });
  });

  describe('PATCH /series/:id/entries/:entryId', () => {
    const stored = (id: string) =>
      entries.find((entry) => entry._id.toString() === id);

    it('should write a WRITING entry by hand, trimmed, and drop the pasted text', async () => {
      const { id, path } = addSeries();
      const entry = addEntry(id, MemoryEntryStatus.WRITING, owner, {
        pasted: { link: 'https://www.linkedin.com/posts/1', text: 'Pasted' },
      });

      const body: unknown = (
        await send('patch', `${path}/entries/${entry}`, {
          whatItSaid: '  Shipped v2. ',
          howItWasTold: ' Opened with a number. ',
        }).expect(200)
      ).body;

      expect(body).toMatchObject({
        statusCode: 200,
        data: {
          id: entry,
          status: MemoryEntryStatus.WRITTEN,
          whatItSaid: 'Shipped v2.',
          howItWasTold: 'Opened with a number.',
          canRetry: false,
          pasted: { link: 'https://www.linkedin.com/posts/1' },
        },
      });
      expect(stored(entry)?.editedAt).toBeInstanceOf(Date);
      expect(stored(entry)?.pasted).toEqual({
        link: 'https://www.linkedin.com/posts/1',
      });
    });

    it('should accept text exactly at the limits on a FAILED entry', async () => {
      const { id, path } = addSeries();
      const entry = addEntry(id, MemoryEntryStatus.FAILED, owner, {
        sourceUnavailable: true,
      });

      await send('patch', `${path}/entries/${entry}`, {
        whatItSaid: 'w'.repeat(600),
        howItWasTold: 'h'.repeat(400),
      }).expect(200);

      expect(stored(entry)).toMatchObject({
        status: MemoryEntryStatus.WRITTEN,
        whatItSaid: 'w'.repeat(600),
        howItWasTold: 'h'.repeat(400),
      });
      expect(stored(entry)).not.toHaveProperty('sourceUnavailable');
    });

    it('should change only the field it is given, and clear how it was told when emptied', async () => {
      const { id, path } = addSeries();
      const entry = addEntry(id, MemoryEntryStatus.WRITTEN, owner, {
        whatItSaid: 'Shipped v2.',
        howItWasTold: 'Opened with a number.',
      });

      await send('patch', `${path}/entries/${entry}`, {
        howItWasTold: 'Opened with a question.',
      }).expect(200);
      expect(stored(entry)).toMatchObject({
        whatItSaid: 'Shipped v2.',
        howItWasTold: 'Opened with a question.',
      });

      const body: unknown = (
        await send('patch', `${path}/entries/${entry}`, {
          howItWasTold: '  ',
        }).expect(200)
      ).body;
      expect(stored(entry)).not.toHaveProperty('howItWasTold');
      expect(body).not.toHaveProperty('data.howItWasTold');
      expect(stored(entry)?.whatItSaid).toBe('Shipped v2.');
    });

    it('should refuse a first write without what it said', async () => {
      const { id, path } = addSeries();
      const entry = addEntry(id, MemoryEntryStatus.WRITING);

      await send('patch', `${path}/entries/${entry}`, {
        howItWasTold: 'Opened with a number.',
      })
        .expect(400)
        .expect(({ body }) => {
          expect(body).toMatchObject({ code: 'series.what_it_said_required' });
        });
      expect(stored(entry)).toMatchObject({
        status: MemoryEntryStatus.WRITING,
      });
      expect(stored(entry)).not.toHaveProperty('howItWasTold');
    });

    it.each([
      ['an empty what it said', { whatItSaid: '' }],
      ['a blank what it said', { whatItSaid: '   ' }],
      ['a null what it said', { whatItSaid: null }],
      ['a null how it was told', { howItWasTold: null }],
      ['what it said over 600 characters', { whatItSaid: 'w'.repeat(601) }],
      [
        'how it was told over 400 characters',
        { whatItSaid: 'w', howItWasTold: 'h'.repeat(401) },
      ],
      ['a number', { whatItSaid: 42 }],
    ])('should refuse %s and change nothing', async (_case, body) => {
      const { id, path } = addSeries();
      const entry = addEntry(id, MemoryEntryStatus.WRITTEN, owner, {
        whatItSaid: 'Shipped v2.',
      });

      await send('patch', `${path}/entries/${entry}`, body).expect(400);

      expect(stored(entry)).toMatchObject({ whatItSaid: 'Shipped v2.' });
      expect(stored(entry)).not.toHaveProperty('editedAt');
    });

    it('should return the entry unchanged for an empty body', async () => {
      const { id, path } = addSeries();
      const entry = addEntry(id, MemoryEntryStatus.WRITING);

      await send('patch', `${path}/entries/${entry}`, {})
        .expect(200)
        .expect(({ body }) => {
          expect(body).toMatchObject({
            data: { id: entry, status: MemoryEntryStatus.WRITING },
          });
        });
      expect(stored(entry)).not.toHaveProperty('editedAt');
    });

    it('should answer 404 for a deleted marker, with or without a body', async () => {
      const { id, path } = addSeries();
      const marker = addEntry(id, MemoryEntryStatus.DELETED, owner, {
        artifact: new Types.ObjectId(),
      });

      await send('patch', `${path}/entries/${marker}`, {
        whatItSaid: 'Back again',
      }).expect(404);
      await send('patch', `${path}/entries/${marker}`, {}).expect(404);
      expect(stored(marker)).toMatchObject({
        status: MemoryEntryStatus.DELETED,
      });
      expect(stored(marker)).not.toHaveProperty('whatItSaid');
    });
  });

  describe('DELETE /series/:id/entries/:entryId', () => {
    it('should leave a marker with no text for an Artifact’s entry', async () => {
      const { id, path } = addSeries();
      const artifact = new Types.ObjectId();
      const entry = addEntry(id, MemoryEntryStatus.WRITTEN, owner, {
        artifact,
        source: { post: new Types.ObjectId(), version: 1 },
        whatItSaid: 'Shipped v2.',
        howItWasTold: 'Opened with a number.',
        editedAt: new Date(),
      });

      await send('delete', `${path}/entries/${entry}`)
        .expect(200)
        .expect(({ body }) => {
          expect(body).toMatchObject({ data: { id: entry } });
        });

      expect(entries).toHaveLength(1);
      expect(entries[0]).toEqual({
        _id: new Types.ObjectId(entry),
        user: owner,
        series: new Types.ObjectId(id),
        artifact,
        status: MemoryEntryStatus.DELETED,
        publishedAt: new Date('2026-01-12'),
        writeId: 'old-write',
        writeStartedAt: expect.any(Date) as Date,
      });
      await send('delete', `${path}/entries/${entry}`).expect(404);
    });

    it('should remove a pasted entry outright', async () => {
      const { id, path } = addSeries();
      const entry = addEntry(id, MemoryEntryStatus.WRITING, owner, {
        pasted: { text: 'Pasted' },
      });

      await send('delete', `${path}/entries/${entry}`).expect(200);

      expect(entries).toHaveLength(0);
      await send('delete', `${path}/entries/${entry}`).expect(404);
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
