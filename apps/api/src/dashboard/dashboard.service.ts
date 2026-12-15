import { Injectable } from "@nestjs/common";
import { AcademicsService } from "../academics/academics.service";
import { AttendanceService, AttendanceStatus } from "../attendance/attendance.service";
import { FeesService } from "../fees/fees.service";
import { PageQuery, StudentsService } from "../students/students.service";
import { TeachersService } from "../teachers/teachers.service";

type Activity = {
  title: string;
  detail: string;
  date: string;
  tone: "blue" | "green" | "orange" | "violet";
};

const UNASSIGNED = "Unassigned";

function dateKey(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function relativeDate(value: string, today: string) {
  const valueDate = new Date(`${value}T00:00:00`);
  const todayDate = new Date(`${today}T00:00:00`);
  const dayDifference = Math.round((valueDate.getTime() - todayDate.getTime()) / 86_400_000);
  if (dayDifference === 0) return "Today";
  if (dayDifference === -1) return "Yesterday";
  if (dayDifference < 0) return `${Math.abs(dayDifference)} days ago`;
  if (dayDifference === 1) return "Tomorrow";
  return `In ${dayDifference} days`;
}

function formatCurrency(value: number) {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 2,
  }).format(value);
}

@Injectable()
export class DashboardService {
  constructor(
    private readonly academicsService: AcademicsService,
    private readonly attendanceService: AttendanceService,
    private readonly feesService: FeesService,
    private readonly studentsService: StudentsService,
    private readonly teachersService: TeachersService,
  ) {}

  async getOverview(schoolId?: string, now = new Date()) {
    const today = dateKey(now);
    const month = today.slice(0, 7);
    const recentStart = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 30);
    const recentStartKey = dateKey(recentStart);
    const [totalStudents, studentsByCourse, feeSummary, attendanceCounts] = await Promise.all([
      this.studentsService.count(schoolId),
      this.studentsService.countByCourse(schoolId),
      this.feesService.getDashboardSummary(schoolId, { month, fromDate: recentStartKey, toDate: today, recentLimit: 5 }),
      this.attendanceService.countByDateAndStatus(schoolId, today),
    ]);
    const teachers = this.teachersService.findAll(schoolId);
    const attendanceByDate = new Map<string, { present: number; absent: number; marked: number }>();
    for (const { date, status, count } of attendanceCounts) {
      const day = attendanceByDate.get(date) ?? { present: 0, absent: 0, marked: 0 };
      if (status === "Present") day.present += count;
      if (status === "Absent") day.absent += count;
      day.marked += count;
      attendanceByDate.set(date, day);
    }

    const attendanceTrend = [...attendanceByDate.entries()]
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([date, { present, absent, marked }]) => {
        const dateValue = new Date(`${date}T12:00:00`);
        return {
          date,
          day: dateValue.toLocaleDateString("en-IN", { weekday: "short" }),
          present: marked ? Math.round((present / marked) * 100) : 0,
          absent: marked ? Math.round((absent / marked) * 100) : 0,
          presentCount: present,
          absentCount: absent,
          marked,
        };
      });

    const latestAttendanceDate = [...attendanceByDate.keys()].sort().at(-1) ?? null;
    const latestAttendance = latestAttendanceDate ? attendanceByDate.get(latestAttendanceDate) : undefined;
    const presentCount = latestAttendance?.present ?? 0;
    const attendanceRate = latestAttendance?.marked
      ? Math.round((presentCount / latestAttendance.marked) * 100)
      : 0;

    const enrollmentByName = new Map<string, number>();
    for (const { course, count } of studentsByCourse) {
      const courseName = course.trim() || UNASSIGNED;
      enrollmentByName.set(courseName, (enrollmentByName.get(courseName) ?? 0) + count);
    }
    const enrollment = [...enrollmentByName.entries()]
      .map(([name, value]) => ({ name, value }))
      .sort((left, right) => right.value - left.value || left.name.localeCompare(right.name));

    const collectedThisMonth = feeSummary.collected;

    const activities: Activity[] = feeSummary.recentPayments.map((payment) => ({
      title: "Fee payment received",
      detail: `${formatCurrency(payment.amount)} received from ${payment.studentName ?? "a student"}`,
      date: payment.paidAt.slice(0, 10),
      tone: "green" as const,
    }));

    for (const [date, { present, absent, marked }] of attendanceByDate) {
      if (date < recentStartKey) continue;
      activities.push({
        title: "Attendance recorded",
        detail: `${present} present · ${absent} absent · ${marked} marked`,
        date,
        tone: "blue",
      });
    }

    const upcomingLimit = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 30);
    const upcomingLimitKey = dateKey(upcomingLimit);
    const exams = this.academicsService.findAll(schoolId).exams;
    for (const exam of exams) {
      if (exam.examDate < today || exam.examDate > upcomingLimitKey) continue;
      activities.push({
        title: "Upcoming examination",
        detail: `${exam.title} · ${exam.courseName}${exam.division ? `-${exam.division}` : ""}`,
        date: exam.examDate,
        tone: "violet",
      });
    }

    activities.sort((left, right) => {
      const leftUpcoming = left.date > today;
      const rightUpcoming = right.date > today;
      if (leftUpcoming !== rightUpcoming) return leftUpcoming ? 1 : -1;
      return leftUpcoming
        ? left.date.localeCompare(right.date)
        : right.date.localeCompare(left.date);
    });

    return {
      stats: {
        totalStudents,
        totalTeachers: teachers.length,
        studentsPresent: presentCount,
        attendanceRate,
        attendanceDate: latestAttendanceDate,
        feeCollected: collectedThisMonth,
        feeCollectedMonth: month,
      },
      /** Class names for the roster filter; the roster itself is paged via getAttendanceStudents. */
      attendanceClasses: [...enrollmentByName.keys()].sort((left, right) => left.localeCompare(right)),
      attendance: attendanceTrend,
      enrollment,
      activities: activities.slice(0, 5).map((activity) => ({
        ...activity,
        time: relativeDate(activity.date, today),
      })),
      updatedAt: now.toISOString(),
    };
  }

  /**
   * One page of the dashboard attendance roster: students ordered by class, division and name,
   * each with their status on the most recent day attendance was marked.
   * course "Unassigned" selects students with no class.
   */
  async getAttendanceStudents(schoolId: string | undefined, query: PageQuery & { course?: string }, now = new Date()) {
    const course = query.course === undefined ? undefined : query.course === UNASSIGNED ? "" : query.course;
    const page = await this.studentsService.findSummaryPage(schoolId, { page: query.page, pageSize: query.pageSize, course });
    const latestAttendanceDate = await this.attendanceService.latestDate(schoolId, dateKey(now));
    const statusByStudent = latestAttendanceDate
      ? await this.attendanceService.statusesOn(schoolId, latestAttendanceDate, page.items.map((student) => student.id))
      : new Map<string, AttendanceStatus>();
    return {
      ...page,
      attendanceDate: latestAttendanceDate,
      items: page.items.map((student) => ({
        id: student.id,
        name: student.name,
        admissionNo: student.admissionNo,
        course: student.course.trim() || UNASSIGNED,
        division: student.division.trim(),
        status: statusByStudent.get(student.id) ?? null,
      })),
    };
  }
}
