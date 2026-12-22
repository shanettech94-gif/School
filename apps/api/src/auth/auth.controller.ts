import { BadRequestException, Body, Controller, Logger, Post, Req, UnauthorizedException, UseGuards } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { SchoolsService } from "../schools/schools.service";
import { AuthGuard, AuthenticatedRequest } from "./auth.guard";
import { AuthService } from "./auth.service";
import { LoginThrottleService } from "./login-throttle.service";
import { MailService } from "./mail.service";

@Controller("auth")
export class AuthController {
  private readonly logger = new Logger(AuthController.name);

  constructor(
    private readonly authService: AuthService,
    private readonly schoolsService: SchoolsService,
    private readonly mailService: MailService,
    private readonly config: ConfigService,
    private readonly loginThrottle: LoginThrottleService,
  ) {}

  /** A signed-in school administrator changes their own password. */
  @Post("change-password")
  @UseGuards(AuthGuard)
  async changePassword(@Req() request: AuthenticatedRequest, @Body() body: { currentPassword?: unknown; newPassword?: unknown }) {
    if (!request.user.schoolId) {
      throw new BadRequestException("The system administrator password is set in the server configuration");
    }
    if (typeof body.currentPassword !== "string" || typeof body.newPassword !== "string") {
      throw new BadRequestException("Enter your current and new passwords");
    }
    const schoolId = request.user.schoolId;
    const { currentPassword, newPassword } = body;
    // A wrong current password counts towards the sign-in limit, so a stolen session cannot be used to guess it.
    this.loginThrottle.assertAllowed("admin", request.user.email, undefined);
    try {
      await this.schoolsService.changeAdminPassword(schoolId, currentPassword, newPassword);
    } catch (error) {
      if (error instanceof BadRequestException && error.message === "Your current password is incorrect") {
        this.loginThrottle.recordFailure("admin", request.user.email, undefined);
      }
      throw error;
    }
    // Every other session of this administrator now stops working; this browser gets a fresh one.
    return { changed: true, session: this.authService.sessionForSchoolAdmin(schoolId) };
  }

  /**
   * "Forgot password" for a school administrator: emails a one-time link valid for 30 minutes.
   * The answer is the same whether or not the email belongs to a school, so it cannot be used to find accounts.
   */
  @Post("forgot-password")
  async forgotPassword(@Body() body: { email?: unknown }) {
    const answer = { message: "If that email belongs to a school administrator, a reset link has been sent to it." };
    if (typeof body.email !== "string") return answer;
    const reset = await this.schoolsService.createAdminPasswordReset(body.email);
    if (!reset) return answer;
    const webUrl = (this.config.get<string>("WEB_URL") ?? "http://localhost:5006").replace(/\/+$/, "");
    const link = `${webUrl}/reset-password?token=${encodeURIComponent(reset.token)}`;
    try {
      await this.mailService.send(
        reset.adminEmail,
        `Reset your ${reset.schoolName} administrator password`,
        `Someone asked to reset the administrator password for ${reset.schoolName}.\n\n`
          + `Open this link within 30 minutes to choose a new password:\n${link}\n\n`
          + "If you did not ask for this, ignore this email; your password stays the same.",
      );
    } catch (error) {
      this.logger.error(`Could not send the password reset email: ${error instanceof Error ? error.message : String(error)}`);
    }
    return answer;
  }

  /** Completes a "forgot password" reset with the token from the emailed link. */
  @Post("reset-password")
  resetPassword(@Body() body: { token?: unknown; newPassword?: unknown }) {
    if (typeof body.token !== "string" || typeof body.newPassword !== "string") {
      throw new BadRequestException("Open the link from the email and enter a new password");
    }
    return this.schoolsService.resetAdminPassword(body.token, body.newPassword);
  }

  @Post("login")
  login(@Body() body: { email?: unknown; password?: unknown }, @Req() request: { ip?: string }) {
    if (typeof body.email !== "string" || typeof body.password !== "string") {
      throw new UnauthorizedException("Enter your administrator email and password");
    }
    const { email, password } = body;
    return this.loginThrottle.guard("admin", email, request.ip, () => this.authService.login(email, password));
  }
}
