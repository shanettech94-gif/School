import { BadRequestException, Body, Controller, Get, Param, Post, Query, Req, UseGuards } from "@nestjs/common";
import { AuthGuard, AuthenticatedRequest } from "../auth/auth.guard";
import { parsePageQuery } from "../students/students.service";
import { CreateFeeInput, FeesService, RecordFeePaymentInput } from "./fees.service";

function requireMonth(month: unknown) {
  if (typeof month !== "string" || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new BadRequestException("Choose a valid month");
  return month;
}

@Controller("fees")
@UseGuards(AuthGuard)
export class FeesController {
  constructor(private readonly feesService: FeesService) {}

  @Get()
  findAll(@Req() request: AuthenticatedRequest) {
    return this.feesService.findAll(request.user.schoolId);
  }

  /** One page of a month's invoices with the Fees page filters (search, class + division, status). */
  @Get("page")
  findPage(
    @Req() request: AuthenticatedRequest,
    @Query("month") month: string,
    @Query("page") page?: string,
    @Query("pageSize") pageSize?: string,
    @Query("search") search?: string,
    @Query("className") className?: string,
    @Query("division") division?: string,
    @Query("status") status?: string,
  ) {
    return this.feesService.findPage(request.user.schoolId, {
      month: requireMonth(month),
      ...parsePageQuery(page, pageSize),
      search: typeof search === "string" ? search : undefined,
      className: typeof className === "string" && className ? className : undefined,
      division: typeof division === "string" && className ? division : undefined,
      status: status === "paid" || status === "partial" || status === "unpaid" ? status : undefined,
    });
  }

  /** Month totals for the Fees page cards. ?today= is the browser's local date, used for "overdue". */
  @Get("summary")
  summary(@Req() request: AuthenticatedRequest, @Query("month") month: string, @Query("today") today?: string) {
    const localToday = typeof today === "string" && /^\d{4}-\d{2}-\d{2}$/.test(today) ? today : new Date().toISOString().slice(0, 10);
    return this.feesService.getMonthSummary(request.user.schoolId, requireMonth(month), localToday);
  }

  /** Invoice or receipt history, newest first, one page at a time. */
  @Get("history")
  history(@Req() request: AuthenticatedRequest, @Query("kind") kind: string, @Query("page") page?: string, @Query("pageSize") pageSize?: string) {
    const paging = parsePageQuery(page, pageSize);
    return kind === "receipts"
      ? this.feesService.findReceiptHistory(request.user.schoolId, paging)
      : this.feesService.findInvoiceHistory(request.user.schoolId, paging);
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
