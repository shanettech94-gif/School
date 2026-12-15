import type { AcademicsService } from "../src/academics/academics.service";
import type { AttendanceService } from "../src/attendance/attendance.service";
import type { FeesService } from "../src/fees/fees.service";
import type { StudentsService } from "../src/students/students.service";
import type { TeachersService } from "../src/teachers/teachers.service";
import { DashboardService } from "../src/dashboard/dashboard.service";

describe("DashboardService", () => {
  it("builds the overview from school records for the requested period", async () => {
    const sources = createSources({
      students: [
        { id: "S-1", name: "Student One", admissionNo: "A-1", course: "Grade 1", division: "A" },
        { id: "S-2", name: "Student Two", admissionNo: "A-2", course: "Grade 1", division: "A" },
        { id: "S-3", name: "Student Three", admissionNo: "A-3", course: "Grade 2", division: "B" },
      ],
      teachers: [{}],
      attendance: [
        { studentId: "S-3", date: "2026-10-20", status: "Present" },
        { studentId: "S-1", date: "2026-11-23", status: "Present" },
        { studentId: "S-1", date: "2026-11-24", status: "Present" },
        { studentId: "S-2", date: "2026-11-24", status: "Absent" },
      ],
      fees: [{
        student: { name: "Student One" },
        payments: [
          { paidAt: "2026-11-20", amount: 1250 },
          { paidAt: "2026-10-20", amount: 500 },
        ],
      }],
      exams: [{ examDate: "2026-11-26", title: "Term Exam", courseName: "Grade 1", division: "A" }],
    });
    const dashboard = createDashboard(sources);

    const overview = await dashboard.getOverview("SCH-1", new Date(2026, 10, 24, 12));

    expect(overview.stats).toMatchObject({
      totalStudents: 3,
      totalTeachers: 1,
      studentsPresent: 1,
      attendanceRate: 50,
      attendanceDate: "2026-11-24",
      feeCollected: 1250,
      feeCollectedMonth: "2026-11",
    });
    expect(overview.enrollment).toEqual([
      { name: "Grade 1", value: 2 },
      { name: "Grade 2", value: 1 },
    ]);
    expect(overview.attendance.map(({ date, present, presentCount, absentCount, marked }) => ({
      date,
      present,
      presentCount,
      absentCount,
      marked,
    }))).toEqual([
      { date: "2026-10-20", present: 100, presentCount: 1, absentCount: 0, marked: 1 },
      { date: "2026-11-23", present: 100, presentCount: 1, absentCount: 0, marked: 1 },
      { date: "2026-11-24", present: 50, presentCount: 1, absentCount: 1, marked: 2 },
    ]);
    expect(overview.attendanceClasses).toEqual(["Grade 1", "Grade 2"]);
    expect(overview.activities.map(({ title }) => title)).toEqual(expect.arrayContaining([
      "Fee payment received",
      "Attendance recorded",
      "Upcoming examination",
    ]));
    expect(sources.students.count).toHaveBeenCalledWith("SCH-1");
    expect(sources.students.countByCourse).toHaveBeenCalledWith("SCH-1");
    expect(sources.fees.getDashboardSummary).toHaveBeenCalledWith("SCH-1", { month: "2026-11", fromDate: "2026-10-25", toDate: "2026-11-24", recentLimit: 5 });
  });

  it("pages the attendance roster with each student's latest attendance status", async () => {
    const sources = createSources({
      students: [
        { id: "S-3", name: "Student Three", admissionNo: "A-3", course: "Grade 2", division: "B" },
        { id: "S-2", name: "Student Two", admissionNo: "A-2", course: "Grade 1", division: "A" },
        { id: "S-1", name: "Student One", admissionNo: "A-1", course: "Grade 1", division: "A" },
        { id: "S-4", name: "Student Four", admissionNo: "A-4", course: "", division: "" },
      ],
      attendance: [
        { studentId: "S-1", date: "2026-11-23", status: "Absent" },
        { studentId: "S-1", date: "2026-11-24", status: "Present" },
        { studentId: "S-2", date: "2026-11-24", status: "Absent" },
      ],
    });
    const dashboard = createDashboard(sources);
    const now = new Date(2026, 10, 24, 12);

    const firstPage = await dashboard.getAttendanceStudents("SCH-1", { page: 1, pageSize: 2 }, now);
    expect(firstPage).toMatchObject({ total: 4, page: 1, pageSize: 2, attendanceDate: "2026-11-24" });
    expect(firstPage.items).toEqual([
      { id: "S-4", name: "Student Four", admissionNo: "A-4", course: "Unassigned", division: "", status: null },
      { id: "S-1", name: "Student One", admissionNo: "A-1", course: "Grade 1", division: "A", status: "Present" },
    ]);

    const secondPage = await dashboard.getAttendanceStudents("SCH-1", { page: 2, pageSize: 2 }, now);
    expect(secondPage.items.map(({ id, status }) => ({ id, status }))).toEqual([
      { id: "S-2", status: "Absent" },
      { id: "S-3", status: null },
    ]);

    const grade1 = await dashboard.getAttendanceStudents("SCH-1", { page: 1, pageSize: 25, course: "Grade 1" }, now);
    expect(grade1.total).toBe(2);
    const unassigned = await dashboard.getAttendanceStudents("SCH-1", { page: 1, pageSize: 25, course: "Unassigned" }, now);
    expect(unassigned.items.map(({ id }) => id)).toEqual(["S-4"]);
    expect(sources.students.findSummaryPage).toHaveBeenLastCalledWith("SCH-1", { page: 1, pageSize: 25, course: "" });
  });

  it("returns empty values instead of demo statistics when records are absent", async () => {
    const dashboard = createDashboard(createSources({}));

    const overview = await dashboard.getOverview("SCH-1", new Date(2026, 10, 24, 12));

    expect(overview.stats).toMatchObject({
      totalStudents: 0,
      totalTeachers: 0,
      studentsPresent: 0,
      attendanceRate: 0,
      attendanceDate: null,
      feeCollected: 0,
    });
    expect(overview.attendance).toEqual([]);
    expect(overview.enrollment).toEqual([]);
    expect(overview.activities).toEqual([]);
  });
});

