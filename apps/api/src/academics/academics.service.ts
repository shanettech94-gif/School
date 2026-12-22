import { BadRequestException, Injectable, NotFoundException, OnModuleInit } from "@nestjs/common";
import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { plural } from "../common/record-links";
import { CoursesService } from "../courses/courses.service";

type Scoped = { id: string; schoolId?: string; updated: string };

export type AcademicYearInput = {
  name: string;
  startDate: string;
  endDate: string;
  active: boolean;
};

export type AcademicYear = AcademicYearInput & Scoped;

export type TermInput = {
  academicYearId: string;
  name: string;
  startDate: string;
  endDate: string;
};

export type AcademicTerm = TermInput & Scoped;

export type SubjectInput = {
  name: string;
  code: string;
  courseName: string;
  division: string;
  teacherId: string;
};

export type Subject = SubjectInput & Scoped;

export type TimetableInput = {
  academicYearId: string;
  courseName: string;
  division: string;
  day: string;
  startTime: string;
  endTime: string;
  subjectId: string;
  teacherId: string;
  room: string;
};

export type TimetableEntry = TimetableInput & Scoped;

export type ExamInput = {
  academicYearId: string;
  termId: string;
  title: string;
  examType: string;
  courseName: string;
  division: string;
  subjectId: string;
  examDate: string;
  startTime: string;
  endTime: string;
  maxMarks: number;
  venue: string;
};

export type Exam = ExamInput & Scoped;

type AcademicStore = {
  years: AcademicYear[];
  terms: AcademicTerm[];
  subjects: Subject[];
  timetable: TimetableEntry[];
  exams: Exam[];
};

const emptyStore = (): AcademicStore => ({ years: [], terms: [], subjects: [], timetable: [], exams: [] });
const isRecord = (value: unknown): value is Record<string, unknown> => Boolean(value && typeof value === "object");
const weekdays = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

function isScopedRecord<T extends Scoped>(value: unknown, fields: string[]): value is T {
  if (!isRecord(value)) return false;
  return typeof value.id === "string"
    && typeof value.updated === "string"
    && (value.schoolId === undefined || typeof value.schoolId === "string")
    && fields.every((field) => typeof value[field] === "string");
}

function isAcademicYear(value: unknown): value is AcademicYear {
  return isScopedRecord<AcademicYear>(value, ["name", "startDate", "endDate"]) && typeof value.active === "boolean";
}

function isTerm(value: unknown): value is AcademicTerm {
  return isScopedRecord<AcademicTerm>(value, ["academicYearId", "name", "startDate", "endDate"]);
}

function isSubject(value: unknown): value is Subject {
  return isScopedRecord<Subject>(value, ["name", "code", "courseName", "division", "teacherId"]);
}

function isTimetableEntry(value: unknown): value is TimetableEntry {
  return isScopedRecord<TimetableEntry>(value, ["academicYearId", "courseName", "division", "day", "startTime", "endTime", "subjectId", "teacherId", "room"]);
}

function isExam(value: unknown): value is Exam {
  return isScopedRecord<Exam>(value, ["academicYearId", "termId", "title", "examType", "courseName", "division", "subjectId", "examDate", "startTime", "endTime", "venue"])
    && typeof value.maxMarks === "number";
}

@Injectable()
export class AcademicsService implements OnModuleInit {
  private readonly dataDirectory = join(__dirname, "..", "..", "data");
  private readonly dataFile = join(this.dataDirectory, "academics.json");
  private data: AcademicStore = emptyStore();
  private mutationQueue: Promise<void> = Promise.resolve();

  constructor(private readonly coursesService: CoursesService) {}

