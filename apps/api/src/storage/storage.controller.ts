import { Controller, Get, HttpStatus, UseGuards } from '@nestjs/common';
// Direct file import (not the ../auth/clerk barrel) to avoid a require cycle,
// as in ArtifactController.
import { ClerkAuthGuard } from '../auth/clerk/clerk-auth.guard';
import { GetUser } from '../common/decorators';
import { UserThrottlerGuard } from '../common/guards/user-throttler.guard';
import type { IAppResponse } from '../common/interfaces';
import { User } from '../database/schemas';
import { StorageReportService } from './storage-report.service';

@UseGuards(ClerkAuthGuard, UserThrottlerGuard)
@Controller('storage')
export class StorageController {
  constructor(private readonly report: StorageReportService) {}

  /** The caller's usage, allowance and per-Artifact breakdown. */
  @Get()
  async get(@GetUser() user: User): Promise<IAppResponse> {
    return {
      statusCode: HttpStatus.OK,
      message: 'Storage retrieved successfully',
      data: await this.report.overview(user._id.toString()),
    };
  }
}
