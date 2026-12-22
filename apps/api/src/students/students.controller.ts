import { Body, Controller, Delete, Get, NotFoundException, Param, Patch, Post, Query, Req, UseGuards } from "@nestjs/common";
import { AuthGuard, AuthenticatedRequest } from "../auth/auth.guard";
import { PortalAccountsService } from "../portal-accounts/portal-accounts.service";
import { parsePageQuery, StudentInput, StudentsService } from "./students.service";

@Controller("students")
@UseGuards(AuthGuard)
export class StudentsController {
  constructor(
    private readonly studentsService: StudentsService,
    private readonly portalAccountsService: PortalAccountsService,
  ) {}

  /**
   * With ?page=, ?pageSize= or ?search= returns `{ items, total, page, pageSize }` (no photos).
   * Without them returns every student as an array (no photos), for the student pickers on other pages.
   */
  @Get()
  findAll(
    @Req() request: AuthenticatedRequest,
    @Query("page") page?: string,
    @Query("pageSize") pageSize?: string,
    @Query("search") search?: string,
  ) {
    if (page === undefined && pageSize === undefined && search === undefined) {
      return this.studentsService.findAll(request.user.schoolId);
    }
    return this.studentsService.findPage(request.user.schoolId, {
      ...parsePageQuery(page, pageSize),
      search: typeof search === "string" ? search : undefined,
    });
  }

  /** The full record, including the photo, for the View and Edit dialogs. */
  @Get(":id")
  async findOne(@Param("id") id: string, @Req() request: AuthenticatedRequest) {
    const student = await this.studentsService.findById(id, request.user.schoolId);
    if (!student) throw new NotFoundException("Student not found");
    return student;
  }

  @Post()
  async create(@Body() body: StudentInput, @Req() request: AuthenticatedRequest) {
    const student = await this.studentsService.create(body, request.user.schoolId);
    try {
      const portalCredentials = await this.portalAccountsService.createForStudent(student);
      return { student, portalCredentials };
    } catch (error) {
      await this.studentsService.remove(student.id, request.user.schoolId);
      throw error;
    }
  }

  @Patch(":id")
  async update(@Param("id") id: string, @Body() body: StudentInput, @Req() request: AuthenticatedRequest) {
    const previousStudent = await this.studentsService.findById(id, request.user.schoolId);
    const student = await this.studentsService.update(id, body, request.user.schoolId);
    if (previousStudent && previousStudent.status !== student.status) {
      await this.portalAccountsService.syncStudentStatus(request.user.schoolId, student.id, student.status === "Active" ? "Active" : "Inactive");
    }
    return student;
  }

  @Delete(":id")
  async remove(@Param("id") id: string, @Req() request: AuthenticatedRequest) {
    await this.studentsService.assertCanDelete(id, request.user.schoolId);
    await this.portalAccountsService.unlinkStudent(request.user.schoolId, id);
    return this.studentsService.remove(id, request.user.schoolId);
  }
}