  async onModuleInit() {
    const uses = (records: Array<Scoped & { courseName: string; division: string }>, schoolId: string, courseName: string, division?: string) =>
      records.filter((record) => record.schoolId === schoolId && record.courseName === courseName
        && (division === undefined || record.division === division)).length;
    this.coursesService.links.register({ describe: (count) => plural(count, "subject"), count: ({ schoolId, courseName, division }) => uses(this.data.subjects, schoolId, courseName, division) });
    this.coursesService.links.register({ describe: (count) => plural(count, "timetable lesson"), count: ({ schoolId, courseName, division }) => uses(this.data.timetable, schoolId, courseName, division) });
    this.coursesService.links.register({ describe: (count) => plural(count, "exam"), count: ({ schoolId, courseName, division }) => uses(this.data.exams, schoolId, courseName, division) });
    this.coursesService.registerRenamer("academics", async (schoolId, from, to) => {
      const moves = <T extends Scoped & { courseName: string }>(records: T[]) =>
        records.map((record) => record.schoolId === schoolId && record.courseName === from ? { ...record, courseName: to } : record);
      if (![...this.data.subjects, ...this.data.timetable, ...this.data.exams].some((record) => record.schoolId === schoolId && record.courseName === from)) return;
      await this.mutate((data) => ({
        next: { ...data, subjects: moves(data.subjects), timetable: moves(data.timetable), exams: moves(data.exams) },
        result: undefined,
      }));
    });
    await mkdir(this.dataDirectory, { recursive: true });
    try {
      const contents = await readFile(this.dataFile, "utf8");
      const parsed: unknown = JSON.parse(contents);
      if (
        !isRecord(parsed)
        || !Array.isArray(parsed.years) || !parsed.years.every(isAcademicYear)
        || !Array.isArray(parsed.terms) || !parsed.terms.every(isTerm)
        || !Array.isArray(parsed.subjects) || !parsed.subjects.every(isSubject)
        || !Array.isArray(parsed.timetable) || !parsed.timetable.every(isTimetableEntry)
        || !Array.isArray(parsed.exams) || !parsed.exams.every(isExam)
      ) {
        throw new Error(`Academic data file has an invalid format: ${this.dataFile}`);
      }
      this.data = parsed as unknown as AcademicStore;
    } catch (error) {
      if (error instanceof Error && "code" in error && error.code === "ENOENT") {
        this.data = emptyStore();
        await this.writeStore(this.data);
        return;
      }
      throw error;
    }
  }

  findAll(schoolId?: string) {
    return {
      years: this.forSchool(this.data.years, schoolId),
      terms: this.forSchool(this.data.terms, schoolId),
      subjects: this.forSchool(this.data.subjects, schoolId),
      timetable: this.forSchool(this.data.timetable, schoolId),
      exams: this.forSchool(this.data.exams, schoolId),
    };
  }

  async createYear(input: AcademicYearInput, schoolId?: string) {
    this.validateYear(input);
    return this.mutate((data) => {
      if (data.years.some((year) => year.schoolId === schoolId && year.name.toLowerCase() === input.name.trim().toLowerCase())) {
        throw new BadRequestException("An academic year with this name already exists");
      }
      const year: AcademicYear = { ...input, id: this.id("AYR"), schoolId, name: input.name.trim(), updated: this.today() };
      const years = [...data.years.map((item) => input.active && item.schoolId === schoolId ? { ...item, active: false } : item), year];
      return { next: { ...data, years }, result: year };
    });
  }

  async updateYear(id: string, input: AcademicYearInput, schoolId?: string) {
    this.validateYear(input);
    return this.mutate((data) => {
      const index = data.years.findIndex((year) => year.id === id && this.owns(year, schoolId));
      if (index < 0) throw new NotFoundException("Academic year not found");
      if (data.years.some((year) => year.schoolId === schoolId && year.id !== id && year.name.toLowerCase() === input.name.trim().toLowerCase())) {
        throw new BadRequestException("An academic year with this name already exists");
      }
      if (data.terms.some((term) => term.academicYearId === id && (term.startDate < input.startDate || term.endDate > input.endDate))) {
        throw new BadRequestException("Adjust or remove this academic year's terms before changing its date range");
      }
      if (data.exams.some((exam) => exam.academicYearId === id && (exam.examDate < input.startDate || exam.examDate > input.endDate))) {
        throw new BadRequestException("Reschedule or remove exams before changing this academic year's date range");
      }
      const updated: AcademicYear = { ...data.years[index], ...input, name: input.name.trim(), updated: this.today() };
      const years = data.years.map((year, itemIndex) => {
        if (itemIndex === index) return updated;
        return input.active && year.schoolId === schoolId ? { ...year, active: false } : year;
      });
      return { next: { ...data, years }, result: updated };
    });
  }

  async removeYear(id: string, schoolId?: string) {
    return this.mutate((data) => {
      if (!data.years.some((year) => year.id === id && this.owns(year, schoolId))) throw new NotFoundException("Academic year not found");
      const terms = data.terms.filter((term) => term.academicYearId !== id);
      return {
        next: {
          ...data,
          years: data.years.filter((year) => year.id !== id),
          terms,
          timetable: data.timetable.filter((entry) => entry.academicYearId !== id),
          exams: data.exams.filter((exam) => exam.academicYearId !== id),
        },
        result: { id },
      };
    });
  }

