import { CanActivate, ExecutionContext, ForbiddenException, Injectable, UnauthorizedException } from "@nestjs/common";
import { AuthIdentity, AuthService } from "./auth.service";

export type AuthenticatedRequest = {
  headers: { authorization?: string };
  user: AuthIdentity;
};

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(private readonly authService: AuthService) {}

  canActivate(context: ExecutionContext) {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const authorization = request.headers.authorization;
    const token = authorization?.startsWith("Bearer ") ? authorization.slice(7) : "";
    const user = token ? this.authService.verifyToken(token) : null;
    if (!user) {
      throw new UnauthorizedException("Sign in to continue");
    }
    if (user.role !== undefined) {
      throw new ForbiddenException("Portal and teacher accounts cannot access administrator services");
    }
    if (!this.authService.isAdminSessionCurrent(user)) {
      throw new UnauthorizedException("Your session has ended. Sign in again.");
    }
    request.user = user;
    return true;
  }
}
