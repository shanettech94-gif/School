import { Body, Controller, Get, Post, Query, Req, UseGuards } from "@nestjs/common";
import { AuthenticatedRequest } from "../auth/auth.guard";
import { TeacherAuthGuard } from "../teachers/teacher-auth.guard";
import { AttendanceBatchInput, AttendanceService } from "./attendance.service";

@Controller("attendance")
@UseGuards(TeacherAuthGuard)
export class AttendanceController {
  constructor(private readonly attendanceService: AttendanceService) {}

  @Get()
  findForTeacher(@Query("date") date: string, @Req() request: AuthenticatedRequest) {
    return this.attendanceService.findForTeacher(date, request.user);
  }

  @Get("report")
  getMonthlyReport(
    @Query("month") month: string,
    @Query("className") className: string,
    @Query("division") division: string,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.attendanceService.getMonthlyReport(month, className, division, request.user);
  }

  @Post()
  saveForTeacher(@Body() body: AttendanceBatchInput, @Req() request: AuthenticatedRequest) {
    return this.attendanceService.saveForTeacher(body, request.user);
  }
}
