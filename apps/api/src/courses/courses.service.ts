import { BadRequestException, Injectable, NotFoundException, OnModuleInit } from "@nestjs/common";
import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { listUsages, RecordLinks } from "../common/record-links";

/** A class and, optionally, one of its divisions, as stored by the records that use it. */
export type CourseKey = { schoolId: string; courseName: string; division?: string };

/** Something that stores a course's name and can move its records to a new name. */
export type CourseRenamer = (schoolId: string, from: string, to: string) => Promise<void>;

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
  /** Students, teachers, timetable entries and so on, registered by their modules at start-up. */
  readonly links = new RecordLinks<CourseKey>();
  private readonly renamers: Array<{ name: string; rename: CourseRenamer }> = [];

  registerRenamer(name: string, rename: CourseRenamer) {
    this.renamers.push({ name, rename });
  }

  /**
   * The stored spelling of a class and division, or a 400 if the school has no such class or the class has no such
   * division. Matching ignores case and spaces at either end, so " a" finds "A".
   */
  resolveClass(schoolId: string | undefined, courseName: unknown, division: unknown, label = "class") {
    if (typeof courseName !== "string" || !courseName.trim()) {
      throw new BadRequestException(`Select the ${label}`);
    }
    const course = this.courses.find((record) => record.schoolId === schoolId
      && record.name.trim().toLowerCase() === courseName.trim().toLowerCase());
    if (!course) throw new BadRequestException(`"${courseName.trim()}" is not one of this school's classes. Add it under Courses first.`);
    const divisions = course.divisions ?? [];
    if (divisions.length === 0) {
      if (typeof division === "string" && division.trim()) {
        throw new BadRequestException(`${course.name} has no divisions. Leave the division empty or add divisions under Courses.`);
      }
      return { courseName: course.name, division: "" };
    }
    if (typeof division !== "string" || !division.trim()) {
      throw new BadRequestException(`Select a division of ${course.name} (${divisions.join(", ")})`);
    }
    const match = divisions.find((value) => value.trim().toLowerCase() === division.trim().toLowerCase());
    if (!match) {
      throw new BadRequestException(`${course.name} has no division "${division.trim()}". Choose one of: ${divisions.join(", ")}.`);
    }
    return { courseName: course.name, division: match };
  }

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
        updated: new Date().toISOString().slice(0, 10),
      };
      return { next: [course, ...current], result: course };
    });
  }

  async update(id: string, input: CourseInput, schoolId?: string) {
    this.validateInput(input);
    return this.mutateAsync(async (current) => {
      const index = current.findIndex((course) => course.id === id && (schoolId === undefined || course.schoolId === schoolId));
      if (index === -1) throw new NotFoundException("Course not found");
      if (current.some((course) => course.schoolId === schoolId && course.id !== id && course.name.toLowerCase() === input.name.trim().toLowerCase())) {
        throw new BadRequestException("A course with this name already exists");
      }
      const previous = current[index];
      const owner = previous.schoolId ?? "";
      // A division that records still use cannot be removed.
      const keptDivisions = new Set(this.normalizeDivisions(input.divisions).map((division) => division.toLowerCase()));
      for (const division of previous.divisions ?? []) {
        if (keptDivisions.has(division.toLowerCase())) continue;
        const usages = await this.links.usages({ schoolId: owner, courseName: previous.name, division });
        if (usages.length) {
          throw new BadRequestException(`Division ${division} of ${previous.name} is still used by ${listUsages(usages)}. Move them to another division first.`);
        }
      }
      // A new name is carried to every record that uses the class.
      const newName = input.name.trim();
      if (newName !== previous.name) {
        await this.renameEverywhere(owner, previous.name, newName);
      }
      const course: Course = {
        ...current[index],
        name: input.name.trim(),
        section: input.section ?? "Other",
        duration: input.duration.trim(),
        specialisation: input.specialisation.trim(),
        divisions: this.normalizeDivisions(input.divisions),
        updated: new Date().toISOString().slice(0, 10),
      };
      const next = [...current];
      next[index] = course;
      return { next, result: course };
    });
  }

  async remove(id: string, schoolId?: string) {
    return this.mutateAsync(async (current) => {
      const index = current.findIndex((course) => course.id === id && (schoolId === undefined || course.schoolId === schoolId));
      if (index === -1) throw new NotFoundException("Course not found");
      const usages = await this.links.usages({ schoolId: current[index].schoolId ?? "", courseName: current[index].name });
      if (usages.length) {
        throw new BadRequestException(`${current[index].name} is still used by ${listUsages(usages)}. Move or remove them first.`);
      }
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

  /** Renames the class in every registered store; if one fails, the stores already renamed are put back. */
  private async renameEverywhere(schoolId: string, from: string, to: string) {
    const done: Array<{ name: string; rename: CourseRenamer }> = [];
    try {
      for (const renamer of this.renamers) {
        await renamer.rename(schoolId, from, to);
        done.push(renamer);
      }
    } catch (error) {
      for (const renamer of done.reverse()) {
        await renamer.rename(schoolId, to, from).catch(() => undefined);
      }
      throw error;
    }
  }

  private async mutateAsync<T>(change: (current: Course[]) => Promise<{ next: Course[]; result: T }>): Promise<T> {
    let result!: T;
    const operation = this.mutationQueue.then(async () => {
      const { next, result: value } = await change(this.courses);
      await this.writeStore(next);
      this.courses = next;
      result = value;
    });
    this.mutationQueue = operation.then(() => undefined, () => undefined);
    await operation;
    return result;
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
