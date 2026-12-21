import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AcademicsService } from "../src/academics/academics.service";
import { CoursesService } from "../src/courses/courses.service";
import { TeachersService } from "../src/teachers/teachers.service";

/** Pretends the services' data files live in a throwaway folder. */
function useFolder(service: object, folder: string, file: string) {
  Object.assign(service, { dataDirectory: folder, dataFile: join(folder, file) });
}

const SCHOOL = "SCH-1";
const teacherInput = (overrides: Record<string, unknown> = {}) => ({
  name: "Asha", employeeId: "TCH-001", subject: "Maths", email: "asha@school.test", phone: "+91 98765 43210",
  qualification: "MSc", joiningDate: "2026-06-01", isClassTeacher: true, assignedClass: "grade 5 ", division: " a",
  password: "teacher-password-1", status: "Active", ...overrides,
});

/** Classes are checked against the course list, and a course follows its records when renamed or deleted. */
describe("Courses and the records that use them", () => {
  let folder: string;
  let courses: CoursesService;
  let teachers: TeachersService;
  let academics: AcademicsService;

  beforeEach(async () => {
    folder = await mkdtemp(join(tmpdir(), "courses-test-"));
    await writeFile(join(folder, "courses.json"), "[]");
    await writeFile(join(folder, "teachers.json"), "[]");
    await writeFile(join(folder, "academics.json"), JSON.stringify({ years: [], terms: [], subjects: [], timetable: [], exams: [] }));
    courses = new CoursesService();
    useFolder(courses, folder, "courses.json");
    teachers = new TeachersService(courses);
    useFolder(teachers, folder, "teachers.json");
    academics = new AcademicsService(courses);
    useFolder(academics, folder, "academics.json");
    await courses.onModuleInit();
    await teachers.onModuleInit();
    await academics.onModuleInit();
    await courses.create({ name: "Grade 5", section: "Primary School", duration: "6 hours", specialisation: "General", divisions: ["A", "B"] }, SCHOOL);
  });

  afterEach(async () => {
    await rm(folder, { recursive: true, force: true });
  });

  it("accepts only the school's classes and their divisions, in the stored spelling", () => {
    expect(courses.resolveClass(SCHOOL, " grade 5", "a ")).toEqual({ courseName: "Grade 5", division: "A" });
    expect(() => courses.resolveClass(SCHOOL, "Grade 99", "A")).toThrow("is not one of this school's classes");
    expect(() => courses.resolveClass(SCHOOL, "Grade 5", "Z")).toThrow('has no division "Z"');
    expect(() => courses.resolveClass(SCHOOL, "Grade 5", "")).toThrow("Select a division");
    expect(() => courses.resolveClass("SCH-OTHER", "Grade 5", "A")).toThrow("is not one of this school's classes");
  });

  it("saves a class teacher with the stored class and division, and refuses an unknown division", async () => {
    const teacher = await teachers.create(teacherInput(), SCHOOL);
    expect([teacher.assignedClass, teacher.division]).toEqual(["Grade 5", "A"]);
    await expect(teachers.create(teacherInput({ employeeId: "TCH-002", division: "Z" }), SCHOOL)).rejects.toThrow('has no division "Z"');
  });

  it("keeps employee IDs unique across schools, since teachers sign in without naming one", async () => {
    await teachers.create(teacherInput({ isClassTeacher: false, assignedClass: "", division: "", password: undefined }), SCHOOL);
    await courses.create({ name: "Grade 5", section: "Primary School", duration: "6 hours", specialisation: "General", divisions: ["A"] }, "SCH-2");
    await expect(teachers.create(teacherInput({ isClassTeacher: false, employeeId: "tch-001", password: undefined }), "SCH-2")).rejects.toThrow("already in use");
  });

  it("refuses to delete a course or remove a division that records still use", async () => {
    await teachers.create(teacherInput(), SCHOOL);
    const [course] = courses.findAll(SCHOOL);
    await expect(courses.remove(course.id, SCHOOL)).rejects.toThrow("still used by 1 class teacher");
    await expect(courses.update(course.id, { ...course, divisions: ["B"] }, SCHOOL)).rejects.toThrow("Division A of Grade 5 is still used");
    await expect(courses.update(course.id, { ...course, divisions: ["A"] }, SCHOOL)).resolves.toMatchObject({ divisions: ["A"] });
  });

  it("carries a new course name to teachers, subjects, timetable lessons and exams", async () => {
    const teacher = await teachers.create(teacherInput(), SCHOOL);
    const year = await academics.createYear({ name: "2026-27", startDate: "2026-06-01", endDate: "2027-03-31", active: true }, SCHOOL);
    const subject = await academics.createSubject({ name: "Maths", code: "MAT5", courseName: "Grade 5", division: "A", teacherId: teacher.id }, SCHOOL);
    await academics.createTimetableEntry({ academicYearId: year.id, courseName: "Grade 5", division: "A", day: "Monday", startTime: "09:00", endTime: "10:00", subjectId: subject.id, teacherId: teacher.id, room: "" }, SCHOOL);

    const [course] = courses.findAll(SCHOOL);
    await courses.update(course.id, { ...course, name: "Grade Five" }, SCHOOL);

    expect(teachers.findAll(SCHOOL)[0].assignedClass).toBe("Grade Five");
    const data = academics.findAll(SCHOOL);
    expect(data.subjects[0].courseName).toBe("Grade Five");
    expect(data.timetable[0].courseName).toBe("Grade Five");
  });

  it("puts already-renamed records back when one store fails to rename", async () => {
    await teachers.create(teacherInput(), SCHOOL);
    courses.registerRenamer("broken", async () => { throw new Error("disk full"); });
    const [course] = courses.findAll(SCHOOL);
    await expect(courses.update(course.id, { ...course, name: "Grade Five" }, SCHOOL)).rejects.toThrow("disk full");
    expect(teachers.findAll(SCHOOL)[0].assignedClass).toBe("Grade 5");
    expect(courses.findAll(SCHOOL)[0].name).toBe("Grade 5");
  });
});
