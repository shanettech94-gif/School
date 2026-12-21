import type { ConfigService } from "@nestjs/config";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { SchoolsService } from "../src/schools/schools.service";

// @nestjs/config ships as ES modules, which this Jest setup cannot load; the service only needs get().
jest.mock("@nestjs/config", () => ({ ConfigService: class {} }));
const config = { get: (key: string) => (key === "ADMIN_EMAIL" ? "root@test" : undefined) } as unknown as ConfigService;

/** Admin password change and "forgot password" reset, on a throwaway data folder. */
describe("SchoolsService administrator passwords", () => {
  let folder: string;
  let schools: SchoolsService;
  let schoolId: string;

  beforeEach(async () => {
    folder = await mkdtemp(join(tmpdir(), "schools-test-"));
    schools = new SchoolsService(config);
    Object.assign(schools, { dataDirectory: folder, dataFile: join(folder, "schools.json") });
    await writeFile(join(folder, "schools.json"), "[]");
    await schools.onModuleInit();
    ({ id: schoolId } = await schools.create({
      institutionName: "Test School", institutionType: "School", contactName: "Head",
      adminEmail: "Admin@School.test", adminPassword: "first-password-123",
      email: "office@school.test", phone: "9999999999", addressLine1: "1 Road", addressLine2: "",
      country: "India", state: "Kerala", city: "Kochi", postalCode: "682001", website: "",
    }));
  });

  afterEach(async () => {
    await rm(folder, { recursive: true, force: true });
  });

  it("changes the password only with the right current password", async () => {
    await expect(schools.changeAdminPassword(schoolId, "wrong-password-123", "second-password-456")).rejects.toThrow("incorrect");
    await expect(schools.changeAdminPassword(schoolId, "first-password-123", "short")).rejects.toThrow("between 12 and 128");
    await expect(schools.changeAdminPassword(schoolId, "first-password-123", "second-password-456")).resolves.toEqual({ changed: true });
    await expect(schools.changeAdminPassword(schoolId, "first-password-123", "third-password-789")).rejects.toThrow("incorrect");
  });

  it("resets with a one-time token and ignores unknown emails", async () => {
    expect(await schools.createAdminPasswordReset("nobody@school.test")).toBeUndefined();
    const reset = await schools.createAdminPasswordReset(" ADMIN@school.test ");
    expect(reset).toMatchObject({ schoolName: "Test School", adminEmail: "admin@school.test" });
    // A second request within a minute does not issue another link.
    expect(await schools.createAdminPasswordReset("admin@school.test")).toBeUndefined();

    await expect(schools.resetAdminPassword("not-a-real-token-at-all-000", "new-password-456")).rejects.toThrow("expired or was already used");
    await expect(schools.resetAdminPassword(reset!.token, "new-password-456")).resolves.toEqual({ reset: true });
    await expect(schools.resetAdminPassword(reset!.token, "other-password-789")).rejects.toThrow("expired or was already used");
    // The new password now works for a password change, the old one does not.
    await expect(schools.changeAdminPassword(schoolId, "first-password-123", "x-password-000")).rejects.toThrow("incorrect");
    await expect(schools.changeAdminPassword(schoolId, "new-password-456", "x-password-000")).resolves.toEqual({ changed: true });
  });
});
