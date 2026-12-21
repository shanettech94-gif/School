import { Body, Controller, Get, Post, Query, Req, UseGuards } from "@nestjs/common";
import { AuthGuard, AuthenticatedRequest } from "../auth/auth.guard";
import { AttendanceBatchInput, AttendanceService } from "./attendance.service";

/** School administrators view and correct any class's attendance (teachers use /attendance). */
@Controller("attendance/admin")
@UseGuards(AuthGuard)
export class AdminAttendanceController {
  constructor(private readonly attendanceService: AttendanceService) {}

  @Get()
  find(
    @Query("date") date: string,
    @Query("className") className: string,
    @Query("division") division: string,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.attendanceService.findForAdmin(date, request.user.schoolId, className, division);
  }

  @Get("report")
  report(
    @Query("month") month: string,
    @Query("className") className: string,
    @Query("division") division: string,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.attendanceService.getAdminMonthlyReport(month, request.user.schoolId, className, division);
  }

  @Post()
  save(@Body() body: AttendanceBatchInput & { className?: unknown; division?: unknown }, @Req() request: AuthenticatedRequest) {
    return this.attendanceService.saveForAdmin(body, request.user);
  }
}
