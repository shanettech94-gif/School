import { Body, Controller, Delete, Get, Param, Patch, Post, Req, UseGuards } from "@nestjs/common";
import { AuthGuard, AuthenticatedRequest } from "../auth/auth.guard";
import {
  AcademicYearInput,
  AcademicsService,
  ExamInput,
  SubjectInput,
  TermInput,
  TimetableInput,
} from "./academics.service";

@Controller("academics")
@UseGuards(AuthGuard)
export class AcademicsController {
  constructor(private readonly academicsService: AcademicsService) {}

  @Get()
  findAll(@Req() request: AuthenticatedRequest) {
    return this.academicsService.findAll(request.user.schoolId);
  }

  @Post("years")
  createYear(@Body() body: AcademicYearInput, @Req() request: AuthenticatedRequest) {
    return this.academicsService.createYear(body, request.user.schoolId);
  }

  @Patch("years/:id")
  updateYear(@Param("id") id: string, @Body() body: AcademicYearInput, @Req() request: AuthenticatedRequest) {
    return this.academicsService.updateYear(id, body, request.user.schoolId);
  }

  @Delete("years/:id")
  removeYear(@Param("id") id: string, @Req() request: AuthenticatedRequest) {
    return this.academicsService.removeYear(id, request.user.schoolId);
  }

  @Post("terms")
  createTerm(@Body() body: TermInput, @Req() request: AuthenticatedRequest) {
    return this.academicsService.createTerm(body, request.user.schoolId);
  }

  @Patch("terms/:id")
  updateTerm(@Param("id") id: string, @Body() body: TermInput, @Req() request: AuthenticatedRequest) {
    return this.academicsService.updateTerm(id, body, request.user.schoolId);
  }

  @Delete("terms/:id")
  removeTerm(@Param("id") id: string, @Req() request: AuthenticatedRequest) {
    return this.academicsService.removeTerm(id, request.user.schoolId);
  }

  @Post("subjects")
  createSubject(@Body() body: SubjectInput, @Req() request: AuthenticatedRequest) {
    return this.academicsService.createSubject(body, request.user.schoolId);
  }

  @Patch("subjects/:id")
  updateSubject(@Param("id") id: string, @Body() body: SubjectInput, @Req() request: AuthenticatedRequest) {
    return this.academicsService.updateSubject(id, body, request.user.schoolId);
  }

  @Delete("subjects/:id")
  removeSubject(@Param("id") id: string, @Req() request: AuthenticatedRequest) {
    return this.academicsService.removeSubject(id, request.user.schoolId);
  }

  @Post("timetable")
  createTimetableEntry(@Body() body: TimetableInput, @Req() request: AuthenticatedRequest) {
    return this.academicsService.createTimetableEntry(body, request.user.schoolId);
  }

  @Patch("timetable/:id")
  updateTimetableEntry(@Param("id") id: string, @Body() body: TimetableInput, @Req() request: AuthenticatedRequest) {
    return this.academicsService.updateTimetableEntry(id, body, request.user.schoolId);
  }

  @Delete("timetable/:id")
  removeTimetableEntry(@Param("id") id: string, @Req() request: AuthenticatedRequest) {
    return this.academicsService.removeTimetableEntry(id, request.user.schoolId);
  }

  @Post("exams")
  createExam(@Body() body: ExamInput, @Req() request: AuthenticatedRequest) {
    return this.academicsService.createExam(body, request.user.schoolId);
  }

  @Patch("exams/:id")
  updateExam(@Param("id") id: string, @Body() body: ExamInput, @Req() request: AuthenticatedRequest) {
    return this.academicsService.updateExam(id, body, request.user.schoolId);
  }

  @Delete("exams/:id")
  removeExam(@Param("id") id: string, @Req() request: AuthenticatedRequest) {
    return this.academicsService.removeExam(id, request.user.schoolId);
  }
}