  async createTerm(input: TermInput, schoolId?: string) {
    this.validateTerm(input, schoolId);
    return this.mutate((data) => {
      if (data.terms.some((term) => term.schoolId === schoolId && term.academicYearId === input.academicYearId && term.name.toLowerCase() === input.name.trim().toLowerCase())) {
        throw new BadRequestException("This term name already exists for the selected academic year");
      }
      const term: AcademicTerm = { ...input, id: this.id("TRM"), schoolId, name: input.name.trim(), updated: this.today() };
      return { next: { ...data, terms: [term, ...data.terms] }, result: term };
    });
  }

  async updateTerm(id: string, input: TermInput, schoolId?: string) {
    this.validateTerm(input, schoolId);
    return this.mutate((data) => {
      const index = data.terms.findIndex((term) => term.id === id && this.owns(term, schoolId));
      if (index < 0) throw new NotFoundException("Term not found");
      if (data.terms.some((term) => term.schoolId === schoolId && term.id !== id && term.academicYearId === input.academicYearId && term.name.toLowerCase() === input.name.trim().toLowerCase())) {
        throw new BadRequestException("This term name already exists for the selected academic year");
      }
      if (data.exams.some((exam) => exam.termId === id && (exam.academicYearId !== input.academicYearId || exam.examDate < input.startDate || exam.examDate > input.endDate))) {
        throw new BadRequestException("Reschedule or remove exams before changing this term");
      }
      const term: AcademicTerm = { ...data.terms[index], ...input, name: input.name.trim(), updated: this.today() };
      return { next: { ...data, terms: data.terms.map((item, itemIndex) => itemIndex === index ? term : item) }, result: term };
    });
  }

  async removeTerm(id: string, schoolId?: string) {
    return this.mutate((data) => {
      if (!data.terms.some((term) => term.id === id && this.owns(term, schoolId))) throw new NotFoundException("Term not found");
      return {
        next: { ...data, terms: data.terms.filter((term) => term.id !== id), exams: data.exams.map((exam) => exam.termId === id ? { ...exam, termId: "", updated: this.today() } : exam) },
        result: { id },
      };
    });
  }

  async createSubject(input: SubjectInput, schoolId?: string) {
    this.validateSubject(input, schoolId);
    return this.mutate((data) => {
      this.ensureUniqueSubject(data.subjects, input, schoolId);
      const subject: Subject = { ...input, id: this.id("SUB"), schoolId, ...this.normalizedSubject(input), updated: this.today() };
      return { next: { ...data, subjects: [subject, ...data.subjects] }, result: subject };
    });
  }

  async updateSubject(id: string, input: SubjectInput, schoolId?: string) {
    this.validateSubject(input, schoolId);
    return this.mutate((data) => {
      const index = data.subjects.findIndex((subject) => subject.id === id && this.owns(subject, schoolId));
      if (index < 0) throw new NotFoundException("Subject not found");
      this.ensureUniqueSubject(data.subjects, input, schoolId, id);
      if (
        [...data.timetable, ...data.exams].some((entry) => entry.subjectId === id && (
          entry.courseName !== input.courseName.trim()
          || (input.division.trim() && input.division.trim() !== entry.division)
        ))
      ) {
        throw new BadRequestException("Update or remove this subject's timetable lessons and exams before changing its class assignment");
      }
      const subject: Subject = { ...data.subjects[index], ...this.normalizedSubject(input), updated: this.today() };
      return { next: { ...data, subjects: data.subjects.map((item, itemIndex) => itemIndex === index ? subject : item) }, result: subject };
    });
  }

  async removeSubject(id: string, schoolId?: string) {
    return this.mutate((data) => {
      if (!data.subjects.some((subject) => subject.id === id && this.owns(subject, schoolId))) throw new NotFoundException("Subject not found");
      return {
        next: {
          ...data,
          subjects: data.subjects.filter((subject) => subject.id !== id),
          timetable: data.timetable.filter((entry) => entry.subjectId !== id),
          exams: data.exams.filter((exam) => exam.subjectId !== id),
        },
        result: { id },
      };
    });
  }

  async createTimetableEntry(input: TimetableInput, schoolId?: string) {
    this.validateTimetable(input, schoolId);
    return this.mutate((data) => {
      this.ensureNoTimetableConflict(data.timetable, input, schoolId);
      const entry: TimetableEntry = { ...input, id: this.id("TMT"), schoolId, ...this.normalizedTimetable(input), updated: this.today() };
      return { next: { ...data, timetable: [entry, ...data.timetable] }, result: entry };
    });
  }

