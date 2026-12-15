import { Body, Controller, Get, Param, Post, Req, UseGuards } from "@nestjs/common";
import { AuthGuard, AuthenticatedRequest } from "../auth/auth.guard";
import { CreateFeeInput, FeesService, RecordFeePaymentInput } from "./fees.service";

@Controller("fees")
@UseGuards(AuthGuard)
export class FeesController {
  constructor(private readonly feesService: FeesService) {}

  @Get()
  findAll(@Req() request: AuthenticatedRequest) {
    return this.feesService.findAll(request.user.schoolId);
  }

  @Post()
  create(@Body() body: CreateFeeInput, @Req() request: AuthenticatedRequest) {
    return this.feesService.create(body, request.user.schoolId);
  }

  @Post(":id/payments")
  recordPayment(
    @Param("id") id: string,
    @Body() body: RecordFeePaymentInput,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.feesService.recordPayment(id, body, request.user.schoolId);
  }
}
