import { Body, Controller, Post, Req, UnauthorizedException } from "@nestjs/common";
import { AuthenticatedRequest } from "../auth/auth.guard";
import { AuthIdentity, AuthService } from "../auth/auth.service";
import { LoginThrottleService } from "../auth/login-throttle.service";
import { PortalAccountsService } from "../portal-accounts/portal-accounts.service";

@Controller("portal-auth")
export class PortalAuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly portalAccountsService: PortalAccountsService,
    private readonly loginThrottle: LoginThrottleService,
  ) {}

  @Post("login")
  login(@Body() body: { username?: unknown; password?: unknown; role?: unknown }, @Req() request: { ip?: string }) {
    if (typeof body.username !== "string" || typeof body.password !== "string"
      || (body.role !== "student" && body.role !== "parent")) {
      throw new UnauthorizedException("Enter your portal username and password");
    }
    const { username, password, role } = body;
    return this.loginThrottle.guardAsync("portal", username, request.ip,
      () => this.portalAccountsService.authenticate(username, password, role));
  }

  @Post("change-password")
  async changePassword(
    @Req() request: AuthenticatedRequest,
    @Body() body: { currentPassword?: unknown; newPassword?: unknown },
  ) {
    const token = request.headers.authorization?.startsWith("Bearer ")
      ? request.headers.authorization.slice(7)
      : "";
    const identity = token ? this.authService.verifyToken(token) : null;
    if (!identity || (identity.role !== "student" && identity.role !== "parent")
      || !identity.schoolId || !identity.portalAccountId || typeof identity.authVersion !== "number") {
      throw new UnauthorizedException("Sign in to your portal account again");
    }
    if (typeof body.currentPassword !== "string" || typeof body.newPassword !== "string") {
      throw new UnauthorizedException("Enter your current and new passwords");
    }

    const { schoolId, portalAccountId, authVersion } = identity;
    const { currentPassword, newPassword } = body;
    await this.loginThrottle.guardAsync("portal", identity.email.split("@")[0], undefined,
      () => this.portalAccountsService.changePassword(schoolId, portalAccountId, authVersion, currentPassword, newPassword));
    const nextIdentity: AuthIdentity = { ...identity, authVersion: identity.authVersion + 1 };
    const session = this.authService.createPortalSession(nextIdentity);
    return { ...session, username: identity.email.split("@")[0], role: identity.role, mustChangePassword: false };
  }
}
