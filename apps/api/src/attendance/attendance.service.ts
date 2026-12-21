import { BadRequestException, ForbiddenException, Injectable } from "@nestjs/common";
import { randomUUID } from "node:crypto";
import { AuthIdentity } from "../auth/auth.service";
import { PrismaService } from "../prisma/prisma.service";
import { StudentsService, todayIso } from "../students/students.service";

export type AttendanceStatus = "Present" | "Absent" | "Sick Leave" | "Leave";

export type AttendanceMarkInput = {
  studentId: string;
  status: AttendanceStatus;
  comment?: string;
};

export type AttendanceBatchInput = {
  date: string;
  records: AttendanceMarkInput[];
};

const statuses: AttendanceStatus[] = ["Present", "Absent", "Sick Leave", "Leave"];

type ClassScope = { schoolId: string; assignedClass: string; division: string };

@Injectable()
export class AttendanceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly studentsService: StudentsService,
  ) {}

  async findForTeacher(date: string, teacher: AuthIdentity) {
    this.validateDate(date);
    return this.findForClass(date, this.requireTeacherScope(teacher));
  }

  /** A school administrator viewing any class's register. */
  async findForAdmin(date: string, schoolId: string | undefined, className: unknown, division: unknown) {
    this.validateDate(date);
    return this.findForClass(date, this.requireAdminScope(schoolId, className, division));
  }

  private async findForClass(date: string, { schoolId, assignedClass, division }: ClassScope) {
    const [roster, records] = await Promise.all([
      this.studentsService.findClassRoster(schoolId, assignedClass, division),
      this.prisma.attendanceRecord.findMany({
        where: { schoolId, courseName: assignedClass, division, date },
        select: { studentId: true, status: true, comment: true },
      }),
    ]);
    const attendanceByStudent = new Map(records.map((record) => [record.studentId, record]));
    return {
      date,
      className: assignedClass,
      division,
      students: roster.map((student) => {
        const attendance = attendanceByStudent.get(student.id);
        return {
          ...student,
          status: (attendance?.status as AttendanceStatus | undefined) ?? null,
          comment: attendance?.comment ?? "",
        };
      }),
    };
  }

  async getMonthlyReport(month: string, className: string, division: string, teacher: AuthIdentity) {
    if (typeof month !== "string" || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
      throw new BadRequestException("Choose a valid attendance month");
    }
    const scope = this.requireTeacherScope(teacher);
    if (className !== scope.assignedClass || division !== scope.division) {
      throw new ForbiddenException("Monthly reports are only available for your assigned class");
    }
    return this.monthlyReportForClass(month, scope);
  }

  /** A school administrator's monthly report for any class. */
  async getAdminMonthlyReport(month: string, schoolId: string | undefined, className: unknown, division: unknown) {
    if (typeof month !== "string" || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
      throw new BadRequestException("Choose a valid attendance month");
    }
    return this.monthlyReportForClass(month, this.requireAdminScope(schoolId, className, division));
  }

  private async monthlyReportForClass(month: string, scope: ClassScope) {
    const [roster, monthRecords] = await Promise.all([
      this.studentsService.findClassRoster(scope.schoolId, scope.assignedClass, scope.division),
      this.prisma.attendanceRecord.findMany({
        where: { schoolId: scope.schoolId, courseName: scope.assignedClass, division: scope.division, date: { startsWith: `${month}-` } },
        select: { studentId: true, date: true, status: true },
        orderBy: { date: "asc" },
      }),
    ]);
    const dates = [...new Set(monthRecords.map((record) => record.date))];
    const attendanceByStudent = new Map<string, Record<string, AttendanceStatus>>();
    for (const record of monthRecords) {
      const studentAttendance = attendanceByStudent.get(record.studentId) ?? {};
      studentAttendance[record.date] = record.status as AttendanceStatus;
      attendanceByStudent.set(record.studentId, studentAttendance);
    }

    return {
      month,
      className: scope.assignedClass,
      division: scope.division,
      dates,
      students: roster.map((student) => ({
        ...student,
        attendance: attendanceByStudent.get(student.id) ?? {},
      })),
    };
  }

  async findForStudent(studentId: string, schoolId: string) {
    const records = await this.prisma.attendanceRecord.findMany({
      where: { schoolId, studentId },
      select: { date: true, courseName: true, division: true, status: true, comment: true },
      orderBy: { date: "asc" },
    });
    return records.map((record) => ({
      date: record.date,
      className: record.courseName,
      division: record.division,
      status: record.status as AttendanceStatus,
      comment: record.comment,
    }));
  }

  /** Number of marks per day and status up to `toDate` (dashboard charts), counted by the database. */
  async countByDateAndStatus(schoolId: string | undefined, toDate: string) {
    const groups = await this.prisma.attendanceRecord.groupBy({
      by: ["date", "status"],
      where: { schoolId, date: { lte: toDate } },
      _count: { _all: true },
    });
    return groups.map((group) => ({ date: group.date, status: group.status as AttendanceStatus, count: group._count._all }));
  }

  /** The most recent day (up to `toDate`) on which any attendance was marked. */
  async latestDate(schoolId: string | undefined, toDate: string) {
    const result = await this.prisma.attendanceRecord.aggregate({ where: { schoolId, date: { lte: toDate } }, _max: { date: true } });
    return result._max.date ?? null;
  }

  /** Attendance status of the given students on one day. */
  async statusesOn(schoolId: string | undefined, date: string, studentIds: string[]) {
    if (!studentIds.length) return new Map<string, AttendanceStatus>();
    const records = await this.prisma.attendanceRecord.findMany({
      where: { schoolId, date, studentId: { in: studentIds } },
      select: { studentId: true, status: true },
    });
    return new Map(records.map((record) => [record.studentId, record.status as AttendanceStatus]));
  }

  async saveForTeacher(input: AttendanceBatchInput, teacher: AuthIdentity) {
    const scope = this.requireTeacherScope(teacher);
    return this.saveForClass(input, scope, scope.teacherId);
  }

  /** A school administrator correcting any class's register; saved as marked by "admin:<email>". */
  async saveForAdmin(input: AttendanceBatchInput & { className?: unknown; division?: unknown }, admin: AuthIdentity) {
    if (!input || typeof input !== "object" || Array.isArray(input)) {
      throw new BadRequestException("Attendance details are required");
    }
    const scope = this.requireAdminScope(admin.schoolId, input.className, input.division);
    return this.saveForClass(input, scope, `admin:${admin.email}`);
  }

  private async saveForClass(input: AttendanceBatchInput, { schoolId, assignedClass, division }: ClassScope, teacherId: string) {
    if (!input || typeof input !== "object" || Array.isArray(input)) {
      throw new BadRequestException("Attendance details are required");
    }
    this.validateDate(input.date);
    if (input.date > todayIso()) throw new BadRequestException("Attendance can't be marked for a future date");
    const roster = await this.studentsService.findClassRoster(schoolId, assignedClass, division);
    if (!Array.isArray(input.records)) throw new BadRequestException("Attendance records are required");
    if (input.records.length !== roster.length) {
      throw new BadRequestException("Mark attendance for every student in this class before saving");
    }

    const rosterIds = new Set(roster.map((student) => student.id));
    const seenIds = new Set<string>();
    for (const mark of input.records) {
      if (!mark || typeof mark.studentId !== "string" || !rosterIds.has(mark.studentId)) {
        throw new BadRequestException("Attendance includes a student outside your assigned class");
      }
      if (seenIds.has(mark.studentId)) throw new BadRequestException("A student can only be marked once");
      seenIds.add(mark.studentId);
      if (!statuses.includes(mark.status)) throw new BadRequestException("Choose Present, Absent, Sick Leave, or Leave for each student");
      if (mark.comment !== undefined && (typeof mark.comment !== "string" || mark.comment.trim().length > 500)) {
        throw new BadRequestException("Leave comments must be 500 characters or fewer");
      }
    }

    const updatedAt = new Date();
    const rows = input.records.map((mark) => ({
      id: randomUUID(),
      schoolId,
      teacherId,
      studentId: mark.studentId,
      courseName: assignedClass,
      division,
      date: input.date,
      status: mark.status,
      comment: mark.status === "Sick Leave" || mark.status === "Leave" ? mark.comment?.trim() ?? "" : "",
      updatedAt,
    }));

    // Saving replaces the whole class register for that day, all or nothing.
    await this.prisma.$transaction([
      this.prisma.attendanceRecord.deleteMany({ where: { schoolId, courseName: assignedClass, division, date: input.date } }),
      this.prisma.attendanceRecord.createMany({ data: rows }),
    ]);

    return { date: input.date, className: assignedClass, division, marked: rows.length, updatedAt: updatedAt.toISOString() };
  }

  private requireAdminScope(schoolId: string | undefined, className: unknown, division: unknown): ClassScope {
    if (!schoolId) throw new BadRequestException("Sign in with a school administrator account to manage attendance");
    if (typeof className !== "string" || !className.trim() || className.length > 120) {
      throw new BadRequestException("Choose a class");
    }
    if (typeof division !== "string" || !division.trim() || division.length > 40) {
      throw new BadRequestException("Choose a division");
    }
    return { schoolId, assignedClass: className, division };
  }

  private requireTeacherScope(teacher: AuthIdentity) {
    if (!teacher.schoolId || !teacher.teacherId || !teacher.assignedClass || !teacher.division || teacher.role !== "teacher") {
      throw new BadRequestException("A class teacher account is required to manage attendance");
    }
    return {
      schoolId: teacher.schoolId,
      teacherId: teacher.teacherId,
      assignedClass: teacher.assignedClass,
      division: teacher.division,
    };
  }

  private validateDate(date: string) {
    if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      throw new BadRequestException("Enter a valid attendance date");
    }
    const parsedDate = new Date(`${date}T00:00:00Z`);
    if (Number.isNaN(parsedDate.getTime()) || parsedDate.toISOString().slice(0, 10) !== date) {
      throw new BadRequestException("Enter a valid attendance date");
    }
  }
}