function createSources(data: {
  students?: Array<{
    id: string;
    name: string;
    admissionNo: string;
    course: string;
    division: string;
  }>;
  teachers?: Array<Record<string, never>>;
  attendance?: Array<{ studentId: string; date: string; status: "Present" | "Absent" }>;
  fees?: Array<{
    student: { name: string };
    payments: Array<{ paidAt: string; amount: number }>;
  }>;
  exams?: Array<{
    examDate: string;
    title: string;
    courseName: string;
    division: string;
  }>;
}) {
  return {
    academics: { findAll: jest.fn().mockReturnValue({ exams: data.exams ?? [] }) },
    attendance: createAttendanceSource(data.attendance ?? []),
    fees: createFeesSource(data.fees ?? []),
    students: createStudentsSource(data.students ?? []),
    teachers: { findAll: jest.fn().mockReturnValue(data.teachers ?? []) },
  };
}

function createDashboard(sources: ReturnType<typeof createSources>) {
  return new DashboardService(
    sources.academics as unknown as AcademicsService,
    sources.attendance as unknown as AttendanceService,
    sources.fees as unknown as FeesService,
    sources.students as unknown as StudentsService,
    sources.teachers as unknown as TeachersService,
  );
}

type StudentFixture = { id: string; name: string; admissionNo: string; course: string; division: string };

/** In-memory stand-in for the database-backed StudentsService queries the dashboard uses. */
function createStudentsSource(students: StudentFixture[]) {
  return {
    count: jest.fn(async () => students.length),
    countByCourse: jest.fn(async () => {
      const counts = new Map<string, number>();
      for (const student of students) counts.set(student.course, (counts.get(student.course) ?? 0) + 1);
      return [...counts.entries()]
        .map(([course, count]) => ({ course, count }))
        .sort((left, right) => right.count - left.count || left.course.localeCompare(right.course));
    }),
    findSummaryPage: jest.fn(async (_schoolId: string, query: { page: number; pageSize: number; course?: string }) => {
      const matching = students
        .filter((student) => query.course === undefined || student.course === query.course)
        .sort((left, right) => left.course.localeCompare(right.course)
          || left.division.localeCompare(right.division)
          || left.name.localeCompare(right.name));
      const start = (query.page - 1) * query.pageSize;
      return {
        items: matching.slice(start, start + query.pageSize).map((student) => ({ ...student, status: "Active" })),
        total: matching.length,
        page: query.page,
        pageSize: query.pageSize,
      };
    }),
  };
}

type AttendanceFixture = { studentId: string; date: string; status: "Present" | "Absent" };

/** In-memory stand-in for the database aggregate queries of AttendanceService. */
function createAttendanceSource(records: AttendanceFixture[]) {
  return {
    countByDateAndStatus: jest.fn(async (_schoolId: string, toDate: string) => {
      const counts = new Map<string, { date: string; status: string; count: number }>();
      for (const record of records.filter((item) => item.date <= toDate)) {
        const key = `${record.date}|${record.status}`;
        const entry = counts.get(key) ?? { date: record.date, status: record.status, count: 0 };
        entry.count += 1;
        counts.set(key, entry);
      }
      return [...counts.values()];
    }),
    latestDate: jest.fn(async (_schoolId: string, toDate: string) => records
      .filter((item) => item.date <= toDate)
      .reduce<string | null>((latest, item) => (!latest || item.date > latest ? item.date : latest), null)),
    statusesOn: jest.fn(async (_schoolId: string, date: string, studentIds: string[]) => new Map(records
      .filter((item) => item.date === date && studentIds.includes(item.studentId))
      .map((item) => [item.studentId, item.status]))),
  };
}

type FeeFixture = { student: { name: string }; payments: Array<{ paidAt: string; amount: number }> };

/** In-memory stand-in for FeesService.getDashboardSummary. */
function createFeesSource(fees: FeeFixture[]) {
  return {
    getDashboardSummary: jest.fn(async (_schoolId: string, period: { month: string; fromDate: string; toDate: string; recentLimit: number }) => {
      const payments = fees.flatMap((fee) => fee.payments.map((payment) => ({ ...payment, studentName: fee.student.name })));
      return {
        collected: payments.filter((payment) => payment.paidAt.startsWith(period.month)).reduce((sum, payment) => sum + payment.amount, 0),
        recentPayments: payments
          .filter((payment) => payment.paidAt >= period.fromDate && payment.paidAt <= period.toDate)
          .sort((left, right) => right.paidAt.localeCompare(left.paidAt))
          .slice(0, period.recentLimit),
      };
    }),
  };
}
