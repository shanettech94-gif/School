import { Controller, Get, Query, Req, UseGuards } from "@nestjs/common";
import { AuthGuard, AuthenticatedRequest } from "../auth/auth.guard";
import { parsePageQuery } from "../students/students.service";
import { DashboardService } from "./dashboard.service";

@Controller("dashboard")
@UseGuards(AuthGuard)
export class DashboardController {
  constructor(private readonly dashboardService: DashboardService) {}

  @Get("overview")
  getOverview(@Req() request: AuthenticatedRequest) {
    return this.dashboardService.getOverview(request.user.schoolId);
  }

  /** ?course= (omit or "all" for every class), ?page=, ?pageSize= */
  @Get("attendance-students")
  getAttendanceStudents(
    @Req() request: AuthenticatedRequest,
    @Query("course") course?: string,
    @Query("page") page?: string,
    @Query("pageSize") pageSize?: string,
  ) {
    return this.dashboardService.getAttendanceStudents(request.user.schoolId, {
      ...parsePageQuery(page, pageSize),
      course: typeof course === "string" && course !== "all" ? course : undefined,
    });
  }
}
