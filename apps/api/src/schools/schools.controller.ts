import { Body, Controller, ForbiddenException, Get, Param, Patch, Post, Req, UseGuards } from "@nestjs/common";
import { AuthGuard, AuthenticatedRequest } from "../auth/auth.guard";
import { SchoolInput, SchoolProfileInput, SchoolsService } from "./schools.service";

@Controller("schools")
export class SchoolsController {
  constructor(private readonly schoolsService: SchoolsService) {}

  @Post()
  create(@Body() body: SchoolInput) {
    return this.schoolsService.create(body);
  }

  @Get(":id")
  @UseGuards(AuthGuard)
  getPublicProfile(@Param("id") id: string, @Req() request: AuthenticatedRequest) {
    this.assertSchoolAccess(id, request);
    return this.schoolsService.findPublicProfile(id);
  }

  @Patch(":id")
  @UseGuards(AuthGuard)
  updateProfile(@Param("id") id: string, @Body() body: SchoolProfileInput, @Req() request: AuthenticatedRequest) {
    this.assertSchoolAccess(id, request);
    return this.schoolsService.updateProfile(id, body);
  }

  private assertSchoolAccess(id: string, request: AuthenticatedRequest) {
    if (request.user.schoolId && request.user.schoolId !== id) {
      throw new ForbiddenException("You can only view or update your own school profile");
    }
  }
}
