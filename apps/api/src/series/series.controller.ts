import {
  Body,
  Controller,
  Delete,
  Get,
  HttpStatus,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { Throttle, hours } from '@nestjs/throttler';
import { SeriesEntriesService } from './series-entries.service';
// Direct file import (not the ../auth/clerk barrel) to avoid a require cycle:
// the barrel loads ClerkAuthModule, which imports WorkflowModule.
import { ClerkAuthGuard } from '../auth/clerk/clerk-auth.guard';
import { GetUser } from '../common/decorators';
import { UserThrottlerGuard } from '../common/guards/user-throttler.guard';
import type { IAppResponse } from '../common/interfaces';
import { User } from '../database/schemas/user.schema';
import {
  CreateSeriesDto,
  PasteMemoryEntryDto,
  SeriesPageQueryDto,
  UpdateMemoryEntryDto,
  UpdateSeriesDto,
} from './dto';
import { SeriesService } from './series.service';

@UseGuards(ClerkAuthGuard, UserThrottlerGuard)
@Controller('series')
export class SeriesController {
  constructor(
    private readonly series: SeriesService,
    private readonly entries: SeriesEntriesService,
  ) {}

  @Get()
  async list(@GetUser() user: User): Promise<IAppResponse> {
    return {
      statusCode: HttpStatus.OK,
      message: 'Series retrieved successfully',
      data: await this.series.list(user._id.toString()),
    };
  }

  @Post()
  async create(
    @GetUser() user: User,
    @Body() dto: CreateSeriesDto,
  ): Promise<IAppResponse> {
    return {
      statusCode: HttpStatus.CREATED,
      message: 'Series created successfully',
      data: await this.series.create(user._id.toString(), dto),
    };
  }

  @Get(':id')
  async get(
    @GetUser() user: User,
    @Param('id') id: string,
  ): Promise<IAppResponse> {
    return {
      statusCode: HttpStatus.OK,
      message: 'Series retrieved successfully',
      data: await this.series.get(user._id.toString(), id),
    };
  }

  @Get(':id/upcoming')
  async listUpcoming(
    @GetUser() user: User,
    @Param('id') id: string,
    @Query() { page }: SeriesPageQueryDto,
  ): Promise<IAppResponse> {
    return {
      statusCode: HttpStatus.OK,
      message: 'Upcoming artifacts retrieved successfully',
      ...(await this.series.listUpcoming(user._id.toString(), id, page)),
    };
  }

  @Get(':id/entries')
  async listEntries(
    @GetUser() user: User,
    @Param('id') id: string,
    @Query() { page }: SeriesPageQueryDto,
  ): Promise<IAppResponse> {
    return {
      statusCode: HttpStatus.OK,
      message: 'Memory Entries retrieved successfully',
      ...(await this.entries.list(user._id.toString(), id, page)),
    };
  }

  @Post(':id/entries')
  @Throttle({ default: { limit: 60, ttl: hours(1) } })
  async pasteEntry(
    @GetUser() user: User,
    @Param('id') id: string,
    @Body() dto: PasteMemoryEntryDto,
  ): Promise<IAppResponse> {
    return {
      statusCode: HttpStatus.CREATED,
      message: 'Memory Entry queued successfully',
      data: await this.entries.paste(user._id.toString(), id, dto),
    };
  }

  @Get(':id/entries/:entryId')
  async getEntry(
    @GetUser() user: User,
    @Param('id') id: string,
    @Param('entryId') entryId: string,
  ): Promise<IAppResponse> {
    return {
      statusCode: HttpStatus.OK,
      message: 'Memory Entry retrieved successfully',
      data: await this.entries.get(user._id.toString(), id, entryId),
    };
  }

  @Patch(':id/entries/:entryId')
  async editEntry(
    @GetUser() user: User,
    @Param('id') id: string,
    @Param('entryId') entryId: string,
    @Body() dto: UpdateMemoryEntryDto,
  ): Promise<IAppResponse> {
    return {
      statusCode: HttpStatus.OK,
      message: 'Memory Entry updated successfully',
      data: await this.entries.edit(user._id.toString(), id, entryId, dto),
    };
  }

  @Delete(':id/entries/:entryId')
  async deleteEntry(
    @GetUser() user: User,
    @Param('id') id: string,
    @Param('entryId') entryId: string,
  ): Promise<IAppResponse> {
    return {
      statusCode: HttpStatus.OK,
      message: 'Memory Entry deleted successfully',
      data: await this.entries.delete(user._id.toString(), id, entryId),
    };
  }

  @Post(':id/entries/:entryId/retry')
  @HttpCode(HttpStatus.ACCEPTED)
  @Throttle({ default: { limit: 30, ttl: hours(1) } })
  async retryEntry(
    @GetUser() user: User,
    @Param('id') id: string,
    @Param('entryId') entryId: string,
  ): Promise<IAppResponse> {
    return {
      statusCode: HttpStatus.ACCEPTED,
      message: 'Memory Entry queued successfully',
      data: await this.entries.retry(user._id.toString(), id, entryId),
    };
  }

  @Patch(':id')
  async update(
    @GetUser() user: User,
    @Param('id') id: string,
    @Body() dto: UpdateSeriesDto,
  ): Promise<IAppResponse> {
    return {
      statusCode: HttpStatus.OK,
      message: 'Series updated successfully',
      data: await this.series.update(user._id.toString(), id, dto),
    };
  }

  @Delete(':id')
  async remove(
    @GetUser() user: User,
    @Param('id') id: string,
  ): Promise<IAppResponse> {
    return {
      statusCode: HttpStatus.OK,
      message: 'Series deleted successfully',
      data: await this.series.delete(user._id.toString(), id),
    };
  }
}
