import { BadRequestException, Injectable, NotFoundException, OnModuleInit } from "@nestjs/common";
import { createHash, randomBytes, randomUUID, scryptSync, timingSafeEqual } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { plural } from "../common/record-links";
import { CoursesService } from "../courses/courses.service";

export type TeacherInput = {
  name: string;
  employeeId: string;
  subject: string;
  email: string;
  phone: string;
  qualification: string;
  joiningDate: string;
  isClassTeacher: boolean;
  assignedClass: string;
  division: string;
  password?: string;
  status?: string;
};

type Teacher = Omit<TeacherInput, "status" | "password"> & {
  id: string;
  schoolId?: string;
  passwordSalt?: string;
  passwordHash?: string;
  status: "Active" | "Pending";
  updated: string;
};

export type PublicTeacher = Omit<Teacher, "passwordSalt" | "passwordHash">;

/** Teachers sign in with their employee ID alone, so an ID can belong to only one teacher across all schools. */
const EMPLOYEE_ID_TAKEN = "This employee ID is already in use. Choose another (for example, add your school's initials, such as SJS-TCH-001).";

function isTeacher(value: unknown): value is Teacher {
  if (!value || typeof value !== "object") return false;
  const record = value as Record<string, unknown>;
  return typeof record.id === "string"
    && typeof record.name === "string"
    && typeof record.employeeId === "string"
    && typeof record.subject === "string"
    && typeof record.email === "string"
    && typeof record.phone === "string"
    && typeof record.qualification === "string"
    && typeof record.joiningDate === "string"
    && (record.isClassTeacher === undefined || typeof record.isClassTeacher === "boolean")
    && (record.assignedClass === undefined || typeof record.assignedClass === "string")
    && (record.division === undefined || typeof record.division === "string")
    && (record.passwordSalt === undefined || typeof record.passwordSalt === "string")
    && (record.passwordHash === undefined || typeof record.passwordHash === "string")
    && (record.status === "Active" || record.status === "Pending")
    && typeof record.updated === "string"
    && (record.schoolId === undefined || typeof record.schoolId === "string");
}

@Injectable()
export class TeachersService implements OnModuleInit {
  private readonly dataDirectory = join(__dirname, "..", "..", "data");
  private readonly dataFile = join(this.dataDirectory, "teachers.json");
  private teachers: Teacher[] = [];
  private mutationQueue: Promise<void> = Promise.resolve();

  constructor(private readonly coursesService: CoursesService) {}

  async onModuleInit() {
    this.coursesService.links.register({
      describe: (count) => plural(count, "class teacher"),
      count: ({ schoolId, courseName, division }) => this.teachers.filter((teacher) => teacher.schoolId === schoolId
        && teacher.isClassTeacher && teacher.assignedClass === courseName
        && (division === undefined || teacher.division === division)).length,
    });
    this.coursesService.registerRenamer("teachers", async (schoolId, from, to) => {
      if (!this.teachers.some((teacher) => teacher.schoolId === schoolId && teacher.assignedClass === from)) return;
      await this.mutate((current) => ({
        next: current.map((teacher) => teacher.schoolId === schoolId && teacher.assignedClass === from ? { ...teacher, assignedClass: to } : teacher),
        result: undefined,
      }));
    });
    await mkdir(this.dataDirectory, { recursive: true });
    try {
      const contents = await readFile(this.dataFile, "utf8");
      const parsed: unknown = JSON.parse(contents);
      if (!Array.isArray(parsed) || !parsed.every(isTeacher)) {
        throw new Error(`Teacher data file has an invalid format: ${this.dataFile}`);
      }
      this.teachers = parsed.map((teacher) => ({
        ...teacher,
        isClassTeacher: teacher.isClassTeacher ?? false,
        assignedClass: teacher.assignedClass ?? "",
        division: teacher.division ?? "",
      }));
    } catch (error) {
      if (error instanceof Error && "code" in error && error.code === "ENOENT") {
        this.teachers = [];
        await this.writeStore([]);
        return;
      }
      throw error;
    }
  }

  findAll(schoolId?: string) {
    return this.teachers
      .filter((teacher) => schoolId === undefined || teacher.schoolId === schoolId)
      .map((teacher) => this.toPublicTeacher(teacher));
  }

