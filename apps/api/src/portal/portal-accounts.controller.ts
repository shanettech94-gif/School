import { BadRequestException, Body, Controller, Get, NotFoundException, Param, Patch, Post, Req, UseGuards } from "@nestjs/common";
import { AuthGuard, AuthenticatedRequest } from "../auth/auth.guard";
import { PortalAccountsService } from "../portal-accounts/portal-accounts.service";
import { StudentsService } from "../students/students.service";

@Controller("portal-accounts")
@UseGuards(AuthGuard)
export class PortalAccountsController {
  constructor(
    private readonly portalAccountsService: PortalAccountsService,
    private readonly studentsService: StudentsService,
  ) {}

  @Get()
  list(@Req() request: AuthenticatedRequest) {
    return this.portalAccountsService.listForSchool(request.user.schoolId);
  }

  @Post("students/:studentId/generate")
  async generateForStudent(@Param("studentId") studentId: string, @Req() request: AuthenticatedRequest) {
    const student = await this.studentsService.findById(studentId, request.user.schoolId);
    if (!student) throw new NotFoundException("Student record not found");
    const portalCredentials = await this.portalAccountsService.createForStudent(student);
    return { studentId, portalCredentials };
  }

  @Post(":accountId/reset-password")
  resetPassword(@Param("accountId") accountId: string, @Req() request: AuthenticatedRequest) {
    return this.portalAccountsService.resetPassword(request.user.schoolId, accountId);
  }

  @Patch(":accountId/status")
  setStatus(
    @Param("accountId") accountId: string,
    @Body() body: { status?: unknown },
    @Req() request: AuthenticatedRequest,
  ) {
    if (body.status !== "Active" && body.status !== "Inactive") {
      throw new BadRequestException("Choose Active or Inactive account status");
    }
    return this.portalAccountsService.setStatus(request.user.schoolId, accountId, body.status);
  }

  @Post("parents/:parentAccountId/link-student")
  async linkStudent(
    @Param("parentAccountId") parentAccountId: string,
    @Body() body: { studentId?: unknown },
    @Req() request: AuthenticatedRequest,
  ) {
    if (typeof body.studentId !== "string" || !body.studentId.trim()) {
      throw new BadRequestException("Choose a student to link");
    }
    const student = await this.studentsService.findById(body.studentId, request.user.schoolId);
    if (!student) throw new NotFoundException("Student record not found in your school");
    if (!student.schoolId) throw new BadRequestException("This student is not assigned to a school");
    return this.portalAccountsService.linkStudentToParent(student.schoolId, parentAccountId, student.id);
  }
}
