import { BadRequestException, Injectable, NotFoundException, OnModuleInit } from "@nestjs/common";
import { Prisma, Student as StudentRow } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { listUsages, plural, RecordLinks } from "../common/record-links";
import { CoursesService } from "../courses/courses.service";
import { PrismaService } from "../prisma/prisma.service";

/** Today's date (YYYY-MM-DD) on the server's clock. */
export function todayIso() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

/** True for a real calendar date written YYYY-MM-DD. */
export function isIsoDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export type StudentDetails = {
  firstName: string;
  middleName: string;
  lastName: string;
  dateOfBirth: string;
  motherName: string;
  fatherName: string;
  portalGuardianName: string;
  guardianPhone: string;
  guardianIsOther: boolean;
  guardianName: string;
  addressLine1: string;
  addressLine2: string;
  country: string;
  state: string;
  city: string;
  pinCode: string;
  course: string;
  division: string;
  lastCompletedCourse: string;
  lastSchoolName: string;
  lastSchoolAddress: string;
  syllabus: string;
  phone: string;
  emergencyPhone: string;
  bloodGroup: string;
  hasDisability: boolean;
  disabilityDetails: string;
  photoDataUrl: string;
};

export type StudentInput = Partial<StudentDetails> & {
  name: string;
  admissionNo: string;
  status?: string;
};

export type Student = StudentDetails & {
  id: string;
  schoolId?: string;
  name: string;
  admissionNo: string;
  status: "Active" | "Pending";
  updated: string;
};

/** A student without the (potentially multi-megabyte) photo, for internal lookups. */
export type StudentWithoutPhoto = Omit<Student, "photoDataUrl">;

export type StudentSummary = Pick<Student, "id" | "name" | "admissionNo" | "course" | "division" | "status">;

export type PageQuery = { page: number; pageSize: number };

export type Page<T> = { items: T[]; total: number; page: number; pageSize: number };

export const DEFAULT_PAGE_SIZE = 25;

/** New or changed photos must be at most this size as a data URL (~225 KB image). The web form shrinks photos to ~20–60 KB. */
export const MAX_NEW_PHOTO_BYTES = 300_000;
export const MAX_PAGE_SIZE = 100;

/** Reads ?page= and ?pageSize= query values, falling back to page 1 and the default size. */
export function parsePageQuery(page?: string, pageSize?: string): PageQuery {
  const pageNumber = Number.parseInt(page ?? "", 10);
  const size = Number.parseInt(pageSize ?? "", 10);
  return {
    page: Number.isFinite(pageNumber) && pageNumber >= 1 ? Math.min(pageNumber, 1_000_000) : 1,
    pageSize: Number.isFinite(size) && size >= 1 ? Math.min(size, MAX_PAGE_SIZE) : DEFAULT_PAGE_SIZE,
  };
}

const STRING_FIELDS = [
  "firstName", "middleName", "lastName", "dateOfBirth", "motherName", "fatherName",
  "portalGuardianName", "guardianPhone", "guardianName", "addressLine1", "addressLine2",
  "country", "state", "city", "pinCode", "course", "division", "lastCompletedCourse",
  "lastSchoolName", "lastSchoolAddress", "syllabus", "phone", "emergencyPhone",
  "bloodGroup", "disabilityDetails", "photoDataUrl",
] as const satisfies readonly (keyof StudentDetails)[];

const BOOLEAN_FIELDS = ["guardianIsOther", "hasDisability"] as const satisfies readonly (keyof StudentDetails)[];

const SUMMARY_SELECT = {
  id: true,
  name: true,
  admissionNo: true,
  course: true,
  division: true,
  status: true,
} satisfies Prisma.StudentSelect;

const NEWEST_FIRST = [{ createdAt: "desc" }, { id: "asc" }] satisfies Prisma.StudentOrderByWithRelationInput[];

function admissionKey(admissionNo: string) {
  return admissionNo.trim().toLowerCase();
}

function toStudent(row: StudentRow): Student;
function toStudent(row: Omit<StudentRow, "photoDataUrl">): StudentWithoutPhoto;
function toStudent(row: StudentRow | Omit<StudentRow, "photoDataUrl">): Student | StudentWithoutPhoto {
  const { schoolId, admissionNoKey: _key, createdAt: _created, updatedAt, status, ...rest } = row;
  return {
    ...rest,
    ...(schoolId === null ? {} : { schoolId }),
    status: status === "Pending" ? "Pending" : "Active",
    updated: updatedAt.toISOString().slice(0, 10),
  };
}

