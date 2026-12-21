"use client";

import { ArrowLeft, Plus, Search } from "lucide-react";
import { jsPDF } from "jspdf";
import Image from "next/image";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { apiErrorMessage, clearAdminSession as clearStoredAdminSession, readJson, API_BASE } from "@/lib/api";
import { downloadCsv, localToday } from "@/lib/csv";
import { qrPath, studentQrText } from "@/lib/qr";
import { getDocumentDesigns } from "../document-designs";
import styles from "../dashboard.module.css";
import PhoneInput from "@/components/phone-input";
import SchoolSettings from "./school-settings";

type StudentDetails = {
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

type Student = StudentDetails & {
  id: string;
  schoolId?: string;
  name: string;
  admissionNo: string;
  status: "Active" | "Pending";
  updated: string;
};

type SchoolProfile = {
  id: string;
  institutionName: string;
  email: string;
  phone: string;
  addressLine1: string;
  addressLine2: string;
  country: string;
  state: string;
  city: string;
  postalCode: string;
  website: string;
  logoDataUrl?: string;
  documentDesigns?: ReturnType<typeof getDocumentDesigns>;
};

type Course = {
  id: string;
  name: string;
  section: CourseSection;
  duration: string;
  specialisation: string;
  divisions?: string[];
  updated: string;
};

const courseSections = [
  "KG School",
  "Primary School",
  "Upper Primary",
  "High School",
  "Higher Secondary",
  "University",
  "Other",
] as const;

type CourseSection = typeof courseSections[number];
type CourseForm = Omit<Course, "id" | "updated" | "section" | "divisions"> & {
  section: string;
  divisions: string[];
};

type Teacher = {
  id: string;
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
  status: "Active" | "Pending";
  updated: string;
};

type TeacherForm = Omit<Teacher, "id" | "updated"> & { password: string };

type PortalCredentials = {
  student: {
    name: string;
    username: string;
    temporaryPassword: string;
    status: "Active" | "Inactive";
    loginUrl: string;
  };
  parent: {
    name: string;
    username: string;
    temporaryPassword?: string;
    status: "Active" | "Inactive";
    loginUrl: string;
    linkedExistingAccount: boolean;
  };
};

const emptyTeacher: TeacherForm = {
  name: "",
  employeeId: "",
  subject: "",
  email: "",
  phone: "",
  qualification: "",
  joiningDate: "",
  isClassTeacher: false,
  assignedClass: "",
  division: "",
  password: "",
  status: "Active",
};

const emptyCourse: CourseForm = { name: "", section: "", duration: "", specialisation: "", divisions: [""] };

const emptyDetails: StudentDetails = {
  firstName: "",
  middleName: "",
  lastName: "",
  dateOfBirth: "",
  motherName: "",
  fatherName: "",
  portalGuardianName: "",
  guardianPhone: "",
  guardianIsOther: false,
  guardianName: "",
  addressLine1: "",
  addressLine2: "",
  country: "",
  state: "",
  city: "",
  pinCode: "",
  course: "",
  division: "",
  lastCompletedCourse: "",
  lastSchoolName: "",
  lastSchoolAddress: "",
  syllabus: "",
  phone: "",
  emergencyPhone: "",
  bloodGroup: "",
  hasDisability: false,
  disabilityDetails: "",
  photoDataUrl: "",
};

const idCardImageWidth = 626;
const idCardImageHeight = 1063;

function escapeXml(value: string) {
  return value.replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    "\"": "&quot;",
    "'": "&apos;",
  })[character] ?? character);
}

function wrapCardText(value: string, maxCharacters: number, maxLines: number) {
  const words = value.trim().split(/\s+/).filter(Boolean);
  if (!words.length) return ["Not provided"];
  const lines: string[] = [];
  let current = "";
  let truncated = false;
  for (const originalWord of words) {
    const word = originalWord.length > maxCharacters
      ? `${originalWord.slice(0, maxCharacters - 3)}...`
      : originalWord;
    if (word !== originalWord) truncated = true;
    if (!current) {
      current = word;
    } else if (current.length + word.length + 1 <= maxCharacters) {
      current += ` ${word}`;
    } else {
      lines.push(current);
      if (lines.length === maxLines) {
        truncated = true;
        current = "";
        break;
      }
      current = word;
    }
  }
  if (current && lines.length < maxLines) lines.push(current);
  if (truncated && lines.length) {
    const last = lines.length - 1;
    if (!lines[last].endsWith("...")) {
      lines[last] = `${lines[last].slice(0, Math.max(0, maxCharacters - 3))}...`;
    }
  }
  return lines;
}

function svgTextLines(
  value: string,
  x: number,
  y: number,
  maxCharacters: number,
  lineHeight: number,
  fontSize: number,
  fill: string,
  anchor: "start" | "middle" = "middle",
  fontWeight = 400,
  fontFamily = "Arial",
) {
  return wrapCardText(value, maxCharacters, 2).map((line, index) =>
    `<text x="${x}" y="${y + index * lineHeight}" text-anchor="${anchor}" fill="${fill}" font-family="${escapeXml(fontFamily)},sans-serif" font-size="${fontSize}" font-weight="${fontWeight}">${escapeXml(line)}</text>`,
  ).join("");
}

async function addJpegDpi(blob: Blob, dpi: number) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let hasJfifHeader = false;
  let cursor = 2;
  while (cursor + 4 < bytes.length) {
    if (bytes[cursor] !== 0xff) break;
    while (bytes[cursor] === 0xff) cursor += 1;
    const marker = bytes[cursor++];
    if (marker === 0xda || marker === 0xd9) break;
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
    const segmentLength = (bytes[cursor] << 8) | bytes[cursor + 1];
    if (segmentLength < 2 || cursor + segmentLength > bytes.length) break;
    if (
      marker === 0xe0
      && segmentLength >= 16
      && bytes[cursor + 2] === 0x4a
      && bytes[cursor + 3] === 0x46
      && bytes[cursor + 4] === 0x49
      && bytes[cursor + 5] === 0x46
      && bytes[cursor + 6] === 0
    ) {
      bytes[cursor + 9] = 1;
      bytes[cursor + 10] = (dpi >> 8) & 0xff;
      bytes[cursor + 11] = dpi & 0xff;
      bytes[cursor + 12] = (dpi >> 8) & 0xff;
      bytes[cursor + 13] = dpi & 0xff;
      hasJfifHeader = true;
      break;
    }
    cursor += segmentLength;
  }

  if (hasJfifHeader) return new Blob([bytes.buffer], { type: "image/jpeg" });
  const jfifSegment = new Uint8Array([
    0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00,
    0x01, 0x01, 0x01, (dpi >> 8) & 0xff, dpi & 0xff,
    (dpi >> 8) & 0xff, dpi & 0xff, 0x00, 0x00,
  ]);
  const jpeg = new Uint8Array(bytes.length + jfifSegment.length);
  jpeg.set(bytes.subarray(0, 2), 0);
  jpeg.set(jfifSegment, 2);
  jpeg.set(bytes.subarray(2), 2 + jfifSegment.length);
  return new Blob([jpeg.buffer], { type: "image/jpeg" });
}

const STUDENT_PAGE_SIZE = 25;

const PHOTO_MAX_WIDTH = 360;
const PHOTO_MAX_HEIGHT = 450;
const PHOTO_TARGET_BYTES = 150_000;
const PHOTO_UPLOAD_LIMIT_BYTES = 15 * 1024 * 1024;

async function loadImage(file: File): Promise<{ source: CanvasImageSource; width: number; height: number; release: () => void }> {
  if ("createImageBitmap" in window) {
    try {
      // "from-image" applies the camera's EXIF rotation so phone photos are not sideways.
      const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
      return { source: bitmap, width: bitmap.width, height: bitmap.height, release: () => bitmap.close() };
    } catch {
      // fall back to an <img> element below
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const image = new window.Image();
    image.src = url;
    await image.decode();
    return { source: image, width: image.naturalWidth, height: image.naturalHeight, release: () => URL.revokeObjectURL(url) };
  } catch (error) {
    URL.revokeObjectURL(url);
    throw error;
  }
}

/**
 * Shrinks a photo to passport size (fits within 360×450, keeps its proportions) and re-encodes it as JPEG,
 * lowering the quality until it is about 150 KB or less. Typical results are 20–60 KB.
 */
async function shrinkStudentPhoto(file: File): Promise<string> {
  const image = await loadImage(file);
  try {
    const scale = Math.min(1, PHOTO_MAX_WIDTH / image.width, PHOTO_MAX_HEIGHT / image.height);
    const width = Math.max(1, Math.round(image.width * scale));
    const height = Math.max(1, Math.round(image.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("This browser cannot resize photos");
    context.fillStyle = "#ffffff"; // transparent PNG areas become white, not black
    context.fillRect(0, 0, width, height);
    context.imageSmoothingQuality = "high";
    context.drawImage(image.source, 0, 0, width, height);
    let dataUrl = "";
    for (const quality of [0.86, 0.78, 0.7, 0.6, 0.5]) {
      dataUrl = canvas.toDataURL("image/jpeg", quality);
      if (dataUrl.length <= PHOTO_TARGET_BYTES) break;
    }
    return dataUrl;
  } finally {
    image.release();
  }
}

function nameInitials(name: string) {
  return name.split(/\s+/).filter(Boolean).map((part) => part[0]).join("").slice(0, 2).toUpperCase() || "?";
}

/** The end date of the school's active academic year, formatted for the ID card, or "" if none is active. */
function activeYearEnd(academics: unknown) {
  if (!academics || typeof academics !== "object") return "";
  const years = (academics as { years?: unknown }).years;
  if (!Array.isArray(years)) return "";
  const active = years.find((year): year is { active: true; endDate: string } =>
    Boolean(year) && typeof year === "object" && year.active === true && typeof year.endDate === "string");
  if (!active || !/^\d{4}-\d{2}-\d{2}$/.test(active.endDate)) return "";
  const [year, month, day] = active.endDate.split("-").map(Number);
  return new Date(year, month - 1, day).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
}

type StudentPage = { items: Student[]; total: number; page: number; pageSize: number };

function isStudentPage(value: unknown): value is StudentPage {
  if (!value || typeof value !== "object") return false;
  const record = value as Record<string, unknown>;
  return Array.isArray(record.items) && typeof record.total === "number" && typeof record.page === "number";
}

/** The divisions of a class, in the order they were added under Courses. */
function divisionsOf(courses: Course[], courseName: string) {
  return courses.find((course) => course.name === courseName)?.divisions ?? [];
}

/** Keeps the chosen division when the new class has a division of the same name (ignoring case); otherwise clears it. */
function matchDivision(courses: Course[], courseName: string, division: string) {
  return divisionsOf(courses, courseName).find((item) => item.trim().toLowerCase() === division.trim().toLowerCase()) ?? "";
}

/** "2026-12-21" as "21 Dec 2026"; dates saved in older formats are shown as they are. */
function formatUpdated(value: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return value;
  return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3])).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
}

