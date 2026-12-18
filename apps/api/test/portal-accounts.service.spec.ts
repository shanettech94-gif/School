import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { AuthIdentity } from "../src/auth/auth.service";
import { PortalAccountsService } from "../src/portal-accounts/portal-accounts.service";
import { PrismaService } from "../src/prisma/prisma.service";

jest.mock("../src/auth/auth.service", () => ({ AuthService: class AuthService {} }));

/**
 * Runs against a real PostgreSQL database, in a throwaway "jest_portal" schema so development data is never touched.
 * Uses TEST_DATABASE_URL, or DATABASE_URL from apps/api/.env with the schema swapped. Skipped when neither is set.
 */
const TEST_SCHEMA = "jest_portal";

function testDatabaseUrl() {
  let url = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL;
  if (!url) {
    try {
      const line = readFileSync(join(__dirname, "..", ".env"), "utf8").split(/\r?\n/).find((entry) => entry.startsWith("DATABASE_URL="));
      url = line?.slice("DATABASE_URL=".length).trim().replace(/^"|"$/g, "");
    } catch {
      return undefined;
    }
  }
  if (!url) return undefined;
  const parsed = new URL(url);
  parsed.searchParams.set("schema", TEST_SCHEMA);
  return parsed.toString();
}

const databaseUrl = testDatabaseUrl();
const describeWithDatabase = databaseUrl ? describe : describe.skip;

