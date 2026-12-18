import { Controller, ForbiddenException, Get, NotFoundException, Query, Req, UseGuards } from "@nestjs/common";
import { AcademicsService } from "../academics/academics.service";
import { AttendanceService } from "../attendance/attendance.service";
import { AuthenticatedRequest } from "../auth/auth.guard";
import { FeesService } from "../fees/fees.service";
import { PortalAccountsService } from "../portal-accounts/portal-accounts.service";
import { StudentsService } from "../students/students.service";
import { PortalGuard } from "./portal.guard";

@Controller("portal")
@UseGuards(PortalGuard)
export class PortalDataController {
  constructor(
    private readonly portalAccountsService: PortalAccountsService,
    private readonly studentsService: StudentsService,
    private readonly attendanceService: AttendanceService,
    private readonly feesService: FeesService,
    private readonly academicsService: AcademicsService,
  ) {}

  @Get("dashboard")
  async getDashboard(
    @Req() request: AuthenticatedRequest,
    @Query("studentId") requestedStudentId?: string,
    @Query("children") childrenParam?: string,
  ) {
    const user = request.user;
    const schoolId = user.schoolId!;
    if (user.role === "student") {
      if (requestedStudentId && requestedStudentId !== user.studentId) {
        throw new ForbiddenException("Students can only view their own records");
      }
      return {
        role: "student",
        student: await this.getStudentDashboard(user.studentId!, schoolId),
      };
    }

    if (user.role !== "parent" || !user.portalAccountId) {
      throw new ForbiddenException("A student or parent portal account is required");
    }
    const linkedStudentIds = await this.portalAccountsService.getParentStudentIds(schoolId, user.portalAccountId);
    // ?children=0 when switching child: the page already has the list (with photos), so only the chosen child is loaded.
    if (childrenParam === "0" && requestedStudentId) {
      if (!linkedStudentIds.includes(requestedStudentId)) {
        throw new ForbiddenException("This student is not linked to your parent portal account");
      }
      return { role: "parent", selectedStudent: await this.getStudentDashboard(requestedStudentId, schoolId) };
    }
    const children = (await Promise.all(linkedStudentIds
      .map((studentId) => this.studentsService.findById(studentId, schoolId))))
      .filter((student): student is NonNullable<typeof student> => Boolean(student))
      .map((student) => ({
        id: student.id,
        name: student.name,
        admissionNo: student.admissionNo,
        course: student.course,
        division: student.division,
        photoDataUrl: student.photoDataUrl,
      }));
    if (!children.length) return { role: "parent", children: [], selectedStudent: null };
    const selectedStudentId = requestedStudentId ?? children[0].id;
    if (!linkedStudentIds.includes(selectedStudentId) || !children.some((child) => child.id === selectedStudentId)) {
      throw new ForbiddenException("This student is not linked to your parent portal account");
    }
    return {
      role: "parent",
      children,
      selectedStudent: await this.getStudentDashboard(selectedStudentId, schoolId),
    };
  }

  private async getStudentDashboard(studentId: string, schoolId: string) {
    const student = await this.studentsService.findById(studentId, schoolId);
    if (!student) throw new NotFoundException("Student record is no longer available");
    const attendance = await this.attendanceService.findForStudent(studentId, schoolId);
    const presentCount = attendance.filter((record) => record.status === "Present").length;
    const daysCounted = attendance.filter((record) => record.status === "Present" || record.status === "Absent").length;
    const attendanceSummary = {
      totalMarked: attendance.length,
      daysCounted,
      present: presentCount,
      absent: attendance.filter((record) => record.status === "Absent").length,
      sickLeave: attendance.filter((record) => record.status === "Sick Leave").length,
      leave: attendance.filter((record) => record.status === "Leave").length,
      percentage: daysCounted ? Math.round((presentCount / daysCounted) * 1000) / 10 : null,
    };
    const fees = await this.feesService.findForStudent(studentId, schoolId);
    const academics = this.academicsService.findAll(schoolId);
    const subjectsById = new Map(academics.subjects.map((subject) => [subject.id, subject]));
    const exams = academics.exams
      .filter((exam) => exam.courseName === student.course && exam.division === student.division)
      .map((exam) => ({ ...exam, subjectName: subjectsById.get(exam.subjectId)?.name ?? "Subject not set" }))
      .sort((left, right) => left.examDate.localeCompare(right.examDate));
    const activeYear = academics.years.find((year) => year.active);
    const pendingFees = fees.reduce((total, fee) => total + fee.balance, 0);

    return {
      profile: {
        id: student.id,
        name: student.name,
        admissionNo: student.admissionNo,
        firstName: student.firstName,
        middleName: student.middleName,
        lastName: student.lastName,
        dateOfBirth: student.dateOfBirth,
        course: student.course,
        division: student.division,
        academicYear: activeYear?.name ?? "",
        photoDataUrl: student.photoDataUrl,
      },
      attendanceSummary,
      attendance,
      fees,
      pendingFees,
      exams,
    };
  }
}
