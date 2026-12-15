import { Body, Controller, Delete, Get, Param, Patch, Post, Req, UseGuards } from "@nestjs/common";
import { AuthGuard, AuthenticatedRequest } from "../auth/auth.guard";
import { TeacherInput, TeachersService } from "./teachers.service";

@Controller("teachers")
@UseGuards(AuthGuard)
export class TeachersController {
  constructor(private readonly teachersService: TeachersService) {}

  @Get()
  findAll(@Req() request: AuthenticatedRequest) {
    return this.teachersService.findAll(request.user.schoolId);
  }

  @Post()
  create(@Body() body: TeacherInput, @Req() request: AuthenticatedRequest) {
    return this.teachersService.create(body, request.user.schoolId);
  }

  @Patch(":id")
  update(@Param("id") id: string, @Body() body: TeacherInput, @Req() request: AuthenticatedRequest) {
    return this.teachersService.update(id, body, request.user.schoolId);
  }

  @Delete(":id")
  remove(@Param("id") id: string, @Req() request: AuthenticatedRequest) {
    return this.teachersService.remove(id, request.user.schoolId);
  }
}
