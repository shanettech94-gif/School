import { BadRequestException, Injectable, NotFoundException, OnModuleInit } from "@nestjs/common";
import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";

export const courseSections = [
  "KG School",
  "Primary School",
  "Upper Primary",
  "High School",
  "Higher Secondary",
  "University",
  "Other",
] as const;

export type CourseSection = typeof courseSections[number];

export type CourseInput = {
  name: string;
  section?: CourseSection;
  duration: string;
  specialisation: string;
  divisions: string[];
};

export type Course = Omit<CourseInput, "section"> & {
  id: string;
  section: CourseSection;
  schoolId?: string;
  updated: string;
};

function isCourseSection(value: unknown): value is CourseSection {
  return typeof value === "string" && courseSections.some((section) => section === value);
}

function isCourse(value: unknown): value is Course {
  if (!value || typeof value !== "object") return false;
  const record = value as Record<string, unknown>;
  return typeof record.id === "string"
    && typeof record.name === "string"
    && (record.section === undefined || isCourseSection(record.section))
    && typeof record.duration === "string"
    && typeof record.specialisation === "string"
    && (record.divisions === undefined || (Array.isArray(record.divisions) && record.divisions.every((division) => typeof division === "string")))
    && typeof record.updated === "string"
    && (record.schoolId === undefined || typeof record.schoolId === "string");
}

@Injectable()
export class CoursesService implements OnModuleInit {
  private readonly dataDirectory = join(__dirname, "..", "..", "data");
  private readonly dataFile = join(this.dataDirectory, "courses.json");
  private courses: Course[] = [];
  private mutationQueue: Promise<void> = Promise.resolve();

  async onModuleInit() {
    await mkdir(this.dataDirectory, { recursive: true });
    try {
      const contents = await readFile(this.dataFile, "utf8");
      const parsed: unknown = JSON.parse(contents);
      if (!Array.isArray(parsed) || !parsed.every(isCourse)) {
        throw new Error(`Course data file has an invalid format: ${this.dataFile}`);
      }
      this.courses = parsed.map((course) => ({
        ...course,
        section: course.section ?? "Other",
        divisions: course.divisions ?? [],
      }));
    } catch (error) {
      if (error instanceof Error && "code" in error && error.code === "ENOENT") {
        this.courses = [];
        await this.writeStore([]);
        return;
      }
      throw error;
    }
  }

  findAll(schoolId?: string) {
    return this.courses
      .filter((course) => schoolId === undefined || course.schoolId === schoolId)
      .map((course) => ({ ...course }));
  }

  async create(input: CourseInput, schoolId?: string) {
    this.validateInput(input);
    return this.mutate((current) => {
      if (current.some((course) => course.schoolId === schoolId && course.name.toLowerCase() === input.name.trim().toLowerCase())) {
        throw new BadRequestException("A course with this name already exists");
      }
      const course: Course = {
        id: `CRS-${randomUUID().slice(0, 8).toUpperCase()}`,
        schoolId,
        name: input.name.trim(),
        section: input.section ?? "Other",
        duration: input.duration.trim(),
        specialisation: input.specialisation.trim(),
        divisions: this.normalizeDivisions(input.divisions),
        updated: new Date().toLocaleDateString(),
      };
      return { next: [course, ...current], result: course };
    });
  }

  async update(id: string, input: CourseInput, schoolId?: string) {
    this.validateInput(input);
    return this.mutate((current) => {
      const index = current.findIndex((course) => course.id === id && (schoolId === undefined || course.schoolId === schoolId));
      if (index === -1) throw new NotFoundException("Course not found");
      if (current.some((course) => course.schoolId === schoolId && course.id !== id && course.name.toLowerCase() === input.name.trim().toLowerCase())) {
        throw new BadRequestException("A course with this name already exists");
      }
      const course: Course = {
        ...current[index],
        name: input.name.trim(),
        section: input.section ?? "Other",
        duration: input.duration.trim(),
        specialisation: input.specialisation.trim(),
        divisions: this.normalizeDivisions(input.divisions),
        updated: new Date().toLocaleDateString(),
      };
      const next = [...current];
      next[index] = course;
      return { next, result: course };
    });
  }

  async remove(id: string, schoolId?: string) {
    return this.mutate((current) => {
      const index = current.findIndex((course) => course.id === id && (schoolId === undefined || course.schoolId === schoolId));
      if (index === -1) throw new NotFoundException("Course not found");
      const next = [...current];
      const [removed] = next.splice(index, 1);
      return { next, result: removed };
    });
  }

  private validateInput(input: CourseInput) {
    if (!input.name?.trim()) throw new BadRequestException("Course name is required");
    if (input.section !== undefined && !isCourseSection(input.section)) {
      throw new BadRequestException("Select a valid school section");
    }
    if (!input.duration?.trim()) throw new BadRequestException("Duration / hours of class is required");
    if (!input.specialisation?.trim()) throw new BadRequestException("Specialisation is required");
    if (input.name.trim().length > 120) throw new BadRequestException("Course name must be 120 characters or fewer");
    if (input.duration.trim().length > 120) throw new BadRequestException("Duration must be 120 characters or fewer");
    if (input.specialisation.trim().length > 120) throw new BadRequestException("Specialisation must be 120 characters or fewer");
    if (!Array.isArray(input.divisions) || !input.divisions.some((division) => typeof division === "string" && division.trim())) {
      throw new BadRequestException("Add at least one division to this class/course");
    }
    if (input.divisions.some((division) => typeof division !== "string" || division.trim().length > 40)) {
      throw new BadRequestException("Divisions must be a list of names, each 40 characters or fewer");
    }
  }

  private normalizeDivisions(divisions: string[]) {
    const seen = new Set<string>();
    return divisions.map((division) => division.trim()).filter((division) => {
      const key = division.toLowerCase();
      if (!division || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }

  private async mutate<T>(change: (current: Course[]) => { next: Course[]; result: T }): Promise<T> {
    let result!: T;
    const operation = this.mutationQueue.then(async () => {
      const { next, result: value } = change(this.courses);
      await this.writeStore(next);
      this.courses = next;
      result = value;
    });
    this.mutationQueue = operation.then(() => undefined, () => undefined);
    await operation;
    return result;
  }

  private async writeStore(courses: Course[]) {
    const temporaryFile = join(this.dataDirectory, `courses-${randomUUID()}.tmp`);
    await writeFile(temporaryFile, `${JSON.stringify(courses, null, 2)}\n`, { encoding: "utf8", flag: "wx" });
    await rename(temporaryFile, this.dataFile);
  }
}
