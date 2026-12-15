import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from "@nestjs/common";
import { AuthService } from "../auth/auth.service";
import { AuthenticatedRequest } from "../auth/auth.guard";

@Injectable()
export class TeacherAuthGuard implements CanActivate {
  constructor(private readonly authService: AuthService) {}

  canActivate(context: ExecutionContext) {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const authorization = request.headers.authorization;
    const token = authorization?.startsWith("Bearer ") ? authorization.slice(7) : "";
    const user = token ? this.authService.verifyToken(token) : null;
    if (!user || user.role !== "teacher" || !user.teacherId || !user.schoolId || !user.assignedClass || !user.division) {
      throw new UnauthorizedException("Sign in with a class teacher account to continue");
    }
    request.user = user;
    return true;
  }
}
