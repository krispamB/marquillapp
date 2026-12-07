jest.mock('../auth/clerk/clerk-auth.guard', () => ({
  ClerkAuthGuard: class ClerkAuthGuard {},
}));
jest.mock('../common/decorators', () => ({ GetUser: () => () => undefined }));
jest.mock('../database/schemas', () => ({ User: class User {} }));
jest.mock('./artifact-generation.service', () => ({
  ArtifactGenerationService: class ArtifactGenerationService {},
}));
jest.mock('./artifact.service', () => ({
  ArtifactService: class ArtifactService {},
}));
jest.mock('./version-deletion.service', () => ({
  VersionDeletionService: class VersionDeletionService {},
}));
jest.mock('./trash.service', () => ({ TrashService: class TrashService {} }));
jest.mock('./dto', () => ({
  CreateArtifactDto: class CreateArtifactDto {},
  GetArtifactQueryDto: class GetArtifactQueryDto {},
  ListArtifactsQueryDto: class ListArtifactsQueryDto {},
  RefineArtifactDto: class RefineArtifactDto {},
  UpdateArtifactDto: class UpdateArtifactDto {},
}));

import { ArtifactController } from './artifact.controller';

describe('ArtifactController', () => {
  describe('refine', () => {
    it('should delegate the owner, artifact, and feedback when refining', async () => {
      const generation = {
        launchRefineRun: jest.fn().mockResolvedValue({
          artifactId: 'artifact-1',
          version: 2,
          runId: 'run-2',
        }),
      };
      const controller = new ArtifactController(
        generation as any,
        {} as any,
        {} as never,
        {} as never,
        {} as never,
      );
      const user = { _id: { toString: () => 'user-1' } };

      await expect(
        controller.refine(user as any, 'artifact-1', {
          feedback: 'Make the hook sharper',
          designSystemId: 'afterglow',
        }),
      ).resolves.toEqual({
        artifactId: 'artifact-1',
        version: 2,
        runId: 'run-2',
      });

      expect(generation.launchRefineRun).toHaveBeenCalledWith(
        'user-1',
        'artifact-1',
        'Make the hook sharper',
        'afterglow',
      );
    });
  });

  describe('library routes', () => {
    it('returns list data and filter/page metadata', async () => {
      const library = {
        listArtifacts: jest.fn().mockResolvedValue({
          data: [{ id: 'artifact-1' }],
          filters: { availableMonths: ['2026-07'], types: ['POST'] },
          page: 1,
          pages: 1,
        }),
      };
      const controller = new ArtifactController(
        { launchInitialRun: jest.fn() } as any,
        library as any,
        {} as never,
        {} as never,
        {} as never,
      );

      await expect(
        controller.list(
          { _id: { toString: () => 'user-1' } } as any,
          { month: '2026-07', search: 'deployment', page: 1 } as any,
        ),
      ).resolves.toMatchObject({
        statusCode: 200,
        data: [{ id: 'artifact-1' }],
        filters: { availableMonths: ['2026-07'], types: ['POST'] },
        page: 1,
        pages: 1,
      });
      expect(library.listArtifacts).toHaveBeenCalledWith('user-1', {
        month: '2026-07',
        search: 'deployment',
        page: 1,
      });
    });
  });
});
