import { Types } from 'mongoose';
import { PostStatus } from '../database/schemas/post.schema';
import { orderUpcoming } from './series-upcoming.service';

describe('orderUpcoming', () => {
  const artifact = () => new Types.ObjectId();
  const post = (
    id: Types.ObjectId,
    status: PostStatus,
    scheduledAt?: string,
  ) => ({
    status,
    artifacts: [{ artifact: id, version: 1 }],
    ...(scheduledAt ? { scheduledAt: new Date(scheduledAt) } : {}),
  });

  it('should put scheduled Artifacts first by date, and keep drafts in order', () => {
    const [draft, later, sooner, newerDraft] = Array.from(
      { length: 4 },
      artifact,
    );

    expect(
      orderUpcoming(
        [draft, later, sooner, newerDraft],
        [
          post(later, PostStatus.SCHEDULED, '2027-02-02'),
          post(sooner, PostStatus.SCHEDULED, '2027-02-01'),
        ],
      ),
    ).toEqual([
      { artifact: sooner, scheduledAt: new Date('2027-02-01') },
      { artifact: later, scheduledAt: new Date('2027-02-02') },
      { artifact: draft },
      { artifact: newerDraft },
    ]);
  });

  it('should leave out an Artifact published once, even if it is scheduled again', () => {
    const id = artifact();

    expect(
      orderUpcoming(
        [id],
        [
          post(id, PostStatus.SCHEDULED, '2027-02-01'),
          post(id, PostStatus.PUBLISHED),
        ],
      ),
    ).toEqual([]);
  });

  it('should date an Artifact by its earliest scheduled Post', () => {
    const id = artifact();

    expect(
      orderUpcoming(
        [id],
        [
          post(id, PostStatus.SCHEDULED, '2027-02-02'),
          post(id, PostStatus.SCHEDULED, '2027-02-01'),
        ],
      ),
    ).toEqual([{ artifact: id, scheduledAt: new Date('2027-02-01') }]);
  });
});
