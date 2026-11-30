import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  UseGuards,
  ValidationPipe,
} from '@nestjs/common';
import { PaymentService } from './payment.service';
import { ClerkAuthGuard } from '../auth/clerk';
import { GetUser } from '../common/decorators';
import { User } from '../database/schemas';
import { ChangePlanDto, CreateCheckoutDto } from './dto';
import { IAppResponse } from '../common/interfaces';
import { UserThrottlerGuard } from '../common/guards/user-throttler.guard';
import { Throttle, minutes } from '@nestjs/throttler';

@UseGuards(ClerkAuthGuard, UserThrottlerGuard)
@Controller('payment')
export class PaymentController {
  constructor(private readonly paymentService: PaymentService) {}

  // Each call creates a Paddle transaction.
  @Throttle({ default: { limit: 10, ttl: minutes(1) } })
  @Post('checkout')
  @HttpCode(HttpStatus.OK)
  async createCheckout(
    @GetUser() user: User,
    @Body(
      new ValidationPipe({
        transform: true,
        whitelist: true,
        forbidNonWhitelisted: true,
      }),
    )
    dto: CreateCheckoutDto,
  ) {
    return this.paymentService.createCheckoutSession(
      user._id.toString(),
      dto.priceId,
    );
  }

  @Get('subscription')
  async getSubscription(@GetUser() user: User) {
    return this.paymentService.getBillingSummary(user._id.toString());
  }

  @Get('invoices')
  async getInvoices(@GetUser() user: User) {
    return this.paymentService.getInvoiceHistory(user._id.toString());
  }

  // Each call makes two Paddle requests.
  @Throttle({ default: { limit: 20, ttl: minutes(1) } })
  @Get('invoices/:transactionId/pdf')
  async getInvoicePdf(
    @GetUser() user: User,
    @Param('transactionId') transactionId: string,
  ) {
    return this.paymentService.getInvoicePdfUrl(
      user._id.toString(),
      transactionId,
    );
  }

  @Get('usage')
  async getUsage(@GetUser() user: User): Promise<IAppResponse> {
    return {
      statusCode: HttpStatus.OK,
      message: 'Usage summary fetched successfully',
      data: await this.paymentService.getUsageSummary(user._id.toString()),
    };
  }

  @Post('cancel')
  @HttpCode(HttpStatus.OK)
  async cancelSubscription(@GetUser() user: User) {
    return this.paymentService.cancelSubscription(user._id.toString());
  }

  // An upgrade charges the card through Paddle.
  @Throttle({ default: { limit: 10, ttl: minutes(1) } })
  @Post('change-plan')
  @HttpCode(HttpStatus.OK)
  async changePlan(
    @GetUser() user: User,
    @Body(
      new ValidationPipe({
        transform: true,
        whitelist: true,
        forbidNonWhitelisted: true,
      }),
    )
    dto: ChangePlanDto,
  ) {
    return this.paymentService.changePlan(user._id.toString(), dto.priceId);
  }

  @Delete('pending-downgrade')
  async cancelPendingDowngrade(@GetUser() user: User) {
    return this.paymentService.cancelPendingDowngrade(user._id.toString());
  }
}
