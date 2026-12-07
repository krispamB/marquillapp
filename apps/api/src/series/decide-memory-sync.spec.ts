import { Types } from 'mongoose';
import { MemoryEntryStatus } from '../database/schemas/memory-entry.schema';
import { decideMemorySync } from './decide-memory-sync';

describe('decideMemorySync', () => {
  const series = new Types.ObjectId();
  const other = new Types.ObjectId();
  const first = {
    post: new Types.ObjectId(),
    version: 2,
    publishedAt: new Date('2026-12-05'),
  };
  const later = {
    post: new Types.ObjectId(),
    version: 3,
    publishedAt: new Date('2026-12-07'),
  };
  const posts = [later, first];
  const written = { status: MemoryEntryStatus.WRITTEN, series };
  const marker = { status: MemoryEntryStatus.DELETED, series };

  it('should remove an entry or marker when there is no Series', () => {
    for (const entry of [written, marker, null]) {
      expect(decideMemorySync(undefined, posts, entry)).toEqual({
        kind: 'remove',
      });
    }
  });

  it('should create from the earliest publish when there is no entry', () => {
    expect(decideMemorySync(series, posts, null)).toEqual({
      kind: 'create',
      first,
    });
  });

  it.each(Object.values(MemoryEntryStatus))(
    'should keep a %s entry and update its date in the same Series',
    (status) => {
      expect(decideMemorySync(series, posts, { ...written, status })).toEqual({
        kind: 'keep',
        publishedAt: first.publishedAt,
      });
    },
  );

  it.each([
    MemoryEntryStatus.WRITING,
    MemoryEntryStatus.FAILED,
    MemoryEntryStatus.WRITTEN,
  ])('should move a %s entry across Series', (status) => {
    expect(decideMemorySync(other, posts, { ...written, status })).toEqual({
      kind: 'move',
      publishedAt: first.publishedAt,
    });
  });

  it('should replace a marker when the Artifact moves Series', () => {
    expect(decideMemorySync(other, posts, marker)).toEqual({
      kind: 'create',
      first,
    });
  });

  it('should keep a marker without a date in the same Series after the last Post is removed', () => {
    expect(decideMemorySync(series, [], marker)).toEqual({ kind: 'keep' });
  });

  it('should remove other entries when there is no published Post', () => {
    expect(decideMemorySync(series, [], written)).toEqual({ kind: 'remove' });
    expect(decideMemorySync(other, [], marker)).toEqual({ kind: 'remove' });
    expect(decideMemorySync(series, [], null)).toEqual({ kind: 'remove' });
  });
});