  async create(input: TeacherInput, schoolId?: string): Promise<PublicTeacher> {
    this.validateInput(input);
    this.resolveClass(input, schoolId);
    if (input.isClassTeacher && !input.password) {
      throw new BadRequestException("Set a password for the class teacher login");
    }
    return this.mutate((current) => {
      if (current.some((teacher) => teacher.employeeId.toLowerCase() === input.employeeId.trim().toLowerCase())) {
        throw new BadRequestException(EMPLOYEE_ID_TAKEN);
      }
      const { passwordSalt, passwordHash } = input.isClassTeacher ? this.hashPassword(input.password!) : {};
      const teacher: Teacher = {
        id: `TCH-${randomUUID().slice(0, 8).toUpperCase()}`,
        schoolId,
        name: input.name.trim(),
        employeeId: input.employeeId.trim(),
        subject: input.subject.trim(),
        email: input.email.trim(),
        phone: input.phone.trim(),
        qualification: input.qualification.trim(),
        joiningDate: input.joiningDate.trim(),
        isClassTeacher: input.isClassTeacher,
        assignedClass: input.isClassTeacher ? input.assignedClass.trim() : "",
        division: input.isClassTeacher ? input.division.trim() : "",
        ...(passwordSalt && passwordHash ? { passwordSalt, passwordHash } : {}),
        status: input.status === "Pending" ? "Pending" : "Active",
        updated: new Date().toISOString().slice(0, 10),
      };
      return { next: [teacher, ...current], result: this.toPublicTeacher(teacher) };
    });
  }

  async update(id: string, input: TeacherInput, schoolId?: string): Promise<PublicTeacher> {
    this.validateInput(input);
    this.resolveClass(input, schoolId);
    return this.mutate((current) => {
      const index = current.findIndex((teacher) => teacher.id === id && (schoolId === undefined || teacher.schoolId === schoolId));
      if (index === -1) throw new NotFoundException("Teacher not found");
      if (current.some((teacher) => teacher.id !== id && teacher.employeeId.toLowerCase() === input.employeeId.trim().toLowerCase())) {
        throw new BadRequestException(EMPLOYEE_ID_TAKEN);
      }
      if (input.isClassTeacher && !input.password && !current[index].passwordHash) {
        throw new BadRequestException("Set a password for the class teacher login");
      }
      const password = input.isClassTeacher && input.password ? this.hashPassword(input.password) : {};
      const teacher: Teacher = {
        ...current[index],
        name: input.name.trim(),
        employeeId: input.employeeId.trim(),
        subject: input.subject.trim(),
        email: input.email.trim(),
        phone: input.phone.trim(),
        qualification: input.qualification.trim(),
        joiningDate: input.joiningDate.trim(),
        isClassTeacher: input.isClassTeacher,
        assignedClass: input.isClassTeacher ? input.assignedClass.trim() : "",
        division: input.isClassTeacher ? input.division.trim() : "",
        ...password,
        ...(input.isClassTeacher ? {} : { passwordSalt: undefined, passwordHash: undefined }),
        status: input.status === "Pending" ? "Pending" : "Active",
        updated: new Date().toISOString().slice(0, 10),
      };
      const next = [...current];
      next[index] = teacher;
      return { next, result: this.toPublicTeacher(teacher) };
    });
  }

  /** The stored sign-in details of one teacher, for checking that a teacher session is still valid. */
  findSignInRecord(id: string) {
    const teacher = this.teachers.find((record) => record.id === id);
    if (!teacher) return undefined;
    return {
      schoolId: teacher.schoolId,
      status: teacher.status,
      isClassTeacher: teacher.isClassTeacher === true,
      assignedClass: teacher.assignedClass ?? "",
      division: teacher.division ?? "",
      passwordHash: teacher.passwordHash ? createHash("sha256").update(teacher.passwordHash).digest("base64url").slice(0, 22) : undefined,
    };
  }

  authenticate(employeeId: string, password: string) {
    const normalizedId = employeeId.trim().toLowerCase();
    if (password.length > 128) return null;
    for (const teacher of this.teachers) {
      if (
        teacher.employeeId.toLowerCase() !== normalizedId
        || !teacher.isClassTeacher
        || !teacher.schoolId
        || teacher.status !== "Active"
        || !teacher.passwordSalt
        || !teacher.passwordHash
      ) continue;
      const candidate = scryptSync(password, Buffer.from(teacher.passwordSalt, "base64url"), 64);
      const expected = Buffer.from(teacher.passwordHash, "base64url");
      if (candidate.length === expected.length && timingSafeEqual(candidate, expected)) {
        return this.toPublicTeacher(teacher);
      }
    }
    return null;
  }

