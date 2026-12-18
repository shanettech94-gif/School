import { BadRequestException, Body, Controller, Get, NotFoundException, Param, Patch, Post, Query, Req, UseGuards } from "@nestjs/common";
import { AuthGuard, AuthenticatedRequest } from "../auth/auth.guard";
import { PortalAccountsService } from "../portal-accounts/portal-accounts.service";
import { parsePageQuery, StudentsService } from "../students/students.service";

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

  /** One page of accounts, each with its linked students' names, filtered by search and class + division. */
  @Get("page")
  async page(
    @Req() request: AuthenticatedRequest,
    @Query("page") page?: string,
    @Query("pageSize") pageSize?: string,
    @Query("search") search?: string,
    @Query("className") className?: string,
    @Query("division") division?: string,
  ) {
    const schoolId = request.user.schoolId;
    const text = typeof search === "string" ? search.trim() : "";
    const [matchingStudentIds, classStudentIds] = await Promise.all([
      text ? this.studentsService.findIdsMatching(schoolId, { search: text }) : Promise.resolve(undefined),
      typeof className === "string" && className
        ? this.studentsService.findIdsMatching(schoolId, { course: className, division: typeof division === "string" && division ? division : undefined })
        : Promise.resolve(undefined),
    ]);
    const result = await this.portalAccountsService.findPage(schoolId, { ...parsePageQuery(page, pageSize), search: text, matchingStudentIds, classStudentIds });
    const linkedIds = [...new Set(result.items.flatMap((account) => account.role === "student" ? [account.studentId ?? ""] : account.linkedStudentIds ?? []))].filter(Boolean);
    const students = new Map((await this.studentsService.findSummariesByIds(linkedIds, schoolId)).map((student) => [student.id, student]));
    return {
      ...result,
      items: result.items.map((account) => ({
        ...account,
        linkedStudents: (account.role === "student" ? [account.studentId ?? ""] : account.linkedStudentIds ?? [])
          .map((id) => students.get(id))
          .filter((student) => student !== undefined),
      })),
    };
  }

  /** Counts for the page cards, including students who have no student login yet. */
  @Get("summary")
  async summary(@Req() request: AuthenticatedRequest) {
    const schoolId = request.user.schoolId;
    const [counts, withAccounts] = await Promise.all([
      this.portalAccountsService.countSummary(schoolId),
      this.portalAccountsService.studentIdsWithAccounts(schoolId),
    ]);
    const without = await this.studentsService.findPageExcluding(schoolId, withAccounts, { page: 1, pageSize: 1 });
    return { ...counts, studentsWithoutLogin: without.total };
  }

  /** One page of students who have no student portal login yet. */
  @Get("students-without-login")
  async studentsWithoutLogin(
    @Req() request: AuthenticatedRequest,
    @Query("page") page?: string,
    @Query("pageSize") pageSize?: string,
    @Query("search") search?: string,
  ) {
    const schoolId = request.user.schoolId;
    const withAccounts = await this.portalAccountsService.studentIdsWithAccounts(schoolId);
    return this.studentsService.findPageExcluding(schoolId, withAccounts, { ...parsePageQuery(page, pageSize), search: typeof search === "string" ? search : undefined });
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