  async updateTimetableEntry(id: string, input: TimetableInput, schoolId?: string) {
    this.validateTimetable(input, schoolId);
    return this.mutate((data) => {
      const index = data.timetable.findIndex((entry) => entry.id === id && this.owns(entry, schoolId));
      if (index < 0) throw new NotFoundException("Timetable entry not found");
      this.ensureNoTimetableConflict(data.timetable, input, schoolId, id);
      const entry: TimetableEntry = { ...data.timetable[index], ...this.normalizedTimetable(input), updated: this.today() };
      return { next: { ...data, timetable: data.timetable.map((item, itemIndex) => itemIndex === index ? entry : item) }, result: entry };
    });
  }

  async removeTimetableEntry(id: string, schoolId?: string) {
    return this.removeById("timetable", id, schoolId);
  }

  async createExam(input: ExamInput, schoolId?: string) {
    this.validateExam(input, schoolId);
    return this.mutate((data) => {
      this.ensureNoExamConflict(data.exams, input, schoolId);
      const exam: Exam = { ...input, id: this.id("EXM"), schoolId, ...this.normalizedExam(input), updated: this.today() };
      return { next: { ...data, exams: [exam, ...data.exams] }, result: exam };
    });
  }

  async updateExam(id: string, input: ExamInput, schoolId?: string) {
    this.validateExam(input, schoolId);
    return this.mutate((data) => {
      const index = data.exams.findIndex((exam) => exam.id === id && this.owns(exam, schoolId));
      if (index < 0) throw new NotFoundException("Exam not found");
      this.ensureNoExamConflict(data.exams, input, schoolId, id);
      const exam: Exam = { ...data.exams[index], ...this.normalizedExam(input), updated: this.today() };
      return { next: { ...data, exams: data.exams.map((item, itemIndex) => itemIndex === index ? exam : item) }, result: exam };
    });
  }

  async removeExam(id: string, schoolId?: string) {
    return this.removeById("exams", id, schoolId);
  }

  private validateYear(input: AcademicYearInput) {
    this.requireText(input.name, "Academic year name", 120);
    this.requireDate(input.startDate, "Start date");
    this.requireDate(input.endDate, "End date");
    if (input.startDate > input.endDate) throw new BadRequestException("Academic year end date must be after its start date");
    if (typeof input.active !== "boolean") throw new BadRequestException("Active status must be specified");
  }

  private validateTerm(input: TermInput, schoolId?: string) {
    this.requireText(input.name, "Term name", 120);
    this.requireDate(input.startDate, "Term start date");
    this.requireDate(input.endDate, "Term end date");
    if (input.startDate > input.endDate) throw new BadRequestException("Term end date must be after its start date");
    const year = this.data.years.find((item) => item.id === input.academicYearId && this.owns(item, schoolId));
    if (!year) throw new BadRequestException("Select a valid academic year");
    if (input.startDate < year.startDate || input.endDate > year.endDate) {
      throw new BadRequestException("Term dates must fall within the academic year");
    }
  }

  private validateSubject(input: SubjectInput, schoolId?: string) {
    this.requireText(input.name, "Subject name", 120);
    this.requireText(input.code, "Subject code", 40);
    this.requireText(input.courseName, "Class/course", 120);
    if (typeof input.division !== "string" || input.division.length > 40) throw new BadRequestException("Division must be 40 characters or fewer");
    // An empty division means the subject is taught in every division of the class.
    if (input.division.trim()) {
      this.useStoredClass(input, schoolId);
    } else {
      input.courseName = this.coursesService.resolveClass(schoolId, input.courseName, undefined, "class / course").courseName;
    }
    if (typeof input.teacherId !== "string") throw new BadRequestException("Teacher selection is invalid");
  }

  private validateTimetable(input: TimetableInput, schoolId?: string) {
    this.requireText(input.courseName, "Class/course", 120);
    this.requireText(input.division, "Division", 40);
    this.useStoredClass(input, schoolId);
    this.requireText(input.day, "Day", 20);
    if (!weekdays.includes(input.day)) throw new BadRequestException("Select a valid weekday");
    this.requireText(input.subjectId, "Subject", 64);
    this.requireTime(input.startTime, "Start time");
    this.requireTime(input.endTime, "End time");
    if (input.endTime <= input.startTime) throw new BadRequestException("End time must be after start time");
    this.requireOptionalText(input.teacherId, "Teacher", 64);
    this.requireOptionalText(input.room, "Room", 80);
    this.requireYearAndSubject(input.academicYearId, input.subjectId, input.courseName, input.division, schoolId);
  }

