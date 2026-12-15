import { Body, Controller, Post, UnauthorizedException } from "@nestjs/common";
import { TeacherAuthService } from "./teacher-auth.service";

@Controller("teachers/auth")
export class TeacherAuthController {
  constructor(private readonly teacherAuthService: TeacherAuthService) {}

  @Post("login")
  login(@Body() body: { employeeId?: unknown; password?: unknown }) {
    if (typeof body.employeeId !== "string" || typeof body.password !== "string") {
      throw new UnauthorizedException("Enter your teacher ID and password");
    }
    return this.teacherAuthService.login(body.employeeId, body.password);
  }
}