export default function DashboardSection() {
  const params = useParams<{ section: string }>();
  const searchParams = useSearchParams();
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [toast, setToast] = useState("");
  const toastTimer = useRef<number | undefined>(undefined);
  const [studentLoadError, setStudentLoadError] = useState("");
  const [sessionReady, setSessionReady] = useState(false);
  const [students, setStudents] = useState<Student[]>([]);
  const [studentPage, setStudentPage] = useState(1);
  const [studentTotal, setStudentTotal] = useState(0);
  const [studentSearch, setStudentSearch] = useState("");
  const [studentsLoading, setStudentsLoading] = useState(false);
  const [studentReload, setStudentReload] = useState(0);
  const [openingStudentId, setOpeningStudentId] = useState<string | null>(null);
  const [teachers, setTeachers] = useState<Teacher[]>([]);
  const [teacherLoadError, setTeacherLoadError] = useState("");
  const [teacherModal, setTeacherModal] = useState<"add" | "edit" | null>(null);
  const [selectedTeacher, setSelectedTeacher] = useState<Teacher | null>(null);
  const [teacherDetails, setTeacherDetails] = useState<TeacherForm>(emptyTeacher);
  const [deleteTeacher, setDeleteTeacher] = useState<{ id: string; name: string } | null>(null);
  const [courses, setCourses] = useState<Course[]>([]);
  const [courseModal, setCourseModal] = useState<"add" | "edit" | null>(null);
  const [selectedCourse, setSelectedCourse] = useState<Course | null>(null);
  const [courseDetails, setCourseDetails] = useState(emptyCourse);
  const [deleteCourse, setDeleteCourse] = useState<{ id: string; name: string } | null>(null);
  const [studentModal, setStudentModal] = useState<"add" | "edit" | null>(null);
  const [deleteStudent, setDeleteStudent] = useState<{ id: string; name: string } | null>(null);
  const [selectedStudent, setSelectedStudent] = useState<Student | null>(null);
  const [viewStudent, setViewStudent] = useState<Student | null>(null);
  const [schoolProfile, setSchoolProfile] = useState<SchoolProfile | null>(null);
  const [schoolProfileLoading, setSchoolProfileLoading] = useState(false);
  const [schoolProfileError, setSchoolProfileError] = useState("");
  const [downloadingCard, setDownloadingCard] = useState(false);
  const [cardValidThrough, setCardValidThrough] = useState("");
  const [exporting, setExporting] = useState(false);
  const [studentDetails, setStudentDetails] = useState<StudentDetails>(emptyDetails);
  const [admissionNo, setAdmissionNo] = useState("");
  const [studentStatus, setStudentStatus] = useState<"Active" | "Pending">("Active");

  // Unsaved-changes check: remember each form as it was when it opened, and ask before throwing edits away.
  const openFormKey = teacherModal ? `teacher-${teacherModal}` : courseModal ? `course-${courseModal}` : studentModal ? `student-${studentModal}` : "";
  const currentFormJson = teacherModal ? JSON.stringify(teacherDetails)
    : courseModal ? JSON.stringify(courseDetails)
      : studentModal ? JSON.stringify([studentDetails, admissionNo, studentStatus]) : "";
  const formSnapshot = useRef("");
  const latestFormJson = useRef(currentFormJson);
  latestFormJson.current = currentFormJson;
  useEffect(() => {
    formSnapshot.current = latestFormJson.current;
  }, [openFormKey]);
  function confirmDiscard() {
    return currentFormJson === formSnapshot.current || window.confirm("Discard the changes you made to this form?");
  }
  const [portalCredentials, setPortalCredentials] = useState<PortalCredentials | null>(null);
  const title = String(params.section).replaceAll("-", " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
  const isStudents = String(params.section).toLowerCase() === "students";
  const isCourses = String(params.section).toLowerCase() === "courses";
  const isTeachers = String(params.section).toLowerCase() === "teachers";
  const isSettings = String(params.section).toLowerCase() === "settings";
  const todayISO = localToday();

  useEffect(() => {
    const token = window.localStorage.getItem("educore-admin-token");
    if (!token) {
      router.replace("/signin");
      return;
    }
    setSessionReady(true);
    if (isCourses || isStudents || isTeachers) {
      fetch(`${API_BASE}/api/courses`, {
        headers: { Authorization: `Bearer ${token}` },
      })
        .then((response) => response.ok ? response.json() : Promise.reject())
        .then(setCourses)
        .catch(() => notify("Unable to load courses."));
    }
    if (isCourses) return;
    if (isTeachers) {
      setTeacherLoadError("");
      fetch(`${API_BASE}/api/teachers`, {
        headers: { Authorization: `Bearer ${token}` },
      })
        .then((response) => {
          if (response.status === 401) {
            router.replace("/signin");
            throw new Error("Session expired. Please sign in again.");
          }
          if (!response.ok) throw new Error("Unable to load saved teacher records.");
          return response.json();
        })
        .then(setTeachers)
        .catch((error: unknown) => setTeacherLoadError(error instanceof Error ? error.message : "Unable to load saved teacher records."));
      return;
    }
  }, [isCourses, isStudents, isTeachers, router]);

  // Search runs on the server: wait until typing pauses, then go back to the first page.
  useEffect(() => {
    if (!isStudents) return;
    const next = query.trim();
    if (next === studentSearch) return;
    const timer = window.setTimeout(() => {
      setStudentSearch(next);
      setStudentPage(1);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [isStudents, query, studentSearch]);

  // Loads one page of students (without photos) whenever the page, search or data changes.
  useEffect(() => {
    if (!isStudents) return;
    const token = window.localStorage.getItem("educore-admin-token");
    if (!token) return;
    const controller = new AbortController();
    const params = new URLSearchParams({ page: String(studentPage), pageSize: String(STUDENT_PAGE_SIZE) });
    if (studentSearch) params.set("search", studentSearch);
    setStudentLoadError("");
    setStudentsLoading(true);
    fetch(`${API_BASE}/api/students?${params}`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: controller.signal,
    })
      .then((response) => {
        if (response.status === 401) {
          clearAdminSession();
          router.replace("/signin");
          throw new Error("Session expired");
        }
        return response.ok ? response.json() : Promise.reject();
      })
      .then((result: unknown) => {
        if (!isStudentPage(result)) throw new Error("Invalid response");
        const lastPage = Math.max(1, Math.ceil(result.total / STUDENT_PAGE_SIZE));
        if (result.items.length === 0 && studentPage > lastPage) {
          setStudentPage(lastPage);
          return;
        }
        setStudents(result.items);
        setStudentTotal(result.total);
        setStudentsLoading(false);
      })
      .catch((error: unknown) => {
        if (error instanceof Error && error.name === "AbortError") return;
        setStudentsLoading(false);
        setStudentLoadError("Unable to load saved student records. Check that the backend is running, then refresh.");
      });
    return () => controller.abort();
  }, [isStudents, studentPage, studentSearch, studentReload, router]);

  function clearAdminSession() {
    clearStoredAdminSession();
  }

  /** Downloads the current section as a CSV file that opens in Excel. Students are fetched in full (without photos). */
  async function exportSection() {
    setExporting(true);
    try {
      const stamp = localToday();
      if (isStudents) {
        const response = await fetch(`${API_BASE}/api/students`, {
          headers: { Authorization: `Bearer ${window.localStorage.getItem("educore-admin-token") ?? ""}` },
        });
        if (response.status === 401) {
          clearAdminSession();
          router.replace("/signin");
          throw new Error("Session expired. Please sign in again.");
        }
        const all = await readJson<Student[]>(response);
        if (!response.ok || !Array.isArray(all)) throw new Error("Could not load students for export.");
        downloadCsv(`students-${stamp}.csv`,
          ["Student ID", "Admission No.", "Name", "Class/Course", "Division", "Status", "Date of birth", "Phone", "Primary guardian", "Guardian phone", "Blood group", "City", "Updated"],
          all.map((student) => [student.id, student.admissionNo, student.name, student.course, student.division, student.status, student.dateOfBirth,
            student.phone, student.portalGuardianName, student.guardianPhone, student.bloodGroup, student.city, student.updated]));
        notify(`Exported ${all.length} student${all.length === 1 ? "" : "s"}.`);
      } else if (isTeachers) {
        downloadCsv(`teachers-${stamp}.csv`,
          ["Employee ID", "Name", "Subject", "Email", "Phone", "Qualification", "Joining date", "Class teacher", "Assigned class", "Division", "Status"],
          teachers.map((teacher) => [teacher.employeeId, teacher.name, teacher.subject, teacher.email, teacher.phone, teacher.qualification,
            teacher.joiningDate, teacher.isClassTeacher ? "Yes" : "No", teacher.assignedClass, teacher.division, teacher.status]));
        notify(`Exported ${teachers.length} teacher${teachers.length === 1 ? "" : "s"}.`);
      } else if (isCourses) {
        downloadCsv(`courses-${stamp}.csv`,
          ["Course", "Section", "Duration / hours", "Specialisation", "Divisions"],
          courses.map((course) => [course.name, course.section, course.duration, course.specialisation, (course.divisions ?? []).join(" | ")]));
        notify(`Exported ${courses.length} course${courses.length === 1 ? "" : "s"}.`);
      }
    } catch (error) {
      notify(error instanceof Error ? error.message : "Could not export.");
    } finally {
      setExporting(false);
    }
  }

  /** The list has no photos; View and Edit load the full record first. */
  async function withFullStudent(student: Student, open: (fullStudent: Student) => void | Promise<void>) {
    setOpeningStudentId(student.id);
    try {
      const response = await fetch(`${API_BASE}/api/students/${encodeURIComponent(student.id)}`, {
        headers: { Authorization: `Bearer ${window.localStorage.getItem("educore-admin-token") ?? ""}` },
      });
      if (response.status === 401) {
        clearAdminSession();
        router.replace("/signin");
        throw new Error("Session expired. Please sign in again.");
      }
      if (response.status === 404) {
        setStudentReload((count) => count + 1);
        throw new Error("This student no longer exists.");
      }
      if (!response.ok) throw new Error("Could not load the student record.");
      await open(await readJson<Student>(response));
    } catch (error) {
      notify(error instanceof Error ? error.message : "Could not load the student record.");
    } finally {
      setOpeningStudentId(null);
    }
  }

  // ?search= comes from the top search box; it changes while this page stays open.
  const searchParam = searchParams.get("search") ?? "";
  useEffect(() => {
    if (isStudents) setQuery(searchParam);
  }, [isStudents, searchParam]);

  /** Age from a YYYY-MM-DD birth date, e.g. "10 years 6 months" (or "5 months" for under one). */
  function getAge(dateOfBirth: string) {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateOfBirth ?? "");
    if (!match) return "";
    const [year, month, day] = match.slice(1).map(Number);
    const today = new Date();
    if (year < 1900 || new Date(year, month - 1, day) > today) return "";
    let months = (today.getFullYear() - year) * 12 + (today.getMonth() - (month - 1));
    if (today.getDate() < day) months -= 1;
    const years = Math.floor(months / 12);
    const rest = months % 12;
    const parts = [];
    if (years) parts.push(`${years} year${years === 1 ? "" : "s"}`);
    if (rest || !years) parts.push(`${rest} month${rest === 1 ? "" : "s"}`);
    return parts.join(" ");
  }

  function formatDate(date: string) {
    if (!date) return "Not provided";
    const [year, month, day] = date.split("-").map(Number);
    if (!year || !month || !day) return "Not provided";
    return new Date(year, month - 1, day).toLocaleDateString(undefined, {
      day: "2-digit",
      month: "short",
      year: "numeric",
    });
  }


  function getSchoolAddress(school: SchoolProfile) {
    return [
      school.addressLine1,
      school.addressLine2,
      [school.city, school.state, school.postalCode].filter(Boolean).join(", "),
      school.country,
    ].filter(Boolean).join(", ") || "Not provided";
  }

  async function openStudentCard(student: Student) {
    setViewStudent(student);
    setSchoolProfile(null);
    setSchoolProfileError("");
    setCardValidThrough("");
    const schoolId = student.schoolId ?? window.localStorage.getItem("educore-school-id");
    if (!schoolId) {
      setSchoolProfileError("School details are not linked to this student.");
      return;
    }

    setSchoolProfileLoading(true);
    try {
      const headers = { Authorization: `Bearer ${window.localStorage.getItem("educore-admin-token") ?? ""}` };
      const [response, academicsResponse] = await Promise.all([
        fetch(`${API_BASE}/api/schools/${encodeURIComponent(schoolId)}`, { headers }),
        fetch(`${API_BASE}/api/academics`, { headers }).catch(() => null),
      ]);
      if (response.status === 401) {
        clearAdminSession();
        router.replace("/signin");
        throw new Error("Session expired. Please sign in again.");
      }
      if (!response.ok) throw new Error("Unable to load school contact details.");
      // The card is valid until the end of the active academic year; without one, no date is printed.
      if (academicsResponse?.ok) setCardValidThrough(activeYearEnd(await readJson(academicsResponse)));
      setSchoolProfile(await readJson<SchoolProfile>(response));
    } catch (error) {
      setSchoolProfileError(error instanceof Error ? error.message : "Unable to load school contact details.");
    } finally {
      setSchoolProfileLoading(false);
    }
  }

  async function downloadStudentCard() {
    if (!viewStudent || !schoolProfile) {
      notify("School details must load before downloading the ID card.");
      return;
    }

    setDownloadingCard(true);
    try {
      const design = getDocumentDesigns(schoolProfile.documentDesigns).idCard;
      let logoDataUrl = design.showLogo ? schoolProfile.logoDataUrl : undefined;
      if (design.showLogo && !logoDataUrl) {
        const logoResponse = await fetch("/assets/nex1.png");
        if (!logoResponse.ok) throw new Error("Could not load the school logo for the ID card.");
        const logoBlob = await logoResponse.blob();
        logoDataUrl = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => typeof reader.result === "string"
            ? resolve(reader.result)
            : reject(new Error("Could not prepare the school logo."));
          reader.onerror = () => reject(new Error("Could not read the school logo."));
          reader.readAsDataURL(logoBlob);
        });
      }

      const schoolNameLines = wrapCardText(schoolProfile.institutionName, 22, 2);
      const schoolContactLines = design.showSchoolContact
        ? wrapCardText(
            `Address: ${getSchoolAddress(schoolProfile)} | Phone: ${schoolProfile.phone || "Not available"} | Mail: ${schoolProfile.email || "Not available"} | Website: ${schoolProfile.website || "Not provided"}`,
            46,
            3,
          )
        : [];
      const headerTextColor = design.template === "minimal" ? design.primaryColor : "#ffffff";
      const schoolNameSvg = schoolNameLines.map((line, index) =>
        `<text x="205" y="${92 + index * 21}" text-anchor="start" fill="${escapeXml(headerTextColor)}" font-family="${escapeXml(design.fontFamily)},sans-serif" font-size="18" font-weight="700">${escapeXml(line)}</text>`,
      ).join("");
      const schoolContactSvg = schoolContactLines.map((line, index) =>
        `<text x="205" y="${145 + index * 15}" text-anchor="start" fill="${escapeXml(headerTextColor)}" font-family="${escapeXml(design.fontFamily)},sans-serif" font-size="12">${escapeXml(line)}</text>`,
      ).join("");
      const cardTitleSvg = `<text x="205" y="42" text-anchor="start" fill="${escapeXml(headerTextColor)}" font-family="${escapeXml(design.fontFamily)},sans-serif" font-size="16" font-weight="700">${escapeXml(design.title)}</text><text x="205" y="61" text-anchor="start" fill="${escapeXml(headerTextColor)}" font-family="${escapeXml(design.fontFamily)},sans-serif" font-size="11">${escapeXml(design.subtitle)}</text>`;
      const cardHeaderSvg = design.template === "minimal"
        ? `<rect x="0" y="0" width="626" height="278" fill="#ffffff"/><rect x="0" y="0" width="626" height="12" fill="${escapeXml(design.accentColor)}"/><line x1="30" y1="270" x2="596" y2="270" stroke="${escapeXml(design.primaryColor)}" stroke-width="5"/>`
        : `<rect x="0" y="0" width="626" height="278" fill="${escapeXml(design.primaryColor)}"/><rect x="205" y="18" width="390" height="58" rx="8" fill="#091f50"/><path d="M0 232L626 132V278H0Z" fill="${escapeXml(design.accentColor)}"/>`;
      const studentNameLines = wrapCardText(viewStudent.name, 36, 2);
      const studentNameSvg = studentNameLines.map((line, index) =>
        `<text x="313" y="${552 + index * 27}" text-anchor="middle" fill="#1d3155" font-family="${escapeXml(design.fontFamily)},sans-serif" font-size="25" font-weight="700">${escapeXml(line)}</text>`,
      ).join("");
      const fields = [
        ["Student ID", viewStudent.id],
        ["Admission No.", viewStudent.admissionNo],
        ["Class/Course", viewStudent.course || "Not provided"],
        ["Division", viewStudent.division || "Not provided"],
        ["Date of Birth", formatDate(viewStudent.dateOfBirth)],
        ["Phone", viewStudent.phone || "Not provided"],
        ["Blood Group", viewStudent.bloodGroup || "Not provided"],
        ["Status", viewStudent.status],
      ];
      const rowY = 602;
      const detailsSvg = fields.map(([label, value], index) => {
        const column = index % 2;
        const row = Math.floor(index / 2);
        const x = column === 0 ? 48 : 327;
        const y = rowY + row * 56;
        return `<rect x="${x}" y="${y}" width="251" height="48" rx="7" fill="#ffffff" stroke="#dfe7f4"/><text x="${x + 12}" y="${y + 18}" fill="#7b8799" font-family="${escapeXml(design.fontFamily)},sans-serif" font-size="13" font-weight="700">${escapeXml(label.toUpperCase())}</text>${svgTextLines(value, x + 12, y + 38, 27, 15, 15, "#17345f", "start", 700, design.fontFamily)}`;
      }).join("");
      const footerY = 1005;
      // A real, scannable QR code (student ID and admission number), 56 px square with a white quiet zone.
      const qr = qrPath(studentQrText(viewStudent));
      const qrScale = 56 / (qr.size + 4);
      const qrSvg = `<g transform="translate(50 ${footerY - 6}) scale(${qrScale})"><rect width="${qr.size + 4}" height="${qr.size + 4}" fill="#ffffff"/><path transform="translate(2 2)" d="${qr.path}" fill="#1d3155"/></g>`;
      const photoSvg = viewStudent.photoDataUrl
        ? `<image href="${escapeXml(viewStudent.photoDataUrl)}" x="213" y="286" width="200" height="240" preserveAspectRatio="xMidYMid slice"/>`
        : `<circle cx="313" cy="406" r="120" fill="url(#photoGradient)"/><text x="313" y="432" text-anchor="middle" fill="#1d3155" font-family="${escapeXml(design.fontFamily)},sans-serif" font-size="76" font-weight="700">${escapeXml(nameInitials(viewStudent.name))}</text>`;
      const validThroughSvg = cardValidThrough
        ? `<text x="570" y="${footerY + 19}" text-anchor="end" fill="#667085" font-family="${escapeXml(design.fontFamily)},sans-serif" font-size="15" font-weight="700">VALID THROUGH</text><text x="570" y="${footerY + 43}" text-anchor="end" fill="${escapeXml(design.primaryColor)}" font-family="${escapeXml(design.fontFamily)},sans-serif" font-size="20" font-weight="700">${escapeXml(cardValidThrough)}</text>`
        : "";
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${idCardImageWidth}" height="${idCardImageHeight}" viewBox="0 0 ${idCardImageWidth} ${idCardImageHeight}">
        <defs>
          <linearGradient id="cardBackground" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#fff"/><stop offset="1" stop-color="#eaf0fc"/></linearGradient>
          <linearGradient id="photoGradient" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#dce9f8"/><stop offset="1" stop-color="#aebfd7"/></linearGradient>
          <clipPath id="cardClip"><rect x="1" y="1" width="624" height="1061" rx="30"/></clipPath>
          <clipPath id="photoClip"><circle cx="313" cy="406" r="120"/></clipPath>
        </defs>
        <rect x="1" y="1" width="624" height="1061" rx="30" fill="url(#cardBackground)" stroke="#d7e1f2" stroke-width="2"/>
        <g clip-path="url(#cardClip)">
          ${cardHeaderSvg}
          ${cardTitleSvg}
          ${logoDataUrl ? `<circle cx="105" cy="139" r="82" fill="#ffffff"/><image href="${escapeXml(logoDataUrl)}" x="34" y="68" width="142" height="142" preserveAspectRatio="xMidYMid meet"/>` : ""}
          ${schoolNameSvg}
          ${schoolContactSvg}
          <g clip-path="url(#photoClip)">${photoSvg}</g>
          <circle cx="313" cy="406" r="120" fill="none" stroke="#91b7ff" stroke-width="10"/>
          ${studentNameSvg}
          ${detailsSvg}
          ${qrSvg}
          ${validThroughSvg}
          ${svgTextLines(design.footer, 56, footerY + 65, 68, 14, 12, "#667085", "start", 600, design.fontFamily)}
        </g>
      </svg>`;
      const svgUrl = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml;charset=utf-8" }));
      try {
        const image = new window.Image();
        image.src = svgUrl;
        await image.decode();
        const canvas = document.createElement("canvas");
        canvas.width = idCardImageWidth;
        canvas.height = idCardImageHeight;
        const context = canvas.getContext("2d");
        if (!context) throw new Error("Could not prepare the ID card image.");
        context.drawImage(image, 0, 0, idCardImageWidth, idCardImageHeight);
        const jpeg = await new Promise<Blob>((resolve, reject) => {
          canvas.toBlob((blob) => blob
            ? resolve(blob)
            : reject(new Error("Could not create the ID card JPG.")), "image/jpeg", 0.95);
        });
        const downloadBlob = await addJpegDpi(jpeg, 300);
        const downloadUrl = URL.createObjectURL(downloadBlob);
        const link = document.createElement("a");
        const safeStudentName = viewStudent.name.trim().replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "") || "student";
        link.href = downloadUrl;
        link.download = `${safeStudentName}-id-card.jpg`;
        document.body.appendChild(link);
        link.click();
        link.remove();
        window.setTimeout(() => URL.revokeObjectURL(downloadUrl), 1000);
      } finally {
        URL.revokeObjectURL(svgUrl);
      }
      notify("ID card JPG downloaded at 300 DPI.");
    } catch (error) {
      notify(error instanceof Error ? error.message : "Could not download the ID card.");
    } finally {
      setDownloadingCard(false);
    }
  }

  function notify(message: string) {
    setToast(message);
    // One timer at a time, so an older toast's timer cannot hide a newer one; long messages stay longer.
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(""), Math.max(2400, message.length * 60));
  }

  function openAddStudent() {
    setSelectedStudent(null);
    setStudentDetails(emptyDetails);
    setAdmissionNo("");
    setStudentStatus("Active");
    setPortalCredentials(null);
    setStudentModal("add");
  }

  function openAddCourse() {
    setSelectedCourse(null);
    setCourseDetails(emptyCourse);
    setCourseModal("add");
  }

  function openAddTeacher() {
    setSelectedTeacher(null);
    setTeacherDetails(emptyTeacher);
    setTeacherModal("add");
  }

  function openEditTeacher(teacher: Teacher) {
    setSelectedTeacher(teacher);
    setTeacherDetails({
      name: teacher.name,
      employeeId: teacher.employeeId,
      subject: teacher.subject,
      email: teacher.email,
      phone: teacher.phone,
      qualification: teacher.qualification,
      joiningDate: teacher.joiningDate,
      isClassTeacher: teacher.isClassTeacher,
      assignedClass: teacher.assignedClass,
      division: teacher.division,
      password: "",
      status: teacher.status,
    });
    setTeacherModal("edit");
  }

  async function saveTeacher(event: React.FormEvent) {
    event.preventDefault();
    const endpoint = teacherModal === "edit"
      ? `${API_BASE}/api/teachers/${selectedTeacher?.id}`
      : `${API_BASE}/api/teachers`;
    try {
      const response = await fetch(endpoint, {
        method: teacherModal === "edit" ? "PATCH" : "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${window.localStorage.getItem("educore-admin-token") ?? ""}`,
        },
        body: JSON.stringify(teacherDetails),
      });
      const result = await readJson(response);
      if (!response.ok) {
        const message = typeof result.message === "string" ? result.message : "Could not save teacher";
        throw new Error(message);
      }
      const saved = result as Teacher;
      setTeachers((current) => teacherModal === "edit"
        ? current.map((teacher) => teacher.id === saved.id ? saved : teacher)
        : [saved, ...current]);
      notify(teacherModal === "edit" ? "Teacher updated successfully" : "Teacher added successfully");
      setTeacherModal(null);
    } catch (error) {
      notify(error instanceof Error ? error.message : "Could not save teacher");
    }
  }

  async function confirmDeleteTeacher() {
    if (!deleteTeacher) return;
    try {
      const response = await fetch(`${API_BASE}/api/teachers/${deleteTeacher.id}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${window.localStorage.getItem("educore-admin-token") ?? ""}` },
      });
      if (!response.ok) throw new Error(apiErrorMessage(await readJson(response), "Could not delete teacher"));
      setTeachers((current) => current.filter((teacher) => teacher.id !== deleteTeacher.id));
      notify("Teacher deleted successfully");
      setDeleteTeacher(null);
    } catch (error) {
      notify(error instanceof Error ? error.message : "Could not delete teacher");
    }
  }

  function openEditCourse(course: Course) {
    setSelectedCourse(course);
    setCourseDetails({
      name: course.name,
      section: course.section ?? "Other",
      duration: course.duration,
      specialisation: course.specialisation,
      divisions: course.divisions?.length ? [...course.divisions] : [""],
    });
    setCourseModal("edit");
  }

  async function saveCourse(event: React.FormEvent) {
    event.preventDefault();
    const endpoint = courseModal === "edit"
      ? `${API_BASE}/api/courses/${selectedCourse?.id}`
      : `${API_BASE}/api/courses`;
    try {
      const response = await fetch(endpoint, {
        method: courseModal === "edit" ? "PATCH" : "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${window.localStorage.getItem("educore-admin-token") ?? ""}`,
        },
        body: JSON.stringify({
          ...courseDetails,
          divisions: courseDetails.divisions.map((division) => division.trim()).filter(Boolean),
        }),
      });
      const result = await readJson(response);
      if (!response.ok) {
        const message = typeof result.message === "string" ? result.message : "Could not save course";
        throw new Error(message);
      }
      const saved = result as Course;
      setCourses((current) => courseModal === "edit"
        ? current.map((course) => course.id === saved.id ? saved : course)
        : [saved, ...current]);
      notify(courseModal === "edit" ? "Course updated successfully" : "Course created successfully");
      setCourseModal(null);
    } catch (error) {
      notify(error instanceof Error ? error.message : "Could not save course");
    }
  }

  async function confirmDeleteCourse() {
    if (!deleteCourse) return;
    try {
      const response = await fetch(`${API_BASE}/api/courses/${deleteCourse.id}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${window.localStorage.getItem("educore-admin-token") ?? ""}` },
      });
      if (!response.ok) throw new Error(apiErrorMessage(await readJson(response), "Could not delete course"));
      setCourses((current) => current.filter((course) => course.id !== deleteCourse.id));
      notify("Course deleted successfully");
      setDeleteCourse(null);
    } catch (error) {
      notify(error instanceof Error ? error.message : "Could not delete course");
    }
  }

  function openEditStudent(student: Student) {
    setSelectedStudent(student);
    setStudentDetails({
      ...emptyDetails,
      ...student,
      portalGuardianName: student.portalGuardianName || student.guardianName || student.motherName || student.fatherName || "",
      guardianPhone: student.guardianPhone || "",
      guardianIsOther: Boolean(student.guardianIsOther),
      hasDisability: Boolean(student.hasDisability),
    });
    setAdmissionNo(student.admissionNo);
    setStudentStatus(student.status);
    setStudentModal("edit");
  }

  function uploadStudentPhoto(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      notify("Choose a JPG, PNG, or WebP image");
      event.target.value = "";
      return;
    }
    if (file.size > PHOTO_UPLOAD_LIMIT_BYTES) {
      notify("Photo must be 15 MB or smaller");
      event.target.value = "";
      return;
    }
    event.target.value = "";
    shrinkStudentPhoto(file)
      .then((photoDataUrl) => setStudentDetails((current) => ({ ...current, photoDataUrl })))
      .catch(() => notify("Could not read the selected photo. Try a different JPG, PNG, or WebP image."));
  }

  async function saveStudent(event: React.FormEvent) {
    event.preventDefault();
    const name = [studentDetails.firstName, studentDetails.middleName, studentDetails.lastName].filter(Boolean).join(" ");
    const payload = {
      ...studentDetails,
      guardianName: studentDetails.guardianIsOther ? studentDetails.guardianName : "",
      disabilityDetails: studentDetails.hasDisability ? studentDetails.disabilityDetails : "",
      name,
      admissionNo,
      status: studentStatus,
    };
    const endpoint = studentModal === "edit" ? `${API_BASE}/api/students/${selectedStudent?.id}` : `${API_BASE}/api/students`;
    const method = studentModal === "edit" ? "PATCH" : "POST";
    try {
      const response = await fetch(endpoint, {
        method,
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${window.localStorage.getItem("educore-admin-token") ?? ""}`,
        },
        body: JSON.stringify(payload),
      });
      if (response.status === 401) {
        clearAdminSession();
        router.replace("/signin");
        throw new Error("Session expired. Please sign in again.");
      }
      if (!response.ok) throw new Error(apiErrorMessage(await readJson(response), "Could not save the student"));
      const result = await readJson<{ id?: string; student?: Student; portalCredentials?: PortalCredentials }>(response);
      const saved = studentModal === "edit" ? result as Student : result.student;
      if (!saved) throw new Error("The server did not return the saved student record");
      if (studentModal === "add") setStudentPage(1);
      setStudentReload((count) => count + 1);
      notify(studentModal === "edit" ? "Student updated successfully" : "Student added successfully");
      if (studentModal === "add" && result.portalCredentials) setPortalCredentials(result.portalCredentials);
    } catch (error) {
      notify(error instanceof Error ? error.message : "Could not save student. Please try again.");
      return;
    }
    setStudentModal(null);
  }

  function buildPortalCredentialsPdf() {
    if (!portalCredentials) return null;
    const pdf = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
    const lines = [
      "STUDENT & PARENT PORTAL LOGIN DETAILS",
      "",
      "STUDENT ACCOUNT",
      `Name: ${portalCredentials.student.name}`,
      `Username: ${portalCredentials.student.username}`,
      `Temporary password: ${portalCredentials.student.temporaryPassword}`,
      `Status: ${portalCredentials.student.status}`,
      `Login URL: ${window.location.origin}${portalCredentials.student.loginUrl}`,
      "",
      "PARENT ACCOUNT",
      `Name: ${portalCredentials.parent.name}`,
      `Username: ${portalCredentials.parent.username}`,
      ...(portalCredentials.parent.temporaryPassword
        ? [`Temporary password: ${portalCredentials.parent.temporaryPassword}`]
        : ["Existing parent account linked; password not regenerated."]),
      `Status: ${portalCredentials.parent.status}`,
      `Login URL: ${window.location.origin}${portalCredentials.parent.loginUrl}`,
      "",
      "Change temporary passwords immediately after first sign-in.",
    ];
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(11);
    pdf.text(lines, 16, 20, { lineHeightFactor: 1.65 });
    return pdf;
  }

  function downloadPortalCredentials() {
    const pdf = buildPortalCredentialsPdf();
    if (!pdf) return;
    pdf.save(`portal-login-${admissionNo || "student"}.pdf`);
  }

  function printPortalCredentials() {
    const pdf = buildPortalCredentialsPdf();
    if (!pdf) return;
    pdf.autoPrint();
    const url = URL.createObjectURL(pdf.output("blob"));
    const printWindow = window.open(url, "_blank");
    if (!printWindow) {
      URL.revokeObjectURL(url);
      notify("Allow pop-ups from this app to print the login PDF.");
      return;
    }
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
  }

  async function confirmDelete() {
    if (!deleteStudent) return;
    try {
      const response = await fetch(`${API_BASE}/api/students/${deleteStudent.id}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${window.localStorage.getItem("educore-admin-token") ?? ""}` },
      });
      if (response.status === 401) {
        clearAdminSession();
        router.replace("/signin");
        throw new Error("Session expired. Please sign in again.");
      }
      if (!response.ok) throw new Error(apiErrorMessage(await readJson(response), "Could not delete the student"));
    } catch (error) {
      notify(error instanceof Error ? error.message : "Could not delete student. Please try again.");
      return;
    }
    setStudentReload((count) => count + 1);
    notify("Student deleted successfully");
    setDeleteStudent(null);
  }

  if (!sessionReady) return null;
  const idCardDesign = getDocumentDesigns(schoolProfile?.documentDesigns).idCard;

  return (
    <main className={styles.sectionPage}>
      <header className={styles.sectionHeader}>
        <button onClick={() => router.push("/dashboard")} aria-label="Back to dashboard"><ArrowLeft size={18} /></button>
        <div><p>School ERP</p><h1>{title}</h1></div>
        {!isSettings && <button className={styles.primaryButton} onClick={() => isStudents ? openAddStudent() : isCourses ? openAddCourse() : openAddTeacher()}><Plus size={16} /> Add {title}</button>}
      </header>
      {!isSettings && (
        <section className={styles.sectionToolbar}>
          <div className={styles.search}>
            <Search size={18} />
            <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder={`Search ${title.toLowerCase()}...`} />
          </div>
          <button onClick={() => { void exportSection(); }} className={styles.secondaryButton} disabled={exporting}>{exporting ? "Exporting..." : "Export CSV"}</button>
        </section>
      )}
      {portalCredentials && (
        // Temporary passwords are shown only here, so the dialog closes only with its own buttons.
        <div className={styles.modalBackdrop} role="presentation">
          <section className={`${styles.modal} ${styles.credentialsModal}`} role="dialog" aria-modal="true" aria-labelledby="portal-credentials-title" onMouseDown={(event) => event.stopPropagation()}>
            <div className={styles.modalHeader}>
              <div><h2 id="portal-credentials-title">Student &amp; Parent Portal Login Details</h2><p>Temporary passwords are shown only now. Share them securely and ask users to change them on first sign-in.</p></div>
              <button type="button" className={styles.modalClose} onClick={() => setPortalCredentials(null)} aria-label="Close">×</button>
            </div>
            <div className={styles.formSection}>
              <h3>Student account</h3>
              <p><strong>{portalCredentials.student.name}</strong> · {portalCredentials.student.status}</p>
              <p>Username: <strong>{portalCredentials.student.username}</strong></p>
              <p>Temporary password: <strong>{portalCredentials.student.temporaryPassword}</strong></p>
              <p>Login: <a href={portalCredentials.student.loginUrl}>{portalCredentials.student.loginUrl}</a></p>
            </div>
            <div className={styles.formSection}>
              <h3>Parent account</h3>
              <p><strong>{portalCredentials.parent.name}</strong> · {portalCredentials.parent.status}</p>
              <p>Username: <strong>{portalCredentials.parent.username}</strong></p>
              {portalCredentials.parent.temporaryPassword
                ? <p>Temporary password: <strong>{portalCredentials.parent.temporaryPassword}</strong></p>
                : <p>This guardian already has a parent portal account; the student has been linked to it. No password was regenerated.</p>}
              <p>Login: <a href={portalCredentials.parent.loginUrl}>{portalCredentials.parent.loginUrl}</a></p>
            </div>
            <div className={styles.modalActions}>
              <button type="button" className={styles.secondaryButton} onClick={downloadPortalCredentials}>Download PDF</button>
              <button type="button" className={styles.secondaryButton} onClick={printPortalCredentials}>Print login details</button>
              <button type="button" className={styles.primaryButton} onClick={() => setPortalCredentials(null)}>Done</button>
            </div>
          </section>
        </div>
      )}
      {isSettings ? <SchoolSettings /> : (
      <section className={styles.sectionTable}>
        {isStudents ? (
          <>
            <div className={`${styles.tableHead} ${styles.studentTableHead}`}><strong>Student</strong><strong>Class / Division</strong><strong>Admission No.</strong><strong>Age</strong><strong>Status</strong><strong>Updated</strong><strong>Actions</strong></div>
            {students
              .map((student) => (
                <div className={`${styles.tableRow} ${styles.studentTableRow}`} key={student.id}>
                  <div className={styles.studentIdentity}>
                    <div className={styles.studentAvatar}>{nameInitials(student.name)}</div>
                    <div>
                      <strong>{student.name}</strong>
                      <span>{student.id}</span>
                    </div>
                  </div>
                  <span>{student.course ? `${student.course}${student.division ? ` · ${student.division}` : ""}` : "—"}</span>
                  <span>{student.admissionNo}</span>
                  <span>{getAge(student.dateOfBirth) || "—"}</span>
                  <span><i className={student.status === "Active" ? styles.statusActive : styles.statusPending}>{student.status}</i></span>
                  <span>{formatUpdated(student.updated)}</span>
                  <div className={styles.rowActions}>
                    <button className={styles.viewAction} disabled={openingStudentId === student.id} onClick={() => { void withFullStudent(student, openStudentCard); }}>View</button>
                    <button className={styles.editAction} disabled={openingStudentId === student.id} onClick={() => { void withFullStudent(student, openEditStudent); }}>Edit</button>
                    <button className={styles.deleteAction} onClick={() => setDeleteStudent({ id: student.id, name: student.name })}>Delete</button>
                  </div>
                </div>
              ))}
            {studentLoadError ? (
              <div className={styles.emptyRow}>{studentLoadError}</div>
            ) : students.length === 0 && (
              <div className={styles.emptyRow}>
                {studentsLoading ? "Loading students..." : studentSearch ? "No students match your search." : "No students added yet."}
              </div>
            )}
            {!studentLoadError && studentTotal > 0 && (
              <nav className={styles.pagination} aria-label="Student pages">
                <span>
                  Showing {((studentPage - 1) * STUDENT_PAGE_SIZE + 1).toLocaleString("en-IN")}–{Math.min(studentPage * STUDENT_PAGE_SIZE, studentTotal).toLocaleString("en-IN")} of {studentTotal.toLocaleString("en-IN")} students
                </span>
                <div>
                  <button type="button" onClick={() => setStudentPage(1)} disabled={studentPage === 1 || studentsLoading}>First</button>
                  <button type="button" onClick={() => setStudentPage((page) => Math.max(1, page - 1))} disabled={studentPage === 1 || studentsLoading}>Previous</button>
                  <strong>Page {studentPage.toLocaleString("en-IN")} of {Math.max(1, Math.ceil(studentTotal / STUDENT_PAGE_SIZE)).toLocaleString("en-IN")}</strong>
                  <button type="button" onClick={() => setStudentPage((page) => page + 1)} disabled={studentPage * STUDENT_PAGE_SIZE >= studentTotal || studentsLoading}>Next</button>
                  <button type="button" onClick={() => setStudentPage(Math.max(1, Math.ceil(studentTotal / STUDENT_PAGE_SIZE)))} disabled={studentPage * STUDENT_PAGE_SIZE >= studentTotal || studentsLoading}>Last</button>
                </div>
              </nav>
            )}
          </>
        ) : isTeachers ? (
          <>
            <div className={`${styles.tableHead} ${styles.teacherTableHead}`}><strong>Teacher</strong><strong>Subject</strong><strong>Qualification</strong><strong>Class teacher of</strong><strong>Email</strong><strong>Phone</strong><strong>Status</strong><strong>Actions</strong></div>
            {teachers
              .filter((teacher) => `${teacher.name} ${teacher.employeeId} ${teacher.subject} ${teacher.email} ${teacher.assignedClass} ${teacher.division}`.toLowerCase().includes(query.toLowerCase()))
              .map((teacher) => (
                <div className={`${styles.tableRow} ${styles.teacherTableRow}`} key={teacher.id}>
                  <div className={styles.studentIdentity}>
                    <div className={styles.studentAvatar}>{nameInitials(teacher.name)}</div>
                    <div>
                      <strong>{teacher.name}</strong>
                      <span>{teacher.employeeId}</span>
                    </div>
                  </div>
                  <span title={teacher.subject}>{teacher.subject}</span>
                  <span title={teacher.qualification}>{teacher.qualification || "—"}</span>
                  <span>{teacher.isClassTeacher ? `${teacher.assignedClass}${teacher.division ? ` · ${teacher.division}` : ""}` : "—"}</span>
                  <span title={teacher.email}>{teacher.email}</span>
                  <span>{teacher.phone}</span>
                  <span><i className={teacher.status === "Active" ? styles.statusActive : styles.statusPending}>{teacher.status}</i></span>
                  <div className={styles.rowActions}>
                    <button className={styles.editAction} onClick={() => openEditTeacher(teacher)}>Edit</button>
                    <button className={styles.deleteAction} onClick={() => setDeleteTeacher({ id: teacher.id, name: teacher.name })}>Delete</button>
                  </div>
                </div>
              ))}
            {teacherLoadError ? (
              <div className={styles.emptyRow}>{teacherLoadError}</div>
            ) : teachers.filter((teacher) => `${teacher.name} ${teacher.employeeId} ${teacher.subject} ${teacher.email} ${teacher.assignedClass} ${teacher.division}`.toLowerCase().includes(query.toLowerCase())).length === 0 && (
              <div className={styles.emptyRow}>No teachers found. Add a teacher to get started.</div>
            )}
          </>
        ) : isCourses ? (
          <>
            <div className={`${styles.tableHead} ${styles.courseTableHead}`}><strong>Class / course</strong><strong>Section</strong><strong>Divisions</strong><strong>Duration / Hours</strong><strong>Specialisation</strong><strong>Updated</strong><strong>Actions</strong></div>
            {courses
              .filter((course) => `${course.name} ${course.section} ${course.duration} ${course.specialisation}`.toLowerCase().includes(query.toLowerCase()))
              .map((course) => (
                <div className={`${styles.tableRow} ${styles.courseTableRow}`} key={course.id}>
                  <strong title={course.name}>{course.name}</strong>
                  <span>{course.section || "—"}</span>
                  <span title={course.divisions?.join(", ")}>{course.divisions?.length ? course.divisions.join(", ") : "—"}</span>
                  <span title={course.duration}>{course.duration}</span>
                  <span title={course.specialisation}>{course.specialisation}</span>
                  <span>{formatUpdated(course.updated)}</span>
                  <div className={styles.rowActions}>
                    <button className={styles.editAction} onClick={() => openEditCourse(course)}>Edit</button>
                    <button className={styles.deleteAction} onClick={() => setDeleteCourse({ id: course.id, name: course.name })}>Delete</button>
                  </div>
                </div>
              ))}
            {courses.filter((course) => `${course.name} ${course.duration} ${course.specialisation}`.toLowerCase().includes(query.toLowerCase())).length === 0 && (
              <div className={styles.emptyRow}>No courses match your search.</div>
            )}
          </>
        ) : null}
      </section>
      )}
      {teacherModal && (
        <div className={styles.modalBackdrop} role="presentation">
          <form className={`${styles.modal} ${styles.teacherForm}`} onSubmit={saveTeacher} onMouseDown={(event) => event.stopPropagation()}>
            <div className={styles.modalHeader}>
              <div><h2>{teacherModal === "edit" ? "Edit teacher" : "Add teacher"}</h2><p>Enter the teacher&apos;s employment and contact details</p></div>
              <button type="button" className={styles.modalClose} onClick={() => { if (confirmDiscard()) setTeacherModal(null); }} aria-label="Close">×</button>
            </div>
            <div className={styles.formGrid}>
              <label>Full name<input required maxLength={120} value={teacherDetails.name} onChange={(event) => setTeacherDetails({ ...teacherDetails, name: event.target.value })} /></label>
              <label>Employee ID<input required maxLength={120} value={teacherDetails.employeeId} onChange={(event) => setTeacherDetails({ ...teacherDetails, employeeId: event.target.value })} placeholder="e.g. TCH-2026-001" /></label>
              <label>Subject / Department<input required maxLength={120} value={teacherDetails.subject} onChange={(event) => setTeacherDetails({ ...teacherDetails, subject: event.target.value })} placeholder="e.g. Mathematics" /></label>
              <label>Email<input required type="email" maxLength={120} value={teacherDetails.email} onChange={(event) => setTeacherDetails({ ...teacherDetails, email: event.target.value })} /></label>
              <PhoneInput className={styles.formWide} label="Phone" required value={teacherDetails.phone} onChange={(phone) => setTeacherDetails((current) => ({ ...current, phone }))} placeholder="Phone number" />
              <label>Qualification<input required maxLength={120} value={teacherDetails.qualification} onChange={(event) => setTeacherDetails({ ...teacherDetails, qualification: event.target.value })} placeholder="e.g. M.Sc., B.Ed." /></label>
              <label>Joining date<input type="date" value={teacherDetails.joiningDate} onChange={(event) => setTeacherDetails({ ...teacherDetails, joiningDate: event.target.value })} /></label>
              <label>Status<select value={teacherDetails.status} onChange={(event) => setTeacherDetails({ ...teacherDetails, status: event.target.value as "Active" | "Pending" })}><option>Active</option><option>Pending</option></select></label>
            </div>
            <label className={styles.teacherResponsibility}>
              <input type="checkbox" checked={teacherDetails.isClassTeacher} onChange={(event) => setTeacherDetails({
                ...teacherDetails,
                isClassTeacher: event.target.checked,
                assignedClass: event.target.checked ? teacherDetails.assignedClass : "",
                division: event.target.checked ? teacherDetails.division : "",
                password: event.target.checked ? teacherDetails.password : "",
              })} />
              Class teacher responsibility
            </label>
            {teacherDetails.isClassTeacher && (
              <div className={styles.formGrid}>
                <label>Class<select required value={teacherDetails.assignedClass} onChange={(event) => setTeacherDetails({ ...teacherDetails, assignedClass: event.target.value, division: matchDivision(courses, event.target.value, teacherDetails.division) })}>
                  <option value="">Select a class</option>
                  {courses.map((course) => <option key={course.id} value={course.name}>{course.name}</option>)}
                </select></label>
                <label>Division<select required value={teacherDetails.division} disabled={!teacherDetails.assignedClass} onChange={(event) => setTeacherDetails({ ...teacherDetails, division: event.target.value })}>
                  <option value="">{teacherDetails.assignedClass ? "Select a division" : "Select a class first"}</option>
                  {divisionsOf(courses, teacherDetails.assignedClass).map((division) => <option key={division} value={division}>{division}</option>)}
                </select></label>
                <label className={styles.formWide}>Teacher login password<input
                  type="password"
                  autoComplete="new-password"
                  minLength={8}
                  maxLength={128}
                  required={teacherModal === "add"}
                  value={teacherDetails.password}
                  onChange={(event) => setTeacherDetails({ ...teacherDetails, password: event.target.value })}
                  placeholder={teacherModal === "edit" ? "Leave blank to keep current password" : "At least 8 characters"}
                /></label>
              </div>
            )}
            <div className={styles.modalActions}>
              <button type="button" className={styles.secondaryButton} onClick={() => { if (confirmDiscard()) setTeacherModal(null); }}>Cancel</button>
              <button type="submit" className={styles.primaryButton}>{teacherModal === "edit" ? "Save changes" : "Add teacher"}</button>
            </div>
          </form>
        </div>
      )}
      {deleteTeacher && (
        <div className={styles.modalBackdrop} role="presentation" onMouseDown={() => setDeleteTeacher(null)}>
          <div className={styles.modal} role="dialog" aria-modal="true" aria-label="Delete teacher" onMouseDown={(event) => event.stopPropagation()}>
            <div className={styles.modalHeader}><div><h2>Delete teacher</h2><p>Are you sure you want to delete {deleteTeacher.name}?</p></div></div>
            <div className={styles.modalActions}>
              <button type="button" className={styles.secondaryButton} onClick={() => setDeleteTeacher(null)}>Cancel</button>
              <button type="button" className={styles.dangerButton} onClick={() => { void confirmDeleteTeacher(); }}>Delete teacher</button>
            </div>
          </div>
        </div>
      )}
      {courseModal && (
        <div className={styles.modalBackdrop} role="presentation">
          <form className={`${styles.modal} ${styles.courseModal}`} onSubmit={saveCourse} onMouseDown={(event) => event.stopPropagation()}>
            <div className={styles.modalHeader}>
              <div><h2>{courseModal === "edit" ? "Edit course" : "Add class / course"}</h2><p>Create a course for student enrolment</p></div>
              <button type="button" className={styles.modalClose} onClick={() => { if (confirmDiscard()) setCourseModal(null); }} aria-label="Close">×</button>
            </div>
            <label>Course name<input required maxLength={120} value={courseDetails.name} onChange={(event) => setCourseDetails({ ...courseDetails, name: event.target.value })} placeholder="e.g. Computer Science" /></label>
            <label>School section<select required value={courseDetails.section} onChange={(event) => setCourseDetails({ ...courseDetails, section: event.target.value })}><option value="">Select a school section</option>{courseSections.map((section) => <option key={section} value={section}>{section}</option>)}</select></label>
            <label>Duration / Hours of class<input required maxLength={120} value={courseDetails.duration} onChange={(event) => setCourseDetails({ ...courseDetails, duration: event.target.value })} placeholder="e.g. 2 years / 4 hours weekly" /></label>
            <label>Specialisation<input required maxLength={120} value={courseDetails.specialisation} onChange={(event) => setCourseDetails({ ...courseDetails, specialisation: event.target.value })} placeholder="e.g. Data Science" /></label>
            <div className={styles.divisionEditor}>
              <div className={styles.divisionEditorHeading}>
                <div><strong>Divisions</strong><span>Add each division separately for timetable and exam selection.</span></div>
                <button type="button" className={styles.secondaryButton} onClick={() => setCourseDetails({ ...courseDetails, divisions: [...courseDetails.divisions, ""] })}><Plus size={14} /> Add division</button>
              </div>
              {courseDetails.divisions.map((division, index) => (
                <div className={styles.divisionEditorRow} key={`division-${index}`}>
                  <label>Division {index + 1}<input required maxLength={40} value={division} onChange={(event) => setCourseDetails({
                    ...courseDetails,
                    divisions: courseDetails.divisions.map((item, itemIndex) => itemIndex === index ? event.target.value : item),
                  })} placeholder="e.g. A" /></label>
                  <button type="button" className={styles.deleteAction} onClick={() => setCourseDetails({
                    ...courseDetails,
                    divisions: courseDetails.divisions.length === 1
                      ? [""]
                      : courseDetails.divisions.filter((_, itemIndex) => itemIndex !== index),
                  })} aria-label={`Remove division ${index + 1}`}>Remove</button>
                </div>
              ))}
              {!courseDetails.divisions.length && <p className={styles.divisionEditorEmpty}>No divisions added. Classes without divisions cannot be selected in the timetable.</p>}
            </div>
            <div className={styles.modalActions}>
              <button type="button" className={styles.secondaryButton} onClick={() => { if (confirmDiscard()) setCourseModal(null); }}>Cancel</button>
              <button type="submit" className={styles.primaryButton}>{courseModal === "edit" ? "Save changes" : "Create course"}</button>
            </div>
          </form>
        </div>
      )}
      {deleteCourse && (
        <div className={styles.modalBackdrop} role="presentation" onMouseDown={() => setDeleteCourse(null)}>
          <div className={styles.modal} role="dialog" aria-modal="true" aria-label="Delete course" onMouseDown={(event) => event.stopPropagation()}>
            <div className={styles.modalHeader}><div><h2>Delete course</h2><p>Are you sure you want to delete {deleteCourse.name}?</p></div></div>
            <div className={styles.modalActions}>
              <button type="button" className={styles.secondaryButton} onClick={() => setDeleteCourse(null)}>Cancel</button>
              <button type="button" className={styles.dangerButton} onClick={() => { void confirmDeleteCourse(); }}>Delete course</button>
            </div>
          </div>
        </div>
      )}
      {viewStudent && (
        <div className={styles.modalBackdrop} role="presentation" onMouseDown={() => setViewStudent(null)}>
          <div className={styles.idCardModal} role="dialog" aria-modal="true" aria-label={`Student ID card for ${viewStudent.name}`} onMouseDown={(event) => event.stopPropagation()}>
            <div className={styles.idCardToolbar}>
                <div><h2>Student ID Card</h2><p>{schoolProfileError || (schoolProfileLoading ? "Loading school details..." : "5.3 × 9 cm · JPG at 300 DPI")}</p></div>
              <div>
                <button className={styles.secondaryButton} onClick={() => window.print()}>Print</button>
                <button className={styles.secondaryButton} disabled={!schoolProfile || schoolProfileLoading || downloadingCard} onClick={() => { void downloadStudentCard(); }}>{downloadingCard ? "Preparing..." : "Download JPG"}</button>
                <button className={styles.modalClose} onClick={() => setViewStudent(null)} aria-label="Close">×</button>
              </div>
            </div>
            <div className={styles.idCard}>
              <div
                className={styles.idCardHeader}
                data-template={idCardDesign.template}
                style={{
                  backgroundColor: idCardDesign.template === "minimal" ? "#fff" : idCardDesign.primaryColor,
                  color: idCardDesign.template === "minimal" ? idCardDesign.primaryColor : "#fff",
                  fontFamily: idCardDesign.fontFamily,
                  borderBottom: `4px solid ${idCardDesign.accentColor}`,
                }}
              >
                {idCardDesign.showLogo && <div className={styles.idSchoolMark}><Image src={schoolProfile?.logoDataUrl || "/assets/nex1.png"} width={100} height={24} unoptimized alt={schoolProfile ? `${schoolProfile.institutionName} logo` : "School logo"} /></div>}
                <div className={styles.idSchoolInfo}>
                  <span>{idCardDesign.title}</span>
                  <strong>{schoolProfile?.institutionName ?? (schoolProfileLoading ? "Loading school details..." : "School details unavailable")}</strong>
                  <span>{idCardDesign.subtitle}</span>
                  {idCardDesign.showSchoolContact && <>
                    <span className={styles.idSchoolAddress}>Address: {schoolProfile ? getSchoolAddress(schoolProfile) : "Not available"}</span>
                    <span>Phone: {schoolProfile?.phone || "Not available"} · Mail ID: {schoolProfile?.email || "Not available"}</span>
                    <span>Website: {schoolProfile?.website || "Not provided"}</span>
                  </>}
                </div>
              </div>
              <div className={styles.idCardBody}>
                <div className={styles.demoPhoto} role="img" aria-label={viewStudent.photoDataUrl ? `Photo of ${viewStudent.name}` : `${viewStudent.name} has no photo`}>
                  {viewStudent.photoDataUrl ? (
                    <img className={styles.idStudentPhoto} src={viewStudent.photoDataUrl} alt={`${viewStudent.name}'s student photo`} />
                  ) : (
                    <span className={styles.photoInitials}>{nameInitials(viewStudent.name)}</span>
                  )}
                </div>
                <div className={styles.idCardDetails}>
                  <h3>{viewStudent.name}</h3>
                  <dl>
                    <div><dt>Student ID</dt><dd>{viewStudent.id}</dd></div>
                    <div><dt>Admission No.</dt><dd>{viewStudent.admissionNo}</dd></div>
                    <div><dt>Class/Course</dt><dd>{viewStudent.course || "Not provided"}</dd></div>
                    <div><dt>Division</dt><dd>{viewStudent.division || "Not provided"}</dd></div>
                    <div><dt>Date of Birth</dt><dd>{formatDate(viewStudent.dateOfBirth)}</dd></div>
                    <div><dt>Phone</dt><dd>{viewStudent.phone || "Not provided"}</dd></div>
                    <div><dt>Blood Group</dt><dd>{viewStudent.bloodGroup || "Not provided"}</dd></div>
                    <div><dt>Status</dt><dd className={viewStudent.status === "Active" ? styles.idActive : styles.idPending}>{viewStudent.status}</dd></div>
                  </dl>
                </div>
              </div>
              <div className={styles.idCardFooter}>
                {(() => {
                  const qr = qrPath(studentQrText(viewStudent));
                  return (
                    <svg className={styles.qrCode} viewBox={`-2 -2 ${qr.size + 4} ${qr.size + 4}`} role="img" aria-label={`QR code for student ${viewStudent.id}`}>
                      <rect x="-2" y="-2" width={qr.size + 4} height={qr.size + 4} fill="#ffffff" />
                      <path d={qr.path} fill="#1d3155" />
                    </svg>
                  );
                })()}
                <div style={{ fontFamily: idCardDesign.fontFamily }}>
                  <strong>{idCardDesign.footer}</strong>
                  <span>{cardValidThrough ? `Valid through ${cardValidThrough}` : "No active academic year set"}</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
      {studentModal && (
        <div className={styles.modalBackdrop} role="presentation">
          <form className={`${styles.modal} ${styles.studentForm}`} onSubmit={saveStudent} onMouseDown={(event) => event.stopPropagation()}>
            <div className={styles.modalHeader}>
              <div><h2>{studentModal === "edit" ? "Edit student details" : "Add student details"}</h2><p>Enter student, family, and contact information</p></div>
              <button type="button" className={styles.modalClose} onClick={() => { if (confirmDiscard()) setStudentModal(null); }} aria-label="Close">×</button>
            </div>
            <div className={styles.formSection}>
              <h3>Student information</h3>
              <div className={styles.photoUpload}>
                {studentDetails.photoDataUrl ? (
                  <img src={studentDetails.photoDataUrl} alt="Student photo preview" />
                ) : (
                  <div className={styles.photoPlaceholder}>Photo</div>
                )}
                <div>
                  <strong>Student photo</strong>
                  <span>JPG, PNG, or WebP · up to 15 MB · resized to passport size automatically</span>
                  <label className={styles.photoUploadButton}>
                    {studentDetails.photoDataUrl ? "Change photo" : "Upload photo"}
                    <input type="file" accept="image/jpeg,image/png,image/webp" onChange={uploadStudentPhoto} />
                  </label>
                  {studentDetails.photoDataUrl && <button type="button" className={styles.removePhoto} onClick={() => setStudentDetails({ ...studentDetails, photoDataUrl: "" })}>Remove photo</button>}
                </div>
              </div>
              <div className={styles.formGrid}>
                <label>First name<input required value={studentDetails.firstName} onChange={(event) => setStudentDetails({ ...studentDetails, firstName: event.target.value })} /></label>
                <label>Middle name<input value={studentDetails.middleName} onChange={(event) => setStudentDetails({ ...studentDetails, middleName: event.target.value })} /></label>
                <label>Last name<input required value={studentDetails.lastName} onChange={(event) => setStudentDetails({ ...studentDetails, lastName: event.target.value })} /></label>
                <label>Date of birth<input type="date" min="1900-01-01" max={todayISO} value={studentDetails.dateOfBirth} onChange={(event) => setStudentDetails({ ...studentDetails, dateOfBirth: event.target.value })} /></label>
                <label>Age<input readOnly tabIndex={-1} value={getAge(studentDetails.dateOfBirth)} placeholder="Auto-filled from date of birth" /></label>
                <label>Admission number<input required value={admissionNo} onChange={(event) => setAdmissionNo(event.target.value)} placeholder="ADM-2026-004" /></label>
                <label>Class/Course<select required value={studentDetails.course} onChange={(event) => setStudentDetails({ ...studentDetails, course: event.target.value, division: matchDivision(courses, event.target.value, studentDetails.division) })}><option value="">Select a course</option>{courses.map((course) => <option key={course.id} value={course.name}>{course.name}</option>)}</select></label>
                <label>Division<select required={divisionsOf(courses, studentDetails.course).length > 0} disabled={!studentDetails.course || divisionsOf(courses, studentDetails.course).length === 0} value={studentDetails.division} onChange={(event) => setStudentDetails({ ...studentDetails, division: event.target.value })}>
                  <option value="">{!studentDetails.course ? "Select a class first" : divisionsOf(courses, studentDetails.course).length ? "Select a division" : "No divisions"}</option>
                  {divisionsOf(courses, studentDetails.course).map((division) => <option key={division} value={division}>{division}</option>)}
                </select></label>
                <label>Status<select value={studentStatus} onChange={(event) => setStudentStatus(event.target.value as "Active" | "Pending")}><option>Active</option><option>Pending</option></select></label>
              </div>
            </div>
            <div className={styles.formSection}>
              <h3>Parent and guardian</h3>
              <div className={styles.formGrid}>
                <label>Mother&apos;s name<input value={studentDetails.motherName} onChange={(event) => setStudentDetails({ ...studentDetails, motherName: event.target.value })} /></label>
                <label>Father&apos;s name<input value={studentDetails.fatherName} onChange={(event) => setStudentDetails({ ...studentDetails, fatherName: event.target.value })} /></label>
                <label>Primary portal parent / guardian<input required={studentModal === "add"} maxLength={120} value={studentDetails.portalGuardianName} onChange={(event) => setStudentDetails({ ...studentDetails, portalGuardianName: event.target.value })} placeholder="Name shown in the parent portal" /></label>
                <PhoneInput label="Primary guardian mobile" required={studentModal === "add"} value={studentDetails.guardianPhone} onChange={(guardianPhone) => setStudentDetails((current) => ({ ...current, guardianPhone }))} />
              </div>
              <p className={styles.formHint}>Students with the same guardian mobile number in this school will share one parent login. Changes made while editing will not move an existing account automatically.</p>
              <label className={styles.checkboxLabel}><input type="checkbox" checked={studentDetails.guardianIsOther} onChange={(event) => setStudentDetails({ ...studentDetails, guardianIsOther: event.target.checked, guardianName: event.target.checked ? studentDetails.guardianName : "" })} /> Guardian is someone other than mother or father</label>
              {studentDetails.guardianIsOther && (
                <label>Guardian&apos;s name<input required value={studentDetails.guardianName} onChange={(event) => setStudentDetails({ ...studentDetails, guardianName: event.target.value })} /></label>
              )}
            </div>
            <div className={styles.formSection}>
              <h3>Address</h3>
              <div className={styles.formGrid}>
                <label className={styles.formWide}>Address line 1<input value={studentDetails.addressLine1} onChange={(event) => setStudentDetails({ ...studentDetails, addressLine1: event.target.value })} /></label>
                <label className={styles.formWide}>Address line 2<input value={studentDetails.addressLine2} onChange={(event) => setStudentDetails({ ...studentDetails, addressLine2: event.target.value })} /></label>
                <label>Country<input value={studentDetails.country} onChange={(event) => setStudentDetails({ ...studentDetails, country: event.target.value })} /></label>
                <label>State<input value={studentDetails.state} onChange={(event) => setStudentDetails({ ...studentDetails, state: event.target.value })} /></label>
                <label>City<input value={studentDetails.city} onChange={(event) => setStudentDetails({ ...studentDetails, city: event.target.value })} /></label>
                <label>PIN code<input value={studentDetails.pinCode} onChange={(event) => setStudentDetails({ ...studentDetails, pinCode: event.target.value })} /></label>
              </div>
            </div>
            <div className={styles.formSection}>
              <h3>Previous education</h3>
              <div className={styles.formGrid}>
                <label>Last completed course<input maxLength={120} value={studentDetails.lastCompletedCourse} onChange={(event) => setStudentDetails({ ...studentDetails, lastCompletedCourse: event.target.value })} placeholder="e.g. Grade 10 / Diploma" /></label>
                <label>Last school name<input maxLength={120} value={studentDetails.lastSchoolName} onChange={(event) => setStudentDetails({ ...studentDetails, lastSchoolName: event.target.value })} placeholder="Enter previous school name" /></label>
                <label>Syllabus<input maxLength={120} value={studentDetails.syllabus} onChange={(event) => setStudentDetails({ ...studentDetails, syllabus: event.target.value })} placeholder="e.g. CBSE, ICSE, State Board" /></label>
                <label className={styles.formWide}>Last school address<textarea rows={2} maxLength={240} value={studentDetails.lastSchoolAddress} onChange={(event) => setStudentDetails({ ...studentDetails, lastSchoolAddress: event.target.value })} placeholder="Enter the previous school's address" /></label>
              </div>
            </div>
            <div className={styles.formSection}>
              <h3>Contact and health</h3>
              <div className={styles.formGrid}>
                <PhoneInput label="Phone" value={studentDetails.phone} onChange={(phone) => setStudentDetails((current) => ({ ...current, phone }))} placeholder="Phone number" />
                <PhoneInput label="Emergency alternative phone" value={studentDetails.emergencyPhone} onChange={(emergencyPhone) => setStudentDetails((current) => ({ ...current, emergencyPhone }))} placeholder="Phone number" />
                <label>Blood group<select value={studentDetails.bloodGroup} onChange={(event) => setStudentDetails({ ...studentDetails, bloodGroup: event.target.value })}><option value="">Not provided</option>{["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"].map((group) => <option key={group}>{group}</option>)}</select></label>
              </div>
              <label className={styles.checkboxLabel}><input type="checkbox" checked={studentDetails.hasDisability} onChange={(event) => setStudentDetails({ ...studentDetails, hasDisability: event.target.checked, disabilityDetails: event.target.checked ? studentDetails.disabilityDetails : "" })} /> Disability / additional support needs</label>
              {studentDetails.hasDisability && (
                <label>Details (optional)<textarea rows={3} value={studentDetails.disabilityDetails} onChange={(event) => setStudentDetails({ ...studentDetails, disabilityDetails: event.target.value })} /></label>
              )}
            </div>
            <div className={styles.modalActions}>
              <button type="button" className={styles.secondaryButton} onClick={() => { if (confirmDiscard()) setStudentModal(null); }}>Cancel</button>
              <button type="submit" className={styles.primaryButton}>{studentModal === "edit" ? "Save changes" : "Add student"}</button>
            </div>
          </form>
        </div>
      )}
      {deleteStudent && (
        <div className={styles.modalBackdrop} role="presentation" onMouseDown={() => setDeleteStudent(null)}>
          <div className={styles.modal} role="dialog" aria-modal="true" onMouseDown={(event) => event.stopPropagation()}>
            <div className={styles.modalHeader}><div><h2>Delete student</h2><p>Are you sure you want to delete {deleteStudent.name}?</p></div></div>
            <div className={styles.modalActions}>
              <button type="button" className={styles.secondaryButton} onClick={() => setDeleteStudent(null)}>Cancel</button>
              <button type="button" className={styles.dangerButton} onClick={confirmDelete}>Delete</button>
            </div>
          </div>
        </div>
      )}
      {toast && <div className={styles.toast}>{toast}</div>}
    </main>
  );
}