  private validateExam(input: ExamInput, schoolId?: string) {
    this.requireText(input.title, "Exam name", 120);
    this.requireText(input.examType, "Exam type", 40);
    this.requireText(input.courseName, "Class/course", 120);
    this.requireText(input.division, "Division", 40);
    this.useStoredClass(input, schoolId);
    this.requireText(input.subjectId, "Subject", 64);
    this.requireDate(input.examDate, "Exam date");
    this.requireTime(input.startTime, "Start time");
    this.requireTime(input.endTime, "End time");
    if (input.endTime <= input.startTime) throw new BadRequestException("Exam end time must be after its start time");
    if (typeof input.maxMarks !== "number" || !Number.isFinite(input.maxMarks) || input.maxMarks <= 0 || input.maxMarks > 10000) {
      throw new BadRequestException("Maximum marks must be between 1 and 10,000");
    }
    this.requireOptionalText(input.venue, "Venue", 120);
    this.requireYearAndSubject(input.academicYearId, input.subjectId, input.courseName, input.division, schoolId);
    const year = this.data.years.find((item) => item.id === input.academicYearId && this.owns(item, schoolId));
    if (!year || input.examDate < year.startDate || input.examDate > year.endDate) {
      throw new BadRequestException("Exam date must fall within the academic year");
    }
    if (input.termId) {
      const term = this.data.terms.find((item) => item.id === input.termId && item.academicYearId === input.academicYearId && this.owns(item, schoolId));
      if (!term || input.examDate < term.startDate || input.examDate > term.endDate) {
        throw new BadRequestException("Exam date must fall within the selected term");
      }
    }
  }

  private requireYearAndSubject(yearId: string, subjectId: string, courseName: string, division: string, schoolId?: string) {
    if (!this.data.years.some((year) => year.id === yearId && this.owns(year, schoolId))) {
      throw new BadRequestException("Select a valid academic year");
    }
    const subject = this.data.subjects.find((item) => item.id === subjectId && this.owns(item, schoolId));
    if (!subject || subject.courseName !== courseName || (subject.division && subject.division !== division)) {
      throw new BadRequestException("Select a subject assigned to this class and division");
    }
  }

  private ensureUniqueSubject(subjects: Subject[], input: SubjectInput, schoolId?: string, exceptId?: string) {
    const duplicate = subjects.some((subject) =>
      subject.id !== exceptId
      && this.owns(subject, schoolId)
      && subject.courseName.toLowerCase() === input.courseName.trim().toLowerCase()
      && subject.division.toLowerCase() === input.division.trim().toLowerCase()
      && subject.code.toLowerCase() === input.code.trim().toLowerCase(),
    );
    if (duplicate) throw new BadRequestException("This subject code already exists for the selected class and division");
  }

  private ensureNoTimetableConflict(entries: TimetableEntry[], input: TimetableInput, schoolId?: string, exceptId?: string) {
    const overlappingEntries = entries.filter((entry) =>
      entry.id !== exceptId
      && this.owns(entry, schoolId)
      && entry.academicYearId === input.academicYearId
      && entry.day === input.day
      && input.startTime < entry.endTime
      && entry.startTime < input.endTime,
    );
    const classConflict = overlappingEntries.some((entry) => entry.courseName === input.courseName && entry.division === input.division);
    const teacherConflict = Boolean(input.teacherId) && overlappingEntries.some((entry) => entry.teacherId === input.teacherId);
    const roomConflict = Boolean(input.room.trim()) && overlappingEntries.some((entry) => entry.room.toLowerCase() === input.room.trim().toLowerCase());
    const reasons = [
      ...(classConflict ? ["This class and division already has a subject allocated during this time."] : []),
      ...(teacherConflict ? ["This teacher is already allocated during this time."] : []),
      ...(roomConflict ? ["This room is already booked during this time."] : []),
    ];
    if (reasons.length) throw new BadRequestException(reasons.join(" "));
  }

  private ensureNoExamConflict(exams: Exam[], input: ExamInput, schoolId?: string, exceptId?: string) {
    const conflict = exams.some((exam) =>
      exam.id !== exceptId
      && this.owns(exam, schoolId)
      && exam.examDate === input.examDate
      && exam.courseName === input.courseName
      && exam.division === input.division
      && input.startTime < exam.endTime
      && exam.startTime < input.endTime,
    );
    if (conflict) throw new BadRequestException("This class already has an exam scheduled during that time");
  }