function isUniqueViolation(error: unknown) {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}

@Injectable()
export class StudentsService implements OnModuleInit {
  /** Library loans, bus seats and other records kept outside the database, registered by their modules. */
  readonly links = new RecordLinks<{ schoolId: string; studentId: string }>();

  constructor(private readonly prisma: PrismaService, private readonly coursesService: CoursesService) {}

  onModuleInit() {
    this.coursesService.links.register({
      describe: (count) => plural(count, "student"),
      count: ({ schoolId, courseName, division }) => this.prisma.student.count({
        where: { schoolId, course: courseName, ...(division !== undefined ? { division } : {}) },
      }),
    });
    this.coursesService.registerRenamer("students", async (schoolId, from, to) => {
      await this.prisma.$transaction([
        this.prisma.student.updateMany({ where: { schoolId, course: from }, data: { course: to } }),
        this.prisma.attendanceRecord.updateMany({ where: { schoolId, courseName: from }, data: { courseName: to } }),
      ]);
    });
  }

  /** Every student of a school without photos (used by student pickers on other pages). Prefer findPage for lists. */
  async findAll(schoolId?: string): Promise<StudentWithoutPhoto[]> {
    const rows = await this.prisma.student.findMany({ where: { schoolId }, omit: { photoDataUrl: true }, orderBy: NEWEST_FIRST });
    return rows.map((row) => toStudent(row));
  }

