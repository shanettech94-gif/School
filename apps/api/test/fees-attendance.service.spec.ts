import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { AuthIdentity } from "../src/auth/auth.service";
import { AttendanceService } from "../src/attendance/attendance.service";
import { FeesService } from "../src/fees/fees.service";
import { PrismaService } from "../src/prisma/prisma.service";
import type { StudentsService } from "../src/students/students.service";

/**
 * Runs against a real PostgreSQL database, in a throwaway "jest_fees" schema so development data is never touched.
 * Uses TEST_DATABASE_URL, or DATABASE_URL from apps/api/.env with the schema swapped. Skipped when neither is set.
 */
const TEST_SCHEMA = "jest_fees";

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

const roster = [
  { id: "STU-1", name: "Student One", admissionNo: "A-1" },
  { id: "STU-2", name: "Student Two", admissionNo: "A-2" },
];

/** Stand-in for the student lookups fees and attendance need. */
const students = {
  exists: jest.fn(async (id: string) => roster.some((student) => student.id === id)),
  findSummariesByIds: jest.fn(async (ids: string[]) => roster
    .filter((student) => ids.includes(student.id))
    .map((student) => ({ ...student, course: "Grade 8", division: "A", status: "Active" }))),
  findClassRoster: jest.fn(async () => roster),
  findIdsMatching: jest.fn(async (_schoolId: string, filter: { search?: string; course?: string; division?: string }) => roster
    .filter((_student) => (filter.course === undefined || filter.course === "Grade 8") && (filter.division === undefined || filter.division === "A"))
    .filter((student) => !filter.search || `${student.name} ${student.admissionNo}`.toLowerCase().includes(filter.search.toLowerCase()))
    .map((student) => student.id)),
} as unknown as StudentsService;

const teacher: AuthIdentity = {
  email: "teacher@test", role: "teacher", schoolId: "SCH-1", teacherId: "TCH-1", assignedClass: "Grade 8", division: "A",
};