  private normalizedSubject(input: SubjectInput) {
    return {
      name: input.name.trim(),
      code: input.code.trim(),
      courseName: input.courseName.trim(),
      division: input.division.trim(),
      teacherId: input.teacherId.trim(),
    };
  }

  private normalizedTimetable(input: TimetableInput) {
    return {
      academicYearId: input.academicYearId,
      courseName: input.courseName.trim(),
      division: input.division.trim(),
      day: input.day.trim(),
      startTime: input.startTime,
      endTime: input.endTime,
      subjectId: input.subjectId,
      teacherId: input.teacherId.trim(),
      room: input.room.trim(),
    };
  }

  private normalizedExam(input: ExamInput) {
    return {
      academicYearId: input.academicYearId,
      termId: input.termId.trim(),
      title: input.title.trim(),
      examType: input.examType.trim(),
      courseName: input.courseName.trim(),
      division: input.division.trim(),
      subjectId: input.subjectId,
      examDate: input.examDate,
      startTime: input.startTime,
      endTime: input.endTime,
      maxMarks: input.maxMarks,
      venue: input.venue.trim(),
    };
  }

  private async removeById(collection: "timetable" | "exams", id: string, schoolId?: string) {
    return this.mutate((data) => {
      const records = data[collection] as Array<TimetableEntry | Exam>;
      if (!records.some((record) => record.id === id && this.owns(record, schoolId))) {
        throw new NotFoundException(`${collection === "timetable" ? "Timetable entry" : "Exam"} not found`);
      }
      return { next: { ...data, [collection]: records.filter((record) => record.id !== id) }, result: { id } };
    });
  }

  private forSchool<T extends Scoped>(records: T[], schoolId?: string) {
    return records.filter((record) => this.owns(record, schoolId)).map((record) => ({ ...record }));
  }

  /** Checks a class and division against the school's courses and switches them to the stored spelling. */
  private useStoredClass(input: { courseName: string; division: string }, schoolId?: string) {
    const resolved = this.coursesService.resolveClass(schoolId, input.courseName, input.division, "class / course");
    input.courseName = resolved.courseName;
    input.division = resolved.division;
  }

  private owns(record: Scoped, schoolId?: string) {
    return record.schoolId === schoolId;
  }

  private requireText(value: unknown, field: string, maxLength: number) {
    if (typeof value !== "string" || !value.trim()) throw new BadRequestException(`${field} is required`);
    if (value.trim().length > maxLength) throw new BadRequestException(`${field} must be ${maxLength} characters or fewer`);
  }

  private requireOptionalText(value: unknown, field: string, maxLength: number) {
    if (typeof value !== "string" || value.length > maxLength) throw new BadRequestException(`${field} must be ${maxLength} characters or fewer`);
  }

  private requireDate(value: unknown, field: string) {
    if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
      throw new BadRequestException(`${field} must be a valid date`);
    }
    const parsedDate = new Date(`${value}T00:00:00Z`);
    if (Number.isNaN(parsedDate.getTime()) || parsedDate.toISOString().slice(0, 10) !== value) {
      throw new BadRequestException(`${field} must be a valid date`);
    }
  }

  private requireTime(value: unknown, field: string) {
    if (typeof value !== "string" || !/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) {
      throw new BadRequestException(`${field} must be a valid time`);
    }
  }

  private id(prefix: string) {
    return `${prefix}-${randomUUID().slice(0, 8).toUpperCase()}`;
  }

  private today() {
    return new Date().toISOString().slice(0, 10);
  }

  private async mutate<T>(change: (data: AcademicStore) => { next: AcademicStore; result: T }): Promise<T> {
    let result!: T;
    const operation = this.mutationQueue.then(async () => {
      const { next, result: value } = change(this.data);
      await this.writeStore(next);
      this.data = next;
      result = value;
    });
    this.mutationQueue = operation.then(() => undefined, () => undefined);
    await operation;
    return result;
  }

  private async writeStore(data: AcademicStore) {
    const temporaryFile = join(this.dataDirectory, `academics-${randomUUID()}.tmp`);
    await writeFile(temporaryFile, `${JSON.stringify(data, null, 2)}\n`, { encoding: "utf8", flag: "wx" });
    await rename(temporaryFile, this.dataFile);
  }
}
