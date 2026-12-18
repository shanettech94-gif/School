import { BadRequestException, Body, Controller, Post, Req, UnauthorizedException, UseGuards } from "@nestjs/common";
import { SchoolsService } from "../schools/schools.service";
import { AuthGuard, AuthenticatedRequest } from "./auth.guard";
import { AuthService } from "./auth.service";

@Controller("auth")
export class AuthController {
  constructor(private readonly authService: AuthService, private readonly schoolsService: SchoolsService) {}

  /** A signed-in school administrator changes their own password. */
  @Post("change-password")
  @UseGuards(AuthGuard)
  changePassword(@Req() request: AuthenticatedRequest, @Body() body: { currentPassword?: unknown; newPassword?: unknown }) {
    if (!request.user.schoolId) {
      throw new BadRequestException("The system administrator password is set in the server configuration");
    }
    if (typeof body.currentPassword !== "string" || typeof body.newPassword !== "string") {
      throw new BadRequestException("Enter your current and new passwords");
    }
    return this.schoolsService.changeAdminPassword(request.user.schoolId, body.currentPassword, body.newPassword);
  }

  @Post("login")
  login(@Body() body: { email?: unknown; password?: unknown }) {
    if (typeof body.email !== "string" || typeof body.password !== "string") {
      throw new UnauthorizedException("Enter your administrator email and password");
    }
    return this.authService.login(body.email, body.password);
  }
}
