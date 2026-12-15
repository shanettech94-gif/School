import { Body, Controller, Delete, Get, Param, Patch, Post, Req, UseGuards } from "@nestjs/common";
import { AuthGuard, AuthenticatedRequest } from "../auth/auth.guard";
import { CourseInput, CoursesService } from "./courses.service";

@Controller("courses")
@UseGuards(AuthGuard)
export class CoursesController {
  constructor(private readonly coursesService: CoursesService) {}

  @Get()
  findAll(@Req() request: AuthenticatedRequest) {
    return this.coursesService.findAll(request.user.schoolId);
  }

  @Post()
  create(@Body() body: CourseInput, @Req() request: AuthenticatedRequest) {
    return this.coursesService.create(body, request.user.schoolId);
  }

  @Patch(":id")
  update(@Param("id") id: string, @Body() body: CourseInput, @Req() request: AuthenticatedRequest) {
    return this.coursesService.update(id, body, request.user.schoolId);
  }

  @Delete(":id")
  remove(@Param("id") id: string, @Req() request: AuthenticatedRequest) {
    return this.coursesService.remove(id, request.user.schoolId);
  }
}