  async remove(id: string, schoolId?: string) {
    return this.mutate((current) => {
      const index = current.findIndex((teacher) => teacher.id === id && (schoolId === undefined || teacher.schoolId === schoolId));
      if (index === -1) throw new NotFoundException("Teacher not found");
      const next = [...current];
      const [removed] = next.splice(index, 1);
      return { next, result: removed };
    });
  }

  /** A class teacher's class and division must be a real class of the school; stores them in their stored spelling. */
  private resolveClass(input: TeacherInput, schoolId?: string) {
    if (!input.isClassTeacher) return;
    const resolved = this.coursesService.resolveClass(schoolId, input.assignedClass, input.division, "class assigned to this class teacher");
    if (!resolved.division) throw new BadRequestException(`Add divisions to ${resolved.courseName} under Courses before assigning a class teacher`);
    input.assignedClass = resolved.courseName;
    input.division = resolved.division;
  }

  private validateInput(input: TeacherInput) {
    for (const [field, value] of Object.entries({
      "Teacher name": input.name,
      "Employee ID": input.employeeId,
      Subject: input.subject,
      Email: input.email,
      Phone: input.phone,
      Qualification: input.qualification,
    })) {
      if (typeof value !== "string" || !value.trim()) throw new BadRequestException(`${field} is required`);
      if (value.trim().length > 120) throw new BadRequestException(`${field} must be 120 characters or fewer`);
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.email.trim())) {
      throw new BadRequestException("Enter a valid email address");
    }
    if (typeof input.joiningDate !== "string" || (input.joiningDate && !/^\d{4}-\d{2}-\d{2}$/.test(input.joiningDate))) {
      throw new BadRequestException("Joining date must be a valid date");
    }
    if (typeof input.isClassTeacher !== "boolean") {
      throw new BadRequestException("Class teacher responsibility must be specified");
    }
    if (input.isClassTeacher) {
      if (typeof input.assignedClass !== "string" || !input.assignedClass.trim()) {
        throw new BadRequestException("Select the class assigned to this class teacher");
      }
      if (typeof input.division !== "string" || !input.division.trim()) {
        throw new BadRequestException("Enter the class division assigned to this class teacher");
      }
      if (input.assignedClass.trim().length > 120 || input.division.trim().length > 120) {
        throw new BadRequestException("Assigned class and division must be 120 characters or fewer");
      }
      if (input.password !== undefined && input.password !== "" && (typeof input.password !== "string" || input.password.length < 8 || input.password.length > 128)) {
        throw new BadRequestException("Teacher password must be between 8 and 128 characters");
      }
    } else if (input.password) {
      throw new BadRequestException("A login password can only be set for a class teacher");
    }
  }

  private hashPassword(password: string) {
    const salt = randomBytes(16);
    const hash = scryptSync(password, salt, 64);
    return { passwordSalt: salt.toString("base64url"), passwordHash: hash.toString("base64url") };
  }

  private toPublicTeacher(teacher: Teacher): PublicTeacher {
    const { passwordSalt: _passwordSalt, passwordHash: _passwordHash, ...publicTeacher } = teacher;
    return publicTeacher;
  }

  private async mutate<T>(change: (current: Teacher[]) => { next: Teacher[]; result: T }): Promise<T> {
    let result!: T;
    const operation = this.mutationQueue.then(async () => {
      const { next, result: value } = change(this.teachers);
      await this.writeStore(next);
      this.teachers = next;
      result = value;
    });
    this.mutationQueue = operation.then(() => undefined, () => undefined);
    await operation;
    return result;
  }

  private async writeStore(teachers: Teacher[]) {
    const temporaryFile = join(this.dataDirectory, `teachers-${randomUUID()}.tmp`);
    await writeFile(temporaryFile, `${JSON.stringify(teachers, null, 2)}\n`, { encoding: "utf8", flag: "wx" });
    await rename(temporaryFile, this.dataFile);
  }
}