describeWithDatabase("FeesService and AttendanceService (PostgreSQL)", () => {
  let prisma: PrismaService;
  let fees: FeesService;
  let attendance: AttendanceService;

  beforeAll(async () => {
    execSync("npx prisma migrate deploy", {
      cwd: join(__dirname, ".."),
      env: { ...process.env, DATABASE_URL: databaseUrl },
      stdio: "ignore",
    });
    prisma = new PrismaService({ datasourceUrl: databaseUrl });
    await prisma.$connect();
    fees = new FeesService(prisma, students);
    attendance = new AttendanceService(prisma, students);
  }, 120_000);

  beforeEach(async () => {
    await prisma.feePayment.deleteMany();
    await prisma.fee.deleteMany();
    await prisma.attendanceRecord.deleteMany();
  });

  afterAll(async () => {
    if (!prisma) return;
    await prisma.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${TEST_SCHEMA}" CASCADE`);
    await prisma.$disconnect();
  });

  const tuition = { studentId: "STU-1", category: "Tuition" as const, description: "Term fee", academicYear: "2026-27", term: "Term 1", amount: 1000.5, dueDate: "2026-12-31" };

  it("creates a fee and records part and full payments with exact amounts", async () => {
    const fee = await fees.create(tuition, "SCH-1");
    expect(fee).toMatchObject({ amount: 1000.5, payments: [], schoolId: "SCH-1" });
    expect(fee).not.toHaveProperty("validFrom");

    await fees.recordPayment(fee.id, { amount: 0.1, paidAt: "2026-12-01", method: "Cash" }, "SCH-1");
    await fees.recordPayment(fee.id, { amount: 0.2, paidAt: "2026-12-02", method: "Online", reference: " UPI-1 " }, "SCH-1");
    let [listed] = await fees.findAll("SCH-1");
    expect(listed).toMatchObject({ paidAmount: 0.3, balance: 1000.2, status: "Partial", student: { name: "Student One" } });
    expect(listed.payments.map((payment) => [payment.amount, payment.reference])).toEqual([[0.1, ""], [0.2, "UPI-1"]]);

    await expect(fees.recordPayment(fee.id, { amount: 1000.21, paidAt: "2026-12-03", method: "Cash" }, "SCH-1"))
      .rejects.toThrow("Payment cannot exceed the remaining balance");
    await fees.recordPayment(fee.id, { amount: 1000.2, paidAt: "2026-12-03", method: "Card" }, "SCH-1");
    [listed] = await fees.findAll("SCH-1");
    expect(listed).toMatchObject({ paidAmount: 1000.5, balance: 0, status: "Paid" });
  });

  it("never lets simultaneous payments go over the balance", async () => {
    const fee = await fees.create({ ...tuition, amount: 500 }, "SCH-1");
    const results = await Promise.allSettled(Array.from({ length: 8 }, () => fees.recordPayment(fee.id, { amount: 100, paidAt: "2026-12-01", method: "Cash" }, "SCH-1")));
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(5);
    const [listed] = await fees.findAll("SCH-1");
    expect(listed.paidAmount).toBe(500);
    expect(listed.payments).toHaveLength(5);
  });

  it("keeps schools apart and rejects unknown students", async () => {
    const fee = await fees.create(tuition, "SCH-1");
    expect(await fees.findAll("SCH-2")).toEqual([]);
    await expect(fees.recordPayment(fee.id, { amount: 1, paidAt: "2026-12-01", method: "Cash" }, "SCH-2")).rejects.toThrow("Fee invoice not found");
    await expect(fees.create({ ...tuition, studentId: "STU-NOPE" }, "SCH-1")).rejects.toThrow("Select a student from your school");
  });

  it("finds a fully paid transport fee period and sums dashboard payments", async () => {
    const transport = await fees.create({ ...tuition, category: "Transport", amount: 300, validFrom: "2026-12-01", validTo: "2026-12-31" }, "SCH-1");
    expect(await fees.getPaidTransportFeeValidity("STU-1", "2026-12-10", "SCH-1")).toBeUndefined();
    await fees.recordPayment(transport.id, { amount: 300, paidAt: "2026-11-20", method: "Cash" }, "SCH-1");
    expect(await fees.getPaidTransportFeeValidity("STU-1", "2026-12-10", "SCH-1")).toEqual({ validFrom: "2026-12-01", validTo: "2026-12-31" });
    expect(await fees.getPaidTransportFeeValidity("STU-1", "2027-01-02", "SCH-1")).toBeUndefined();

    const summary = await fees.getDashboardSummary("SCH-1", { month: "2026-11", fromDate: "2026-11-01", toDate: "2026-11-30", recentLimit: 5 });
    expect(summary).toEqual({ collected: 300, recentPayments: [{ amount: 300, paidAt: "2026-11-20", studentName: "Student One" }] });
    expect(await fees.findForStudent("STU-2", "SCH-1")).toEqual([]);
  });

  it("pages a month's invoices with filters and totals them in the database", async () => {
    const one = await fees.create({ ...tuition, amount: 100, dueDate: "2026-12-05" }, "SCH-1");
    const two = await fees.create({ ...tuition, studentId: "STU-2", category: "Library", description: "Library card", amount: 50, dueDate: "2026-12-20" }, "SCH-1");
    await fees.create({ ...tuition, amount: 70, dueDate: "2027-01-05" }, "SCH-1");
    await fees.recordPayment(one.id, { amount: 40, paidAt: "2026-12-06", method: "Cash" }, "SCH-1");
    await fees.recordPayment(two.id, { amount: 50, paidAt: "2026-12-11", method: "Cash" }, "SCH-1");

    const page = { month: "2026-12", page: 1, pageSize: 1 };
    const first = await fees.findPage("SCH-1", page);
    expect(first).toMatchObject({ total: 2, page: 1, pageSize: 1 });
    expect(first.items.map((fee) => fee.id)).toEqual([one.id]);
    expect((await fees.findPage("SCH-1", { ...page, page: 2 })).items.map((fee) => fee.id)).toEqual([two.id]);
    expect((await fees.findPage("SCH-1", { ...page, pageSize: 10, status: "paid" })).items.map((fee) => fee.id)).toEqual([two.id]);
    expect((await fees.findPage("SCH-1", { ...page, pageSize: 10, status: "partial" })).items.map((fee) => fee.id)).toEqual([one.id]);
    expect((await fees.findPage("SCH-1", { ...page, pageSize: 10, status: "unpaid" })).total).toBe(0);
    expect((await fees.findPage("SCH-1", { ...page, pageSize: 10, search: "student two" })).items.map((fee) => fee.id)).toEqual([two.id]);
    expect((await fees.findPage("SCH-1", { ...page, pageSize: 10, search: "library" })).items.map((fee) => fee.id)).toEqual([two.id]);
    expect((await fees.findPage("SCH-1", { ...page, pageSize: 10, className: "Grade 9" })).total).toBe(0);
    expect((await fees.findPage("SCH-2", { ...page, pageSize: 10 })).total).toBe(0);

    expect(await fees.getMonthSummary("SCH-1", "2026-12", "2026-12-31")).toEqual({ billed: 150, collected: 90, outstanding: 60, overdue: 1 });
    const receipts = await fees.findReceiptHistory("SCH-1", { page: 1, pageSize: 10 });
    expect(receipts.items.map((item) => [item.fee.id, item.payment.amount])).toEqual([[two.id, 50], [one.id, 40]]);
    expect((await fees.findInvoiceHistory("SCH-1", { page: 1, pageSize: 2 })).total).toBe(3);
  });

  it("saves a class register, replaces it on re-save, and reports it", async () => {
    await attendance.saveForTeacher({ date: "2026-12-01", records: [
      { studentId: "STU-1", status: "Present" },
      { studentId: "STU-2", status: "Leave", comment: " family function " },
    ] }, teacher);
    let day = await attendance.findForTeacher("2026-12-01", teacher);
    expect(day.students.map((student) => [student.id, student.status, student.comment])).toEqual([["STU-1", "Present", ""], ["STU-2", "Leave", "family function"]]);

    await attendance.saveForTeacher({ date: "2026-12-01", records: [
      { studentId: "STU-1", status: "Absent" },
      { studentId: "STU-2", status: "Present", comment: "ignored for Present" },
    ] }, teacher);
    day = await attendance.findForTeacher("2026-12-01", teacher);
    expect(day.students.map((student) => [student.status, student.comment])).toEqual([["Absent", ""], ["Present", ""]]);
    expect(await prisma.attendanceRecord.count()).toBe(2);

    await attendance.saveForTeacher({ date: "2026-12-02", records: [
      { studentId: "STU-1", status: "Present" },
      { studentId: "STU-2", status: "Present" },
    ] }, teacher);
    const report = await attendance.getMonthlyReport("2026-12", "Grade 8", "A", teacher);
    expect(report.dates).toEqual(["2026-12-01", "2026-12-02"]);
    expect(report.students[0].attendance).toEqual({ "2026-12-01": "Absent", "2026-12-02": "Present" });
    expect((await attendance.findForStudent("STU-1", "SCH-1")).map((record) => record.status)).toEqual(["Absent", "Present"]);

    expect(await attendance.latestDate("SCH-1", "2026-12-31")).toBe("2026-12-02");
    expect(await attendance.latestDate("SCH-1", "2026-12-01")).toBe("2026-12-01");
    expect(Object.fromEntries(await attendance.statusesOn("SCH-1", "2026-12-01", ["STU-1", "STU-2"]))).toEqual({ "STU-1": "Absent", "STU-2": "Present" });
    const counts = await attendance.countByDateAndStatus("SCH-1", "2026-12-31");
    expect(counts.sort((left, right) => `${left.date}${left.status}`.localeCompare(`${right.date}${right.status}`))).toEqual([
      { date: "2026-12-01", status: "Absent", count: 1 },
      { date: "2026-12-01", status: "Present", count: 1 },
      { date: "2026-12-02", status: "Present", count: 2 },
    ]);
  });

  it("rejects an incomplete register without saving anything", async () => {
    await expect(attendance.saveForTeacher({ date: "2026-12-01", records: [{ studentId: "STU-1", status: "Present" }] }, teacher))
      .rejects.toThrow("Mark attendance for every student");
    await expect(attendance.saveForTeacher({ date: "2026-12-01", records: [
      { studentId: "STU-1", status: "Present" },
      { studentId: "STU-9", status: "Present" },
    ] }, teacher)).rejects.toThrow("outside your assigned class");
    expect(await prisma.attendanceRecord.count()).toBe(0);
  });

  it("lets a school administrator view and correct a class register, but only with a school", async () => {
    const admin: AuthIdentity = { email: "admin@school.test", schoolId: "SCH-1" };
    await attendance.saveForTeacher({ date: "2026-12-01", records: [
      { studentId: "STU-1", status: "Present" },
      { studentId: "STU-2", status: "Present" },
    ] }, teacher);

    await attendance.saveForAdmin({ date: "2026-12-01", className: "Grade 8", division: "A", records: [
      { studentId: "STU-1", status: "Absent" },
      { studentId: "STU-2", status: "Present" },
    ] }, admin);
    const day = await attendance.findForAdmin("2026-12-01", "SCH-1", "Grade 8", "A");
    expect(day.students.map((student) => student.status)).toEqual(["Absent", "Present"]);
    expect((await prisma.attendanceRecord.findFirst({ where: { studentId: "STU-1" } }))?.teacherId).toBe("admin:admin@school.test");
    expect((await attendance.getAdminMonthlyReport("2026-12", "SCH-1", "Grade 8", "A")).dates).toEqual(["2026-12-01"]);

    await expect(attendance.findForAdmin("2026-12-01", undefined, "Grade 8", "A")).rejects.toThrow("school administrator");
    await expect(attendance.findForAdmin("2026-12-01", "SCH-1", "", "A")).rejects.toThrow("Choose a class");
    await expect(attendance.saveForAdmin({ date: "2026-12-01", className: "Grade 8", division: "A", records: [] }, { email: "root@test" }))
      .rejects.toThrow("school administrator");
  });
});
