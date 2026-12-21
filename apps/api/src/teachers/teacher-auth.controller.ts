import { Body, Controller, Post, Req, UnauthorizedException } from "@nestjs/common";
import { LoginThrottleService } from "../auth/login-throttle.service";
import { TeacherAuthService } from "./teacher-auth.service";

@Controller("teachers/auth")
export class TeacherAuthController {
  constructor(private readonly teacherAuthService: TeacherAuthService, private readonly loginThrottle: LoginThrottleService) {}

  @Post("login")
  login(@Body() body: { employeeId?: unknown; password?: unknown }, @Req() request: { ip?: string }) {
    if (typeof body.employeeId !== "string" || typeof body.password !== "string") {
      throw new UnauthorizedException("Enter your teacher ID and password");
    }
    const { employeeId, password } = body;
    return this.loginThrottle.guard("teacher", employeeId, request.ip, () => this.teacherAuthService.login(employeeId, password));
  }
}
