import { HttpException, UnauthorizedException } from "@nestjs/common";
import type { ConfigService } from "@nestjs/config";
import { randomBytes, scryptSync } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AuthService } from "../src/auth/auth.service";
import { LoginThrottleService } from "../src/auth/login-throttle.service";
import { SchoolsService } from "../src/schools/schools.service";

// @nestjs/config ships as ES modules, which this Jest setup cannot load; the services only need get().
jest.mock("@nestjs/config", () => ({ ConfigService: class {} }));

const rootSalt = randomBytes(16);
const settings: Record<string, string> = {
  ADMIN_EMAIL: "root@test",
  ADMIN_PASSWORD_HASH: `${rootSalt.toString("base64url")}:${scryptSync("root-password-123", rootSalt, 64).toString("base64url")}`,
  AUTH_TOKEN_SECRET: "test-secret",
};
const config = { get: (key: string) => settings[key] } as unknown as ConfigService;

describe("LoginThrottleService", () => {
  const wrong = () => { throw new UnauthorizedException("Invalid email or password"); };

  it("locks an account after 5 wrong passwords, even when the right one follows", () => {
    const throttle = new LoginThrottleService();
    for (let attempt = 0; attempt < 5; attempt += 1) {
      expect(() => throttle.guard("admin", "Head@School.test", "1.2.3.4", wrong)).toThrow(UnauthorizedException);
    }
    let refusal: unknown;
    try {
      throttle.guard("admin", "head@school.test ", "5.6.7.8", () => "signed in");
    } catch (error) {
      refusal = error;
    }
    expect(refusal).toBeInstanceOf(HttpException);
    expect((refusal as HttpException).getStatus()).toBe(429);
  });

  it("forgets earlier failures after a successful sign-in", () => {
    const throttle = new LoginThrottleService();
    for (let attempt = 0; attempt < 4; attempt += 1) expect(() => throttle.guard("teacher", "TCH-1", undefined, wrong)).toThrow();
    expect(throttle.guard("teacher", "TCH-1", undefined, () => "ok")).toBe("ok");
    for (let attempt = 0; attempt < 4; attempt += 1) expect(() => throttle.guard("teacher", "TCH-1", undefined, wrong)).toThrow(UnauthorizedException);
  });

  it("limits many accounts tried from one address", () => {
    const throttle = new LoginThrottleService();
    for (let attempt = 0; attempt < 30; attempt += 1) {
      expect(() => throttle.guard("admin", `user${attempt}@test`, "9.9.9.9", wrong)).toThrow(UnauthorizedException);
    }
    expect(() => throttle.guard("admin", "someone-new@test", "9.9.9.9", wrong)).toThrow("Too many failed sign-in attempts");
  });
});

describe("Administrator sessions", () => {
  let folder: string;
  let schools: SchoolsService;
  let auth: AuthService;
  let schoolId: string;
  let verificationToken: string;

  beforeEach(async () => {
    folder = await mkdtemp(join(tmpdir(), "auth-test-"));
    schools = new SchoolsService(config);
    Object.assign(schools, { dataDirectory: folder, dataFile: join(folder, "schools.json") });
    await writeFile(join(folder, "schools.json"), "[]");
    await schools.onModuleInit();
    auth = new AuthService(config, schools);
    ({ id: schoolId, verificationToken } = await schools.create({
      institutionName: "Test School", institutionType: "School", contactName: "Head",
      adminEmail: "head@school.test", adminPassword: "first-password-123",
      email: "office@school.test", phone: "+91 98765 43210", addressLine1: "1 Road", addressLine2: "",
      country: "India", state: "Kerala", city: "Kochi", postalCode: "682001", website: "",
    }));
  });

  afterEach(async () => {
    await rm(folder, { recursive: true, force: true });
  });

  it("lets a new school sign in only after its email link is opened, once", async () => {
    expect(() => auth.login("head@school.test", "first-password-123")).toThrow("Confirm your email first");
    await expect(schools.verifyAdminEmail(verificationToken)).resolves.toEqual({ verified: true, schoolName: "Test School" });
    await expect(schools.verifyAdminEmail(verificationToken)).rejects.toThrow("expired or was already used");
    expect(auth.login("head@school.test", "first-password-123").schoolId).toBe(schoolId);
  });

  it("ends existing sessions when the password changes", async () => {
    await schools.verifyAdminEmail(verificationToken);
    const session = auth.login("head@school.test", "first-password-123");
    const identity = auth.verifyToken(session.token)!;
    expect(auth.isAdminSessionCurrent(identity)).toBe(true);

    await schools.changeAdminPassword(schoolId, "first-password-123", "second-password-456");
    expect(auth.isAdminSessionCurrent(identity)).toBe(false);
    const fresh = auth.verifyToken(auth.sessionForSchoolAdmin(schoolId).token)!;
    expect(auth.isAdminSessionCurrent(fresh)).toBe(true);
  });

  it("keeps the server administrator out of school records", () => {
    expect(() => auth.login("root@test", "root-password-123")).toThrow("server administrator account");
    expect(auth.isAdminSessionCurrent({ email: "root@test" })).toBe(false);
  });
});
