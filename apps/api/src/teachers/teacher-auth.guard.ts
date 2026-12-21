import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from "@nestjs/common";
import { AuthService } from "../auth/auth.service";
import { AuthenticatedRequest } from "../auth/auth.guard";
import { TeachersService } from "./teachers.service";

@Injectable()
export class TeacherAuthGuard implements CanActivate {
  constructor(private readonly authService: AuthService, private readonly teachersService: TeachersService) {}

  canActivate(context: ExecutionContext) {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const authorization = request.headers.authorization;
    const token = authorization?.startsWith("Bearer ") ? authorization.slice(7) : "";
    const user = token ? this.authService.verifyToken(token) : null;
    if (!user || user.role !== "teacher" || !user.teacherId || !user.schoolId || !user.assignedClass || !user.division) {
      throw new UnauthorizedException("Sign in with a class teacher account to continue");
    }
    // The session ends as soon as the teacher is deleted, set to Pending, given a new password,
    // or moved to another class or division.
    const teacher = this.teachersService.findSignInRecord(user.teacherId);
    if (
      !teacher
      || teacher.schoolId !== user.schoolId
      || teacher.status !== "Active"
      || !teacher.isClassTeacher
      || teacher.assignedClass !== user.assignedClass
      || teacher.division !== user.division
      || teacher.passwordHash !== user.authStamp
    ) {
      throw new UnauthorizedException("Your session has ended. Sign in again.");
    }
    request.user = user;
    return true;
  }
}