  /** One page of the admin student list, newest first, optionally filtered by name / admission no. / class. */
  async findPage(schoolId: string | undefined, query: PageQuery & { search?: string }): Promise<Page<StudentWithoutPhoto>> {
    const search = query.search?.trim().slice(0, 100);
    const where: Prisma.StudentWhereInput = {
      schoolId,
      ...(search ? {
        OR: [
          { name: { contains: search, mode: "insensitive" } },
          { admissionNo: { contains: search, mode: "insensitive" } },
          { course: { contains: search, mode: "insensitive" } },
          { id: { contains: search, mode: "insensitive" } },
        ],
      } : {}),
    };
    const [total, rows] = await this.prisma.$transaction([
      this.prisma.student.count({ where }),
      this.prisma.student.findMany({
        where,
        omit: { photoDataUrl: true },
        orderBy: NEWEST_FIRST,
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
    ]);
    return { items: rows.map((row) => toStudent(row)), total, page: query.page, pageSize: query.pageSize };
  }

  /** One page of students ordered by class, division and name (dashboard roster). course "" means unassigned. */
  async findSummaryPage(schoolId: string | undefined, query: PageQuery & { course?: string }): Promise<Page<StudentSummary>> {
    const where: Prisma.StudentWhereInput = { schoolId, ...(query.course !== undefined ? { course: query.course } : {}) };
    const [total, rows] = await this.prisma.$transaction([
      this.prisma.student.count({ where }),
      this.prisma.student.findMany({
        where,
        select: SUMMARY_SELECT,
        orderBy: [{ course: "asc" }, { division: "asc" }, { name: "asc" }, { id: "asc" }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
    ]);
    return {
      items: rows.map((row) => ({ ...row, status: row.status === "Pending" ? "Pending" : "Active" })),
      total,
      page: query.page,
      pageSize: query.pageSize,
    };
  }

  async count(schoolId?: string) {
    return this.prisma.student.count({ where: { schoolId } });
  }

  /** Number of students per class, largest first. Unassigned students are reported under course "". */
  async countByCourse(schoolId?: string): Promise<Array<{ course: string; count: number }>> {
    const groups = await this.prisma.student.groupBy({ by: ["course"], where: { schoolId }, _count: { _all: true } });
    return groups
      .map((group) => ({ course: group.course, count: group._count._all }))
      .sort((left, right) => right.count - left.count || left.course.localeCompare(right.course));
  }

  /** One page of a school's students not in `excludeIds` (e.g. students without a portal login), by name. */
  async findPageExcluding(schoolId: string | undefined, excludeIds: string[], query: PageQuery & { search?: string }): Promise<Page<StudentSummary>> {
    const search = query.search?.trim().slice(0, 100);
    const where: Prisma.StudentWhereInput = {
      schoolId,
      id: { notIn: excludeIds },
      ...(search ? { OR: [
        { name: { contains: search, mode: "insensitive" } },
        { admissionNo: { contains: search, mode: "insensitive" } },
      ] } : {}),
    };
    const [total, rows] = await this.prisma.$transaction([
      this.prisma.student.count({ where }),
      this.prisma.student.findMany({
        where,
        select: { id: true, name: true, admissionNo: true, course: true, division: true, status: true },
        orderBy: [{ name: "asc" }, { id: "asc" }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
    ]);
    return { items: rows.map((row) => ({ ...row, status: row.status === "Pending" ? "Pending" : "Active" })), total, page: query.page, pageSize: query.pageSize };
  }

  /** IDs of a school's students matching a name / admission-number search and/or a class and division. */
  async findIdsMatching(schoolId: string | undefined, filter: { search?: string; course?: string; division?: string }) {
    const search = filter.search?.trim().slice(0, 100);
    const rows = await this.prisma.student.findMany({
      where: {
        schoolId,
        ...(filter.course !== undefined ? { course: filter.course } : {}),
        ...(filter.division !== undefined ? { division: filter.division } : {}),
        ...(search ? {
          OR: [
            { name: { contains: search, mode: "insensitive" } },
            { admissionNo: { contains: search, mode: "insensitive" } },
          ],
        } : {}),
      },
      select: { id: true },
    });
    return rows.map((row) => row.id);
  }

  async findSummariesByIds(ids: string[], schoolId?: string): Promise<StudentSummary[]> {
    if (!ids.length) return [];
    const rows = await this.prisma.student.findMany({ where: { id: { in: ids }, schoolId }, select: SUMMARY_SELECT });
    return rows.map((row) => ({ ...row, status: row.status === "Pending" ? "Pending" : "Active" }));
  }

  async findClassRoster(schoolId: string, courseName: string, division: string) {
    return this.prisma.student.findMany({
      where: { schoolId, status: "Active", course: courseName, division },
      select: { id: true, name: true, admissionNo: true },
      orderBy: NEWEST_FIRST,
    });
  }

  async findById(id: string, schoolId?: string): Promise<Student | undefined> {
    const row = await this.prisma.student.findFirst({ where: { id, schoolId } });
    return row ? toStudent(row) : undefined;
  }

  async findActiveById(id: string, schoolId?: string): Promise<StudentWithoutPhoto | undefined> {
    if (typeof id !== "string") return undefined;
    const row = await this.prisma.student.findFirst({ where: { id, schoolId, status: "Active" }, omit: { photoDataUrl: true } });
    return row ? toStudent(row) : undefined;
  }

  async exists(id: string, schoolId?: string) {
    if (typeof id !== "string") return false;
    return (await this.prisma.student.count({ where: { id, schoolId } })) > 0;
  }

  async create(input: StudentInput, schoolId?: string): Promise<Student> {
    this.validateInput(input);
    this.requirePortalGuardian(input);
    this.assertPhotoSize(input.photoDataUrl);
    const details = this.pickDetails(input);
    Object.assign(details, this.resolveClass(schoolId, input.course ?? "", input.division));
    const admissionNo = input.admissionNo.trim();
    await this.assertAdmissionNoAvailable(admissionNo, schoolId);
    try {
      const row = await this.prisma.student.create({
        data: {
          ...details,
          id: `STU-${randomUUID().slice(0, 8).toUpperCase()}`,
          schoolId: schoolId ?? null,
          name: input.name.trim(),
          admissionNo,
          admissionNoKey: admissionKey(admissionNo),
          portalGuardianName: input.portalGuardianName!.trim(),
          guardianPhone: input.guardianPhone!.trim(),
          status: input.status === "Pending" ? "Pending" : "Active",
        },
      });
      return toStudent(row);
    } catch (error) {
      if (isUniqueViolation(error)) throw new BadRequestException("Admission number already exists");
      throw error;
    }
  }

  async update(id: string, input: StudentInput, schoolId?: string): Promise<Student> {
    this.validateInput(input);
    const current = await this.prisma.student.findFirst({ where: { id, schoolId }, select: { id: true, schoolId: true, course: true, division: true } });
    if (!current) throw new NotFoundException("Student not found");
    if (input.photoDataUrl && Buffer.byteLength(input.photoDataUrl, "utf8") > MAX_NEW_PHOTO_BYTES) {
      // Large photos saved before resizing was added may still be sent back unchanged when other fields are edited.
      const stored = await this.prisma.student.findUnique({ where: { id: current.id }, select: { photoDataUrl: true } });
      if (stored?.photoDataUrl !== input.photoDataUrl) this.assertPhotoSize(input.photoDataUrl);
    }
    const admissionNo = input.admissionNo.trim();
    await this.assertAdmissionNoAvailable(admissionNo, current.schoolId ?? undefined, id);
    const details = this.pickDetails(input);
    if (input.course !== undefined || input.division !== undefined) {
      Object.assign(details, this.resolveClass(current.schoolId ?? undefined, input.course ?? current.course, input.division ?? current.division));
    }
    try {
      const row = await this.prisma.student.update({
        where: { id: current.id },
        data: {
          ...details,
          name: input.name.trim(),
          admissionNo,
          admissionNoKey: admissionKey(admissionNo),
          portalGuardianName: input.portalGuardianName?.trim(),
          guardianPhone: input.guardianPhone?.trim(),
          status: input.status === "Pending" ? "Pending" : "Active",
        },
      });
      return toStudent(row);
    } catch (error) {
      if (isUniqueViolation(error)) throw new BadRequestException("Admission number already exists");
      throw error;
    }
  }

  /**
   * Refuses to delete a student who still has fees, attendance, library loans or a bus seat, so those records are
   * never left pointing at nobody. Such a student should be set to Inactive instead.
   */
  async assertCanDelete(id: string, schoolId?: string) {
    const current = await this.prisma.student.findFirst({ where: { id, schoolId }, select: { id: true, name: true, schoolId: true } });
    if (!current) throw new NotFoundException("Student not found");
    const owner = current.schoolId ?? "";
    const [fees, attendance, others] = await Promise.all([
      this.prisma.fee.count({ where: { schoolId: current.schoolId, studentId: current.id } }),
      this.prisma.attendanceRecord.count({ where: { schoolId: owner, studentId: current.id } }),
      this.links.usages({ schoolId: owner, studentId: current.id }),
    ]);
    const usages = [
      ...(fees ? [plural(fees, "fee invoice")] : []),
      ...(attendance ? [plural(attendance, "attendance mark")] : []),
      ...others,
    ];
    if (usages.length) {
      throw new BadRequestException(`${current.name} has ${listUsages(usages)}, so the record can't be deleted. Set the status to Inactive instead.`);
    }
  }

  async remove(id: string, schoolId?: string): Promise<Student> {
    const current = await this.prisma.student.findFirst({ where: { id, schoolId }, select: { id: true } });
    if (!current) throw new NotFoundException("Student not found");
    try {
      return toStudent(await this.prisma.student.delete({ where: { id: current.id } }));
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025") {
        throw new NotFoundException("Student not found");
      }
      throw error;
    }
  }

  /** Copies only known detail fields from the request body, rejecting wrongly typed values. */
  private pickDetails(input: StudentInput): Partial<StudentDetails> {
    const details: Partial<StudentDetails> = {};
    for (const field of STRING_FIELDS) {
      const value = input[field];
      if (value === undefined) continue;
      if (typeof value !== "string") throw new BadRequestException(`${field} must be text`);
      details[field] = value;
    }
    for (const field of BOOLEAN_FIELDS) {
      const value = input[field];
      if (value === undefined) continue;
      if (typeof value !== "boolean") throw new BadRequestException(`${field} must be true or false`);
      details[field] = value;
    }
    return details;
  }

  private assertPhotoSize(photoDataUrl: string | undefined) {
    if (photoDataUrl && Buffer.byteLength(photoDataUrl, "utf8") > MAX_NEW_PHOTO_BYTES) {
      throw new BadRequestException("Student photo is too large. Upload it from the student form, which resizes it automatically (300 KB maximum).");
    }
  }

  private async assertAdmissionNoAvailable(admissionNo: string, schoolId: string | undefined, exceptId?: string) {
    const clash = await this.prisma.student.findFirst({
      where: {
        schoolId: schoolId ?? null,
        admissionNoKey: admissionKey(admissionNo),
        ...(exceptId ? { id: { not: exceptId } } : {}),
      },
      select: { id: true },
    });
    if (clash) throw new BadRequestException("Admission number already exists");
  }

  /** A class of the school and one of its divisions, in their stored spelling; "" for both when no class is chosen. */
  private resolveClass(schoolId: string | undefined, course: unknown, division: unknown) {
    if (typeof course !== "string" || !course.trim()) {
      if (typeof division === "string" && division.trim()) throw new BadRequestException("Select the class before the division");
      return { course: "", division: "" };
    }
    const resolved = this.coursesService.resolveClass(schoolId, course, division, "class / course");
    return { course: resolved.courseName, division: resolved.division };
  }

  private validateInput(input: StudentInput) {
    if (!input || typeof input !== "object") throw new BadRequestException("Student details are required");
    if (input.dateOfBirth !== undefined && input.dateOfBirth !== "") {
      if (typeof input.dateOfBirth !== "string" || !isIsoDate(input.dateOfBirth)) throw new BadRequestException("Date of birth must be a valid date");
      if (input.dateOfBirth > todayIso()) throw new BadRequestException("Date of birth can't be in the future");
      if (input.dateOfBirth < "1900-01-01") throw new BadRequestException("Date of birth must be after 1900");
    }
    if (typeof input.name !== "string" || !input.name.trim()) throw new BadRequestException("Student name is required");
    if (typeof input.admissionNo !== "string" || !input.admissionNo.trim()) throw new BadRequestException("Admission number is required");
    if (input.admissionNo.trim().length > 60) throw new BadRequestException("Admission number must be 60 characters or fewer");
    if (input.course !== undefined && (typeof input.course !== "string" || input.course.trim().length > 120)) {
      throw new BadRequestException("Class/Course must be 120 characters or fewer");
    }
    if (input.portalGuardianName !== undefined && (typeof input.portalGuardianName !== "string" || input.portalGuardianName.trim().length > 120)) {
      throw new BadRequestException("Primary portal parent or guardian name must be 120 characters or fewer");
    }
    if (input.guardianPhone !== undefined && (typeof input.guardianPhone !== "string" || input.guardianPhone.trim().length > 30)) {
      throw new BadRequestException("Guardian mobile number must be 30 characters or fewer");
    }
    if (input.division !== undefined && (typeof input.division !== "string" || input.division.trim().length > 120)) {
      throw new BadRequestException("Division must be 120 characters or fewer");
    }
    if (input.lastCompletedCourse !== undefined && (typeof input.lastCompletedCourse !== "string" || input.lastCompletedCourse.trim().length > 120)) {
      throw new BadRequestException("Last completed course must be 120 characters or fewer");
    }
    if (input.lastSchoolName !== undefined && (typeof input.lastSchoolName !== "string" || input.lastSchoolName.trim().length > 120)) {
      throw new BadRequestException("Last school name must be 120 characters or fewer");
    }
    if (input.lastSchoolAddress !== undefined && (typeof input.lastSchoolAddress !== "string" || input.lastSchoolAddress.trim().length > 240)) {
      throw new BadRequestException("Last school address must be 240 characters or fewer");
    }
    if (input.syllabus !== undefined && (typeof input.syllabus !== "string" || input.syllabus.trim().length > 120)) {
      throw new BadRequestException("Syllabus must be 120 characters or fewer");
    }
    if (input.photoDataUrl && !/^data:image\/(jpeg|png|webp);base64,/.test(input.photoDataUrl)) {
      throw new BadRequestException("Student photo must be a JPG, PNG, or WebP image");
    }
    if (input.photoDataUrl && Buffer.byteLength(input.photoDataUrl, "utf8") > 4_200_000) {
      throw new BadRequestException("Student photo must be 3 MB or smaller");
    }
  }

  private requirePortalGuardian(input: StudentInput) {
    if (typeof input.portalGuardianName !== "string" || !input.portalGuardianName.trim()) {
      throw new BadRequestException("Enter the primary portal parent or guardian name");
    }
    if (typeof input.guardianPhone !== "string" || !/^\+?[\d\s()-]{7,30}$/.test(input.guardianPhone.trim())) {
      throw new BadRequestException("Enter a valid primary guardian mobile number");
    }
  }
}
