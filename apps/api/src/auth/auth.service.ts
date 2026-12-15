import { Injectable, UnauthorizedException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { createHmac, scryptSync, timingSafeEqual } from "node:crypto";
import { SchoolsService } from "../schools/schools.service";

export type AuthIdentity = {
  email: string;
  adminName?: string;
  role?: "teacher" | "student" | "parent";
  schoolId?: string;
  schoolName?: string;
  teacherId?: string;
  employeeId?: string;
  assignedClass?: string;
  division?: string;
  portalAccountId?: string;
  studentId?: string;
  authVersion?: number;
};

@Injectable()
export class AuthService {
  private readonly adminEmail: string;
  private readonly passwordSalt: Buffer;
  private readonly passwordHash: Buffer;
  private readonly tokenSecret: string;

  constructor(config: ConfigService, private readonly schoolsService: SchoolsService) {
    const adminEmail = config.get<string>("ADMIN_EMAIL");
    const passwordHash = config.get<string>("ADMIN_PASSWORD_HASH");
    const tokenSecret = config.get<string>("AUTH_TOKEN_SECRET");
    if (!adminEmail || !passwordHash || !tokenSecret) {
      throw new Error("Set ADMIN_EMAIL, ADMIN_PASSWORD_HASH, and AUTH_TOKEN_SECRET in apps/api/.env");
    }

    const [salt, hash] = passwordHash.split(":");
    if (!salt || !hash) throw new Error("ADMIN_PASSWORD_HASH must have the format salt:hash");

    this.adminEmail = adminEmail.trim().toLowerCase();
    this.passwordSalt = Buffer.from(salt, "base64url");
    this.passwordHash = Buffer.from(hash, "base64url");
    this.tokenSecret = tokenSecret;
  }

  login(email: string, password: string) {
    const normalizedEmail = email.trim().toLowerCase();
    if (password.length > 128) throw new UnauthorizedException("Invalid email or password");

    const schoolAccount = this.schoolsService.findAdminByEmail(normalizedEmail);
    if (schoolAccount) {
      const passwordCandidate = scryptSync(password, schoolAccount.passwordSalt, 64);
      const expectedPassword = Buffer.from(schoolAccount.passwordHash, "base64url");
      if (expectedPassword.length !== passwordCandidate.length || !timingSafeEqual(passwordCandidate, expectedPassword)) {
        throw new UnauthorizedException("Invalid email or password");
      }
      return this.createSession({
        email: schoolAccount.email,
        adminName: schoolAccount.adminName,
        schoolId: schoolAccount.schoolId,
        schoolName: schoolAccount.schoolName,
      });
    }

    const passwordCandidate = scryptSync(password, this.passwordSalt, this.passwordHash.length);
    const validPassword = passwordCandidate.length === this.passwordHash.length
      && timingSafeEqual(passwordCandidate, this.passwordHash);
    if (normalizedEmail !== this.adminEmail || !validPassword) {
      throw new UnauthorizedException("Invalid email or password");
    }
    return this.createSession({ email: this.adminEmail });
  }

  verifyToken(token: string): AuthIdentity | null {
    const [payload, signature, extra] = token.split(".");
    if (!payload || !signature || extra) return null;
    const expected = Buffer.from(this.sign(payload), "base64url");
    const received = Buffer.from(signature, "base64url");
    if (received.length !== expected.length || !timingSafeEqual(received, expected)) return null;

    try {
      const claims: unknown = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
      if (!claims || typeof claims !== "object") return null;
      const record = claims as Record<string, unknown>;
      if (typeof record.email !== "string" || typeof record.expiresAt !== "number" || record.expiresAt <= Date.now() / 1000) {
        return null;
      }
      if (record.schoolId !== undefined && typeof record.schoolId !== "string") return null;
      if (record.schoolName !== undefined && typeof record.schoolName !== "string") return null;
      if (record.adminName !== undefined && typeof record.adminName !== "string") return null;
      if (record.role !== undefined && !["teacher", "student", "parent"].includes(record.role as string)) return null;
      if (record.teacherId !== undefined && typeof record.teacherId !== "string") return null;
      if (record.employeeId !== undefined && typeof record.employeeId !== "string") return null;
      if (record.assignedClass !== undefined && typeof record.assignedClass !== "string") return null;
      if (record.division !== undefined && typeof record.division !== "string") return null;
      if (record.portalAccountId !== undefined && typeof record.portalAccountId !== "string") return null;
      if (record.studentId !== undefined && typeof record.studentId !== "string") return null;
      if (record.authVersion !== undefined && (typeof record.authVersion !== "number" || !Number.isInteger(record.authVersion))) return null;
      if ((record.role === "student" || record.role === "parent")
        && (typeof record.portalAccountId !== "string" || typeof record.schoolId !== "string" || typeof record.authVersion !== "number")) return null;
      if (record.role === "student" && typeof record.studentId !== "string") return null;
      return {
        email: record.email,
        ...(typeof record.adminName === "string" ? { adminName: record.adminName } : {}),
        ...(record.role === "teacher" || record.role === "student" || record.role === "parent" ? { role: record.role } : {}),
        ...(typeof record.schoolId === "string" ? { schoolId: record.schoolId } : {}),
        ...(typeof record.schoolName === "string" ? { schoolName: record.schoolName } : {}),
        ...(typeof record.teacherId === "string" ? { teacherId: record.teacherId } : {}),
        ...(typeof record.employeeId === "string" ? { employeeId: record.employeeId } : {}),
        ...(typeof record.assignedClass === "string" ? { assignedClass: record.assignedClass } : {}),
        ...(typeof record.division === "string" ? { division: record.division } : {}),
        ...(typeof record.portalAccountId === "string" ? { portalAccountId: record.portalAccountId } : {}),
        ...(typeof record.studentId === "string" ? { studentId: record.studentId } : {}),
        ...(typeof record.authVersion === "number" ? { authVersion: record.authVersion } : {}),
      };
    } catch {
      return null;
    }
  }

  private createSession(identity: AuthIdentity) {
    const expiresAt = Math.floor(Date.now() / 1000) + 60 * 60 * 8;
    const payload = Buffer.from(JSON.stringify({ ...identity, expiresAt })).toString("base64url");
    return { token: `${payload}.${this.sign(payload)}`, ...identity, expiresAt };
  }

  createPortalSession(identity: AuthIdentity) {
    if (identity.role !== "student" && identity.role !== "parent") {
      throw new Error("Portal sessions require a student or parent identity");
    }
    return this.createSession(identity);
  }

  private sign(payload: string) {
    return createHmac("sha256", this.tokenSecret).update(payload).digest("base64url");
  }
}