describeWithDatabase("PortalAccountsService (PostgreSQL)", () => {
  let prisma: PrismaService;
  let service: PortalAccountsService;

  beforeAll(async () => {
    execSync("npx prisma migrate deploy", {
      cwd: join(__dirname, ".."),
      env: { ...process.env, DATABASE_URL: databaseUrl },
      stdio: "ignore",
    });
    prisma = new PrismaService({ datasourceUrl: databaseUrl });
    await prisma.$connect();
  }, 120_000);

  beforeEach(async () => {
    await prisma.parentStudentLink.deleteMany();
    await prisma.portalAccount.deleteMany();
    const authService = {
      createPortalSession: jest.fn((identity: AuthIdentity) => ({ token: "test-token", expiresAt: 0, ...identity })),
    };
    service = new PortalAccountsService(authService, prisma);
  });

  afterAll(async () => {
    if (!prisma) return;
    await prisma.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${TEST_SCHEMA}" CASCADE`);
    await prisma.$disconnect();
  });

  it("hashes generated passwords, requires a first-login change, and links siblings to one parent account", async () => {
    const first = await service.createForStudent(student("STU-1", "ADM-001"));
    const second = await service.createForStudent(student("STU-2", "ADM-002"));

    expect(first.student.temporaryPassword).toBeTruthy();
    expect(first.parent.temporaryPassword).toBeTruthy();
    expect(second.parent.username).toBe(first.parent.username);
    expect(second.parent.temporaryPassword).toBeUndefined();
    expect(second.parent.linkedExistingAccount).toBe(true);
    expect(await service.getParentStudentIds("SCH-1", first.parent.accountId)).toEqual(["STU-1", "STU-2"]);

    const stored = JSON.stringify(await prisma.portalAccount.findMany());
    expect(stored).not.toContain(first.student.temporaryPassword);
    expect(stored).not.toContain(first.parent.temporaryPassword!);
    expect(stored).toContain("passwordHash");

    const studentLogin = await service.authenticate(first.student.username, first.student.temporaryPassword, "student");
    expect(studentLogin.mustChangePassword).toBe(true);
    await service.changePassword(
      "SCH-1",
      studentLogin.portalAccountId!,
      studentLogin.authVersion!,
      first.student.temporaryPassword,
      "a-longer-test-password",
    );
    await expect(service.authenticate(first.student.username, first.student.temporaryPassword, "student"))
      .rejects.toThrow("Invalid username or password");
    const changedPasswordLogin = await service.authenticate(first.student.username, "a-longer-test-password", "student");
    expect(changedPasswordLogin.mustChangePassword).toBe(false);
  });

  it("rejects the wrong role, a duplicate student account and a stale password change", async () => {
    const credentials = await service.createForStudent(student("STU-5", "ADM-005"));
    await expect(service.authenticate(credentials.student.username, credentials.student.temporaryPassword, "parent"))
      .rejects.toThrow("Invalid username or password");
    await expect(service.createForStudent(student("STU-5", "ADM-005"))).rejects.toThrow("A student portal account already exists");

    const login = await service.authenticate(credentials.student.username, credentials.student.temporaryPassword, "student");
    await service.resetPassword("SCH-1", credentials.student.accountId);
    await expect(service.changePassword("SCH-1", credentials.student.accountId, login.authVersion!, credentials.student.temporaryPassword, "another-long-password"))
      .rejects.toThrow("Your portal session has expired");
  });

  it("invalidates sessions when an account is deactivated", async () => {
    const credentials = await service.createForStudent(student("STU-3", "ADM-003"));
    const login = await service.authenticate(credentials.student.username, credentials.student.temporaryPassword, "student");

    await service.setStatus("SCH-1", credentials.student.accountId, "Inactive");

    expect((await service.findAuthState("SCH-1", credentials.student.accountId))?.authVersion).not.toBe(login.authVersion);
    await expect(service.authenticate(credentials.student.username, credentials.student.temporaryPassword, "student"))
      .rejects.toThrow("Invalid username or password");
  });

  it("deactivates a parent account when its last linked student is deleted", async () => {
    const first = await service.createForStudent(student("STU-7", "ADM-007"));
    await service.createForStudent(student("STU-8", "ADM-008"));

    await service.unlinkStudent("SCH-1", "STU-7");
    expect(await service.getParentStudentIds("SCH-1", first.parent.accountId)).toEqual(["STU-8"]);
    expect((await service.findAuthState("SCH-1", first.parent.accountId))?.status).toBe("Active");
    expect((await service.findAuthState("SCH-1", first.student.accountId))?.status).toBe("Inactive");

    await service.unlinkStudent("SCH-1", "STU-8");
    const parent = await service.findAuthState("SCH-1", first.parent.accountId);
    expect(parent?.status).toBe("Inactive");
    expect(parent?.linkedStudentIds).toEqual([]);
  });

  it("lists accounts without password data", async () => {
    await service.createForStudent(student("STU-9", "ADM-009"));
    const accounts = await service.listForSchool("SCH-1");
    expect(accounts).toHaveLength(2);
    for (const account of accounts) {
      expect(account).not.toHaveProperty("passwordHash");
      expect(account).not.toHaveProperty("passwordSalt");
      expect(account).not.toHaveProperty("guardianPhone");
    }
    expect(accounts.find((account) => account.role === "parent")?.linkedStudentIds).toEqual(["STU-9"]);
    expect(await service.listForSchool("SCH-OTHER")).toEqual([]);
  });

  it("pages accounts, searches by name or linked student, and counts them", async () => {
    await service.createForStudent(student("STU-10", "ADM-010"));
    await service.createForStudent(student("STU-11", "ADM-011"));
    const all = await service.findPage("SCH-1", { page: 1, pageSize: 2 });
    expect(all).toMatchObject({ total: 3, page: 1, pageSize: 2 });
    expect(all.items).toHaveLength(2);
    expect((await service.findPage("SCH-1", { page: 2, pageSize: 2 })).items).toHaveLength(1);

    // Linked to STU-11: its student account and the shared parent account.
    const byStudent = await service.findPage("SCH-1", { page: 1, pageSize: 10, search: "zzz", matchingStudentIds: ["STU-11"] });
    expect(byStudent.items.map((account) => account.role).sort()).toEqual(["parent", "student"]);
    expect((await service.findPage("SCH-1", { page: 1, pageSize: 10, classStudentIds: [] })).total).toBe(0);
    expect((await service.findPage("SCH-OTHER", { page: 1, pageSize: 10 })).total).toBe(0);

    expect(await service.countSummary("SCH-1")).toEqual({ studentAccounts: 2, parentAccounts: 1, activeAccounts: 3 });
    expect((await service.studentIdsWithAccounts("SCH-1")).sort()).toEqual(["STU-10", "STU-11"]);
  });
});

function student(id: string, admissionNo: string) {
  return {
    id,
    schoolId: "SCH-1",
    name: `Student ${id}`,
    admissionNo,
    status: "Active" as const,
    firstName: "Student",
    middleName: "",
    lastName: id,
    dateOfBirth: "",
    motherName: "Guardian",
    fatherName: "",
    portalGuardianName: "Guardian",
    guardianPhone: "+91 98765 43210",
    guardianIsOther: false,
    guardianName: "",
    addressLine1: "",
    addressLine2: "",
    country: "",
    state: "",
    city: "",
    pinCode: "",
    course: "Grade 8",
    division: "A",
    lastCompletedCourse: "",
    lastSchoolName: "",
    lastSchoolAddress: "",
    syllabus: "",
    phone: "",
    emergencyPhone: "",
    bloodGroup: "",
    hasDisability: false,
    disabilityDetails: "",
    photoDataUrl: "",
  };
}
