import { Injectable, UnauthorizedException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { createHmac } from "node:crypto";
import { TeachersService } from "./teachers.service";

@Injectable()
export class TeacherAuthService {
  private readonly tokenSecret: string;

  constructor(config: ConfigService, private readonly teachersService: TeachersService) {
    const tokenSecret = config.get<string>("AUTH_TOKEN_SECRET");
    if (!tokenSecret) throw new Error("Set AUTH_TOKEN_SECRET in apps/api/.env");
    this.tokenSecret = tokenSecret;
  }

  login(employeeId: string, password: string) {
    const teacher = this.teachersService.authenticate(employeeId, password);
    if (!teacher || !teacher.schoolId) {
      throw new UnauthorizedException("Invalid teacher ID or password");
    }

    const identity = {
      email: teacher.email,
      authStamp: this.teachersService.findSignInRecord(teacher.id)?.passwordHash,
      role: "teacher" as const,
      schoolId: teacher.schoolId,
      teacherId: teacher.id,
      employeeId: teacher.employeeId,
      assignedClass: teacher.assignedClass,
      division: teacher.division,
    };
    const expiresAt = Math.floor(Date.now() / 1000) + 60 * 60 * 8;
    const payload = Buffer.from(JSON.stringify({ ...identity, expiresAt })).toString("base64url");
    const signature = createHmac("sha256", this.tokenSecret).update(payload).digest("base64url");

    const { authStamp: _stamp, ...publicIdentity } = identity;
    return {
      token: `${payload}.${signature}`,
      ...publicIdentity,
      expiresAt,
      teacher: {
        id: teacher.id,
        name: teacher.name,
        employeeId: teacher.employeeId,
        assignedClass: teacher.assignedClass,
        division: teacher.division,
      },
    };
  }
}
