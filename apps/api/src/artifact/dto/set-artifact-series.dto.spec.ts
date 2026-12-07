import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { SetArtifactSeriesDto } from './set-artifact-series.dto';

describe('SetArtifactSeriesDto', () => {
  const errors = (body: object) =>
    validate(plainToInstance(SetArtifactSeriesDto, body));

  it('should accept an id, and null to take the Artifact out', async () => {
    expect(await errors({ seriesId: '665f1a7f8f1e2c3d4a5b6c7d' })).toEqual([]);
    expect(await errors({ seriesId: null })).toEqual([]);
  });

  it.each([{}, { seriesId: '' }, { seriesId: 7 }])(
    'should refuse %j, so a malformed request never takes an Artifact out',
    async (body) => {
      expect(await errors(body)).toHaveLength(1);
    },
  );
});
