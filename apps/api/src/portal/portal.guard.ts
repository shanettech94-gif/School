import { CanActivate, ExecutionContext, ForbiddenException, Injectable, UnauthorizedException } from "@nestjs/common";
import { AuthenticatedRequest } from "../auth/auth.guard";
import { AuthService } from "../auth/auth.service";
import { PortalAccountsService } from "../portal-accounts/portal-accounts.service";

@Injectable()
export class PortalGuard implements CanActivate {
  constructor(
    private readonly authService: AuthService,
    private readonly portalAccountsService: PortalAccountsService,
  ) {}

  async canActivate(context: ExecutionContext) {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const authorization = request.headers.authorization;
    const token = authorization?.startsWith("Bearer ") ? authorization.slice(7) : "";
    const user = token ? this.authService.verifyToken(token) : null;
    if (!user || (user.role !== "student" && user.role !== "parent") || !user.schoolId || !user.portalAccountId || typeof user.authVersion !== "number") {
      throw new UnauthorizedException("Sign in to your student or parent portal");
    }

    const account = await this.portalAccountsService.findAuthState(user.schoolId, user.portalAccountId);
    if (!account || account.status !== "Active" || account.authVersion !== user.authVersion || account.role !== user.role) {
      throw new UnauthorizedException("Your portal session is no longer active");
    }
    if (account.mustChangePassword) {
      throw new ForbiddenException("Change your temporary password before opening the portal");
    }
    if (user.role === "student" && account.studentId !== user.studentId) {
      throw new UnauthorizedException("Student portal identity is invalid");
    }

    request.user = user;
    return true;
  }
}
