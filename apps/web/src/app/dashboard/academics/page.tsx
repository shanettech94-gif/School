"use client";

import { readJson } from "@/lib/api";
import {
  ArrowLeft,
  BookOpen,
  CalendarDays,
  Clock3,
  Download,
  GraduationCap,
  Pencil,
  Plus,
  Search,
  Trash2,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import styles from "./academics.module.css";

type Course = {
  id: string;
  name: string;
  duration: string;
  specialisation: string;
  divisions?: string[];
};

type Teacher = {
  id: string;
  name: string;
  employeeId: string;
  subject: string;
  isClassTeacher: boolean;
  assignedClass: string;
  division: string;
  status: "Active" | "Pending";
};

type AcademicYear = {
  id: string;
  name: string;
  startDate: string;
  endDate: string;
  active: boolean;
  updated: string;
};

type AcademicTerm = {
  id: string;
  academicYearId: string;
  name: string;
  startDate: string;
  endDate: string;
};

type Subject = {
  id: string;
  name: string;
  code: string;
  courseName: string;
  division: string;
  teacherId: string;
};

type TimetableEntry = {
  id: string;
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

type Exam = {
  id: string;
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

type AcademicData = {
  years: AcademicYear[];
  terms: AcademicTerm[];
  subjects: Subject[];
  timetable: TimetableEntry[];
  exams: Exam[];
};

type Tab = "overview" | "classes" | "years" | "subjects" | "timetable" | "exams";
type Modal = "year" | "term" | "subject" | "timetable" | "exam" | null;
type DeleteTarget = { id: string; kind: Exclude<Modal, null>; label: string };

type YearForm = Omit<AcademicYear, "id" | "updated">;
type TermForm = Omit<AcademicTerm, "id">;
type SubjectForm = Omit<Subject, "id">;
type TimetableForm = Omit<TimetableEntry, "id">;
type ExamForm = Omit<Exam, "id">;

const blankData: AcademicData = { years: [], terms: [], subjects: [], timetable: [], exams: [] };
const blankYear: YearForm = { name: "", startDate: "", endDate: "", active: false };
const blankTerm: TermForm = { academicYearId: "", name: "", startDate: "", endDate: "" };
const blankSubject: SubjectForm = { name: "", code: "", courseName: "", division: "", teacherId: "" };
const blankTimetable: TimetableForm = {
  academicYearId: "", courseName: "", division: "", day: "Monday",
  startTime: "", endTime: "", subjectId: "", teacherId: "", room: "",
};
const blankExam: ExamForm = {
  academicYearId: "", termId: "", title: "", examType: "Examination",
  courseName: "", division: "", subjectId: "", examDate: "",
  startTime: "", endTime: "", maxMarks: 100, venue: "",
};
const weekdays = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

function formatDate(value: string) {
  if (!value) return "—";
  return new Date(`${value}T00:00:00`).toLocaleDateString(undefined, {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

export default function AcademicsPage() {
  const router = useRouter();
  const [ready, setReady] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [toast, setToast] = useState("");
  const [query, setQuery] = useState("");
  const [tab, setTab] = useState<Tab>("overview");
  const [courses, setCourses] = useState<Course[]>([]);
  const [teachers, setTeachers] = useState<Teacher[]>([]);
  const [data, setData] = useState<AcademicData>(blankData);
  const [modal, setModal] = useState<Modal>(null);
  const [editingId, setEditingId] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<DeleteTarget | null>(null);
  const [saving, setSaving] = useState(false);
  const [yearForm, setYearForm] = useState<YearForm>(blankYear);
  const [termForm, setTermForm] = useState<TermForm>(blankTerm);
  const [subjectForm, setSubjectForm] = useState<SubjectForm>(blankSubject);
  const [timetableForm, setTimetableForm] = useState<TimetableForm>(blankTimetable);
  const [examForm, setExamForm] = useState<ExamForm>(blankExam);

  const request = useCallback(async <T,>(path: string, init?: RequestInit): Promise<T> => {
    const token = window.localStorage.getItem("educore-admin-token") ?? "";
    const response = await fetch(`http://localhost:3008/api${path}`, {
      ...init,
      headers: {
        ...(init?.body ? { "Content-Type": "application/json" } : {}),
        Authorization: `Bearer ${token}`,
        ...init?.headers,
      },
    });
    if (response.status === 401) {
      window.localStorage.removeItem("educore-admin-token");
      window.localStorage.removeItem("educore-admin-email");
      window.localStorage.removeItem("educore-admin-name");
      window.localStorage.removeItem("educore-school-id");
      window.localStorage.removeItem("educore-school-name");
      router.replace("/signin");
      throw new Error("Session expired. Please sign in again.");
    }
    const result = await readJson(response);
    if (!response.ok) {
      const message = isRecord(result) && typeof result.message === "string" ? result.message : "The request could not be completed.";
      throw new Error(message);
    }
    return result as T;
  }, [router]);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [academicData, courseData, teacherData] = await Promise.all([
        request<AcademicData>("/academics"),
        request<Course[]>("/courses"),
        request<Teacher[]>("/teachers"),
      ]);
      setData(academicData);
      setCourses(courseData);
      setTeachers(teacherData);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Unable to load academic records.");
    } finally {
      setLoading(false);
    }
  }, [request]);

  useEffect(() => {
    if (!window.localStorage.getItem("educore-admin-token")) {
      router.replace("/signin");
      return;
    }
    setReady(true);
    void loadData();
  }, [loadData, router]);

  const activeYear = data.years.find((year) => year.active);
  const filteredSubjects = useMemo(() => data.subjects.filter((subject) =>
    `${subject.name} ${subject.code} ${subject.courseName} ${subject.division}`.toLowerCase().includes(query.toLowerCase()),
  ), [data.subjects, query]);
  const filteredTimetable = useMemo(() => data.timetable.filter((entry) =>
    `${entry.courseName} ${entry.division} ${entry.day} ${subjectName(entry.subjectId)} ${teacherName(entry.teacherId)}`.toLowerCase().includes(query.toLowerCase()),
  ), [data.timetable, query, data.subjects, teachers]);
  const filteredExams = useMemo(() => data.exams.filter((exam) =>
    `${exam.title} ${exam.examType} ${exam.courseName} ${exam.division} ${subjectName(exam.subjectId)}`.toLowerCase().includes(query.toLowerCase()),
  ), [data.exams, query, data.subjects]);

  function subjectName(id: string) {
    return data.subjects.find((subject) => subject.id === id)?.name ?? "Removed subject";
  }

  function teacherName(id: string) {
    return teachers.find((teacher) => teacher.id === id)?.name ?? (id ? "Former teacher" : "Unassigned");
  }

  function downloadTimetable() {
    const yearNames = new Map(data.years.map((year) => [year.id, year.name]));
    const sortedEntries = [...data.timetable].sort((a, b) =>
      (yearNames.get(a.academicYearId) ?? "").localeCompare(yearNames.get(b.academicYearId) ?? "")
      || weekdays.indexOf(a.day) - weekdays.indexOf(b.day)
      || a.startTime.localeCompare(b.startTime),
    );
    const cell = (value: string) => {
      const safeValue = /^\s*[=+\-@]/.test(value) ? `'${value}` : value;
      return `"${safeValue.replaceAll('"', '""')}"`;
    };
    const rows = [
      ["Academic year", "Day", "Start time", "End time", "Class/course", "Division", "Subject", "Teacher", "Room"],
      ...sortedEntries.map((entry) => [
        data.years.find((year) => year.id === entry.academicYearId)?.name ?? "Unknown year",
        entry.day,
        entry.startTime,
        entry.endTime,
        entry.courseName,
        entry.division,
        subjectName(entry.subjectId),
        teacherName(entry.teacherId),
        entry.room,
      ]),
    ];
    const csv = `\uFEFF${rows.map((row) => row.map(cell).join(",")).join("\r\n")}`;
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    const yearName = activeYear?.name.replace(/[^a-z0-9-]+/gi, "-").replace(/^-|-$/g, "") || "all-years";
    link.href = url;
    link.download = `timetable-${yearName}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    notify(`Downloaded timetable with ${data.timetable.length} lesson${data.timetable.length === 1 ? "" : "s"}.`);
  }

  function notify(message: string) {
    setToast(message);
    window.setTimeout(() => setToast(""), 2600);
  }

  function newYear() {
    setEditingId("");
    setYearForm(blankYear);
    setModal("year");
  }

  function editYear(year: AcademicYear) {
    setEditingId(year.id);
    setYearForm({ name: year.name, startDate: year.startDate, endDate: year.endDate, active: year.active });
    setModal("year");
  }

  function newTerm(yearId = activeYear?.id ?? data.years[0]?.id ?? "") {
    setEditingId("");
    setTermForm({ ...blankTerm, academicYearId: yearId });
    setModal("term");
  }

  function editTerm(term: AcademicTerm) {
    setEditingId(term.id);
    setTermForm({ academicYearId: term.academicYearId, name: term.name, startDate: term.startDate, endDate: term.endDate });
    setModal("term");
  }

  async function refreshCourses() {
    try {
      setCourses(await request<Course[]>("/courses"));
    } catch (courseError) {
      notify(courseError instanceof Error ? courseError.message : "Unable to refresh classes and divisions.");
    }
  }

  function newSubject() {
    setEditingId("");
    setSubjectForm(blankSubject);
    setModal("subject");
    void refreshCourses();
  }

  function editSubject(subject: Subject) {
    setEditingId(subject.id);
    setSubjectForm({
      name: subject.name, code: subject.code, courseName: subject.courseName,
      division: subject.division, teacherId: subject.teacherId,
    });
    setModal("subject");
  }

  function newTimetable() {
    setEditingId("");
    setTimetableForm({ ...blankTimetable, academicYearId: activeYear?.id ?? data.years[0]?.id ?? "" });
    setModal("timetable");
    void refreshCourses();
  }

  function editTimetable(entry: TimetableEntry) {
    setEditingId(entry.id);
    setTimetableForm({
      academicYearId: entry.academicYearId, courseName: entry.courseName, division: entry.division,
      day: entry.day, startTime: entry.startTime, endTime: entry.endTime, subjectId: entry.subjectId,
      teacherId: entry.teacherId, room: entry.room,
    });
    setModal("timetable");
  }

  // An exam must fall inside its term, or inside its academic year when no term is chosen (same rule as the Examinations page).
  const examYear = data.years.find((year) => year.id === examForm.academicYearId);
  const examTerm = data.terms.find((term) => term.id === examForm.termId);
  const examDateLimits = { min: examTerm?.startDate ?? examYear?.startDate, max: examTerm?.endDate ?? examYear?.endDate };

  function newExam() {
    setEditingId("");
    setExamForm({ ...blankExam, academicYearId: activeYear?.id ?? data.years[0]?.id ?? "" });
    setModal("exam");
    void refreshCourses();
  }

  function editExam(exam: Exam) {
    setEditingId(exam.id);
    setExamForm({
      academicYearId: exam.academicYearId, termId: exam.termId, title: exam.title, examType: exam.examType,
      courseName: exam.courseName, division: exam.division, subjectId: exam.subjectId,
      examDate: exam.examDate, startTime: exam.startTime, endTime: exam.endTime,
      maxMarks: exam.maxMarks, venue: exam.venue,
    });
    setModal("exam");
  }

  async function saveRecord(event: React.FormEvent) {
    event.preventDefault();
    if (!modal) return;
    const collection = modal === "year" ? "years"
      : modal === "term" ? "terms"
      : modal === "subject" ? "subjects"
      : modal === "timetable" ? "timetable"
      : "exams";
    const path = `/academics/${collection}${editingId ? `/${encodeURIComponent(editingId)}` : ""}`;
    const payload = modal === "year" ? yearForm
      : modal === "term" ? termForm
      : modal === "subject" ? subjectForm
      : modal === "timetable" ? timetableForm
      : examForm;
    setSaving(true);
    try {
      await request(path, { method: editingId ? "PATCH" : "POST", body: JSON.stringify(payload) });
      await loadData();
      setModal(null);
      notify(`${modal === "year" ? "Academic year" : modal === "term" ? "Term" : modal === "subject" ? "Subject" : modal === "timetable" ? "Timetable entry" : "Exam"} ${editingId ? "updated" : "created"}.`);
    } catch (saveError) {
      notify(saveError instanceof Error ? saveError.message : "Could not save this record.");
    } finally {
      setSaving(false);
    }
  }

  async function removeRecord() {
    if (!deleteTarget) return;
    const collection = deleteTarget.kind === "year" ? "years"
      : deleteTarget.kind === "term" ? "terms"
      : deleteTarget.kind === "subject" ? "subjects"
      : deleteTarget.kind === "timetable" ? "timetable"
      : "exams";
    try {
      await request(`/academics/${collection}/${encodeURIComponent(deleteTarget.id)}`, { method: "DELETE" });
      await loadData();
      notify(`${deleteTarget.label} deleted.`);
      setDeleteTarget(null);
    } catch (deleteError) {
      notify(deleteError instanceof Error ? deleteError.message : "Could not delete this record.");
    }
  }

  const tabItems: { id: Tab; label: string; icon: typeof BookOpen }[] = [
    { id: "overview", label: "Overview", icon: BookOpen },
    { id: "classes", label: "Classes & divisions", icon: GraduationCap },
    { id: "years", label: "Years & terms", icon: CalendarDays },
    { id: "subjects", label: "Subjects", icon: BookOpen },
    { id: "timetable", label: "Timetable", icon: Clock3 },
    { id: "exams", label: "Exams", icon: CalendarDays },
  ];

  if (!ready) return null;

  return (
    <main className={styles.page}>
      <header className={styles.header}>
        <button className={styles.backButton} onClick={() => router.push("/dashboard")} aria-label="Back to dashboard"><ArrowLeft size={18} /></button>
        <div className={styles.headerTitle}><span>School ERP</span><h1>Academics</h1></div>
      </header>

      <nav className={styles.tabs} aria-label="Academic management sections">
        {tabItems.map((item) => (
          <button key={item.id} className={tab === item.id ? styles.tabActive : ""} onClick={() => { setTab(item.id); setQuery(""); }}>
            <item.icon size={16} />{item.label}
          </button>
        ))}
      </nav>

      {tab !== "overview" && tab !== "classes" && (
        <div className={styles.toolbar}>
          <label className={styles.search}>
            <Search size={16} />
            <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder={`Search ${tab}...`} />
          </label>
          {tab === "timetable" && <button className={styles.secondaryButton} onClick={downloadTimetable}><Download size={15} /> Download timetable</button>}
          <button className={styles.primaryButton} onClick={() => tab === "years" ? newYear() : tab === "subjects" ? newSubject() : tab === "timetable" ? newTimetable() : newExam()}>
            <Plus size={16} /> Add {tab === "years" ? "academic year" : tab === "subjects" ? "subject" : tab === "timetable" ? "lesson" : "exam"}
          </button>
        </div>
      )}

      {error && <div className={styles.errorBanner}>{error}<button onClick={() => { void loadData(); }}>Retry</button></div>}
      {loading ? <div className={styles.emptyState}>Loading academic records…</div> : (
        <>
          {tab === "overview" && (
            <section className={styles.overview}>
              <div className={styles.welcome}>
                <div><span>Academic planning</span><h2>{activeYear ? activeYear.name : "Set up your academic year"}</h2><p>{activeYear ? `${formatDate(activeYear.startDate)} – ${formatDate(activeYear.endDate)} · Current academic year` : "Create an academic year to start organizing subjects, lessons, and exams."}</p></div>
                {!activeYear && <button className={styles.primaryButton} onClick={newYear}><Plus size={16} /> Create academic year</button>}
              </div>
              <div className={styles.statGrid}>
                <article><span>Classes</span><strong>{courses.length}</strong><small>Courses and class groups</small></article>
                <article><span>Subjects</span><strong>{data.subjects.length}</strong><small>Assigned to classes</small></article>
                <article><span>Lessons</span><strong>{data.timetable.length}</strong><small>Scheduled timetable slots</small></article>
                <article><span>Exams</span><strong>{data.exams.length}</strong><small>Planned assessments</small></article>
              </div>
              <div className={styles.overviewGrid}>
                <article className={styles.card}>
                  <div className={styles.cardHeading}><div><h2>Academic years</h2><p>Manage years and terms</p></div><button onClick={() => setTab("years")}>View all</button></div>
                  {data.years.length ? data.years.slice(0, 4).map((year) => <div className={styles.compactRow} key={year.id}><span>{year.name}{year.active && <i>Current</i>}</span><small>{formatDate(year.startDate)} – {formatDate(year.endDate)}</small></div>) : <p className={styles.cardEmpty}>No academic years yet.</p>}
                </article>
                <article className={styles.card}>
                  <div className={styles.cardHeading}><div><h2>Upcoming exams</h2><p>Scheduled assessments</p></div><button onClick={() => setTab("exams")}>View all</button></div>
                  {data.exams.length ? [...data.exams].sort((a, b) => a.examDate.localeCompare(b.examDate)).slice(0, 4).map((exam) => <div className={styles.compactRow} key={exam.id}><span>{exam.title} · {exam.courseName}</span><small>{formatDate(exam.examDate)} · {exam.startTime}</small></div>) : <p className={styles.cardEmpty}>No exams scheduled yet.</p>}
                </article>
              </div>
              <div className={styles.quickLinks}>
                {tabItems.filter((item) => item.id !== "overview").map((item) => <button key={item.id} onClick={() => setTab(item.id)}><item.icon size={19} /><span>{item.label}</span></button>)}
              </div>
            </section>
          )}

          {tab === "classes" && (
            <section className={styles.card}>
              <div className={styles.cardHeading}><div><h2>Classes and divisions</h2><p>Manage course names and divisions used throughout academic planning.</p></div><button onClick={() => router.push("/dashboard/courses")}>Manage courses</button></div>
              {courses.length ? (
                <div className={styles.classGrid}>
                  {courses.map((course) => <article className={styles.classCard} key={course.id}>
                    <div className={styles.classIcon}><GraduationCap size={19} /></div>
                    <h3>{course.name}</h3><p>{course.duration} · {course.specialisation}</p>
                    <div className={styles.chips}>{course.divisions?.length ? course.divisions.map((division) => <span key={division}>{division}</span>) : <small>No divisions set</small>}</div>
                  </article>)}
                </div>
              ) : <div className={styles.emptyState}>No classes or courses yet. Add them on the Courses page.</div>}
            </section>
          )}

          {tab === "years" && (
            <section className={styles.yearList}>
              {data.years.filter((year) => `${year.name} ${year.startDate} ${year.endDate}`.toLowerCase().includes(query.toLowerCase())).map((year) => {
                const terms = data.terms.filter((term) => term.academicYearId === year.id);
                return <article className={styles.card} key={year.id}>
                  <div className={styles.yearHeading}>
                    <div><span className={styles.yearBadge}>{year.active ? "Current year" : "Academic year"}</span><h2>{year.name}</h2><p>{formatDate(year.startDate)} – {formatDate(year.endDate)}</p></div>
                    <div className={styles.actions}><button aria-label={`Add term to ${year.name}`} onClick={() => newTerm(year.id)}><Plus size={15} /> Term</button><button aria-label={`Edit ${year.name}`} onClick={() => editYear(year)}><Pencil size={15} /></button><button className={styles.deleteIcon} aria-label={`Delete ${year.name}`} onClick={() => setDeleteTarget({ id: year.id, kind: "year", label: year.name })}><Trash2 size={15} /></button></div>
                  </div>
                  <div className={styles.termList}>
                    {terms.length ? terms.map((term) => <div className={styles.termRow} key={term.id}><div><strong>{term.name}</strong><small>{formatDate(term.startDate)} – {formatDate(term.endDate)}</small></div><div className={styles.actions}><button aria-label={`Edit ${term.name}`} onClick={() => editTerm(term)}><Pencil size={14} /></button><button className={styles.deleteIcon} aria-label={`Delete ${term.name}`} onClick={() => setDeleteTarget({ id: term.id, kind: "term", label: term.name })}><Trash2 size={14} /></button></div></div>) : <p className={styles.cardEmpty}>No terms yet. Add a term to organize this academic year.</p>}
                  </div>
                </article>;
              })}
              {!data.years.length && <div className={styles.emptyState}>Create an academic year to begin.</div>}
            </section>
          )}

          {tab === "subjects" && (
            <section className={styles.card}>
              <div className={`${styles.tableHead} ${styles.subjectGrid}`}><span>Subject</span><span>Class / division</span><span>Assigned teacher</span><span>Actions</span></div>
              {filteredSubjects.map((subject) => <div className={`${styles.tableRow} ${styles.subjectGrid}`} key={subject.id}>
                <div><strong>{subject.name}</strong><small>{subject.code}</small></div>
                <span>{subject.courseName}{subject.division ? ` · ${subject.division}` : " · All divisions"}</span>
                <span>{subject.teacherId ? teacherName(subject.teacherId) : "Unassigned"}</span>
                <div className={styles.actions}><button aria-label={`Edit ${subject.name}`} onClick={() => editSubject(subject)}><Pencil size={15} /></button><button className={styles.deleteIcon} aria-label={`Delete ${subject.name}`} onClick={() => setDeleteTarget({ id: subject.id, kind: "subject", label: subject.name })}><Trash2 size={15} /></button></div>
              </div>)}
              {!filteredSubjects.length && <div className={styles.emptyState}>{data.subjects.length ? "No subjects match your search." : "No subjects added yet. Create a subject and assign it to a class."}</div>}
            </section>
          )}

          {tab === "timetable" && (
            <section className={styles.card}>
              <div className={styles.tableHead}><span>Day & time</span><span>Class / division</span><span>Subject</span><span>Teacher / room</span><span>Actions</span></div>
              {[...filteredTimetable].sort((a, b) => weekdays.indexOf(a.day) - weekdays.indexOf(b.day) || a.startTime.localeCompare(b.startTime)).map((entry) => <div className={styles.tableRow} key={entry.id}>
                <div><strong>{entry.day}</strong><small>{entry.startTime} – {entry.endTime}</small></div>
                <span>{entry.courseName} · {entry.division}</span>
                <span>{subjectName(entry.subjectId)}</span>
                <div><strong>{teacherName(entry.teacherId)}</strong><small>{entry.room || "Room not set"}</small></div>
                <div className={styles.actions}><button aria-label="Edit timetable entry" onClick={() => editTimetable(entry)}><Pencil size={15} /></button><button className={styles.deleteIcon} aria-label="Delete timetable entry" onClick={() => setDeleteTarget({ id: entry.id, kind: "timetable", label: "Timetable entry" })}><Trash2 size={15} /></button></div>
              </div>)}
              {!filteredTimetable.length && <div className={styles.emptyState}>{data.timetable.length ? "No lessons match your search." : "No timetable lessons scheduled yet."}</div>}
            </section>
          )}

          {tab === "exams" && (
            <section className={styles.card}>
              <p className={styles.emptyState}>Exams are the same records as on the <a href="/dashboard/examinations">Examinations page</a>, which also shows their status and timetable.</p>
              <div className={styles.tableHead}><span>Exam</span><span>Class / subject</span><span>Date & time</span><span>Marks / venue</span><span>Actions</span></div>
              {[...filteredExams].sort((a, b) => a.examDate.localeCompare(b.examDate) || a.startTime.localeCompare(b.startTime)).map((exam) => <div className={styles.tableRow} key={exam.id}>
                <div><strong>{exam.title}</strong><small>{exam.examType}</small></div>
                <div><strong>{exam.courseName} · {exam.division}</strong><small>{subjectName(exam.subjectId)}</small></div>
                <div><strong>{formatDate(exam.examDate)}</strong><small>{exam.startTime} – {exam.endTime}</small></div>
                <div><strong>{exam.maxMarks} marks</strong><small>{exam.venue || "Venue not set"}</small></div>
                <div className={styles.actions}><button aria-label={`Edit ${exam.title}`} onClick={() => editExam(exam)}><Pencil size={15} /></button><button className={styles.deleteIcon} aria-label={`Delete ${exam.title}`} onClick={() => setDeleteTarget({ id: exam.id, kind: "exam", label: exam.title })}><Trash2 size={15} /></button></div>
              </div>)}
              {!filteredExams.length && <div className={styles.emptyState}>{data.exams.length ? "No exams match your search." : "No exams scheduled yet."}</div>}
            </section>
          )}
        </>
      )}

      {modal && (
        <div className={styles.backdrop} role="presentation" onMouseDown={() => setModal(null)}>
          <form className={styles.modal} onSubmit={saveRecord} onMouseDown={(event) => event.stopPropagation()}>
            <div className={styles.modalHeading}>
              <div><h2>{editingId ? "Edit" : "Add"} {modal === "year" ? "academic year" : modal === "term" ? "term" : modal === "subject" ? "subject" : modal === "timetable" ? "timetable lesson" : "exam"}</h2><p>Enter the academic details below.</p></div>
              <button type="button" className={styles.closeButton} onClick={() => setModal(null)} aria-label="Close">×</button>
            </div>

            {modal === "year" && <div className={styles.formGrid}>
              <label>Academic year name<input required maxLength={120} placeholder="e.g. 2026–2027" value={yearForm.name} onChange={(event) => setYearForm({ ...yearForm, name: event.target.value })} /></label>
              <label>Start date<input type="date" required value={yearForm.startDate} onChange={(event) => setYearForm({ ...yearForm, startDate: event.target.value })} /></label>
              <label>End date<input type="date" required min={yearForm.startDate} value={yearForm.endDate} onChange={(event) => setYearForm({ ...yearForm, endDate: event.target.value })} /></label>
              <label className={styles.checkLabel}><input type="checkbox" checked={yearForm.active} onChange={(event) => setYearForm({ ...yearForm, active: event.target.checked })} /> Set as current academic year</label>
            </div>}

            {modal === "term" && <div className={styles.formGrid}>
              <label>Academic year<select required value={termForm.academicYearId} onChange={(event) => setTermForm({ ...termForm, academicYearId: event.target.value })}><option value="">Select year</option>{data.years.map((year) => <option key={year.id} value={year.id}>{year.name}</option>)}</select></label>
              <label>Term name<input required maxLength={120} placeholder="e.g. Term 1" value={termForm.name} onChange={(event) => setTermForm({ ...termForm, name: event.target.value })} /></label>
              <label>Start date<input type="date" required value={termForm.startDate} onChange={(event) => setTermForm({ ...termForm, startDate: event.target.value })} /></label>
              <label>End date<input type="date" required min={termForm.startDate} value={termForm.endDate} onChange={(event) => setTermForm({ ...termForm, endDate: event.target.value })} /></label>
            </div>}

            {modal === "subject" && <div className={styles.formGrid}>
              <label>Subject name<input required maxLength={120} value={subjectForm.name} onChange={(event) => setSubjectForm({ ...subjectForm, name: event.target.value })} placeholder="e.g. Mathematics" /></label>
              <label>Subject code<input required maxLength={40} value={subjectForm.code} onChange={(event) => setSubjectForm({ ...subjectForm, code: event.target.value })} placeholder="e.g. MATH-01" /></label>
              <label>Class / course<select required value={subjectForm.courseName} onChange={(event) => setSubjectForm({ ...subjectForm, courseName: event.target.value, division: "" })}><option value="">Select class</option>{courses.map((course) => <option key={course.id} value={course.name}>{course.name}</option>)}</select></label>
              <label>Division<select value={subjectForm.division} onChange={(event) => setSubjectForm({ ...subjectForm, division: event.target.value })}><option value="">All divisions</option>{(courses.find((course) => course.name === subjectForm.courseName)?.divisions ?? []).map((division) => <option key={division}>{division}</option>)}</select></label>
              <label>Subject teacher<select value={subjectForm.teacherId} onChange={(event) => setSubjectForm({ ...subjectForm, teacherId: event.target.value })}><option value="">Unassigned</option>{teachers.filter((teacher) => teacher.status === "Active").map((teacher) => <option key={teacher.id} value={teacher.id}>{teacher.name} · {teacher.subject}</option>)}</select></label>
            </div>}

            {modal === "timetable" && <div className={styles.formGrid}>
              <label>Academic year<select required value={timetableForm.academicYearId} onChange={(event) => setTimetableForm({ ...timetableForm, academicYearId: event.target.value })}><option value="">Select year</option>{data.years.map((year) => <option key={year.id} value={year.id}>{year.name}</option>)}</select></label>
              <label>Class / course<select required value={timetableForm.courseName} onChange={(event) => setTimetableForm({ ...timetableForm, courseName: event.target.value, division: "", subjectId: "" })}><option value="">Select class</option>{courses.map((course) => <option key={course.id} value={course.name}>{course.name}</option>)}</select></label>
              <label>Division<select required value={timetableForm.division} onChange={(event) => setTimetableForm({ ...timetableForm, division: event.target.value, subjectId: "" })}>
                <option value="">{timetableForm.courseName && !(courses.find((course) => course.name === timetableForm.courseName)?.divisions?.length) ? "No divisions configured" : "Select division"}</option>
                {(courses.find((course) => course.name === timetableForm.courseName)?.divisions ?? []).map((division) => <option key={division}>{division}</option>)}
              </select></label>
              {timetableForm.courseName && !(courses.find((course) => course.name === timetableForm.courseName)?.divisions?.length) && <div className={`${styles.divisionNotice} ${styles.formWide}`}><span>Add divisions to this class before scheduling lessons.</span><button type="button" onClick={() => router.push("/dashboard/courses")}>Manage class divisions</button></div>}
              <label>Day<select required value={timetableForm.day} onChange={(event) => setTimetableForm({ ...timetableForm, day: event.target.value })}>{weekdays.map((day) => <option key={day}>{day}</option>)}</select></label>
              <label>Start time<input type="time" required value={timetableForm.startTime} onChange={(event) => setTimetableForm({ ...timetableForm, startTime: event.target.value })} /></label>
              <label>End time<input type="time" required min={timetableForm.startTime} value={timetableForm.endTime} onChange={(event) => setTimetableForm({ ...timetableForm, endTime: event.target.value })} /></label>
              <label>Subject<select required value={timetableForm.subjectId} onChange={(event) => setTimetableForm({ ...timetableForm, subjectId: event.target.value })}><option value="">Select subject</option>{data.subjects.filter((subject) => subject.courseName === timetableForm.courseName && (!subject.division || subject.division === timetableForm.division)).map((subject) => <option key={subject.id} value={subject.id}>{subject.name} · {subject.code}</option>)}</select></label>
              <label>Teacher<select value={timetableForm.teacherId} onChange={(event) => setTimetableForm({ ...timetableForm, teacherId: event.target.value })}><option value="">Unassigned</option>{teachers.filter((teacher) => teacher.status === "Active").map((teacher) => <option key={teacher.id} value={teacher.id}>{teacher.name}</option>)}</select></label>
              <label>Room / location<input maxLength={80} value={timetableForm.room} onChange={(event) => setTimetableForm({ ...timetableForm, room: event.target.value })} placeholder="e.g. Room 12" /></label>
            </div>}

            {modal === "exam" && <div className={styles.formGrid}>
              <label>Academic year<select required value={examForm.academicYearId} onChange={(event) => setExamForm({ ...examForm, academicYearId: event.target.value, termId: "" })}><option value="">Select year</option>{data.years.map((year) => <option key={year.id} value={year.id}>{year.name}</option>)}</select></label>
              <label>Term<select value={examForm.termId} onChange={(event) => setExamForm({ ...examForm, termId: event.target.value })}><option value="">No term selected</option>{data.terms.filter((term) => term.academicYearId === examForm.academicYearId).map((term) => <option key={term.id} value={term.id}>{term.name}</option>)}</select></label>
              <label>Exam name<input required maxLength={120} value={examForm.title} onChange={(event) => setExamForm({ ...examForm, title: event.target.value })} placeholder="e.g. Mid-term Mathematics" /></label>
              <label>Exam type<select value={examForm.examType} onChange={(event) => setExamForm({ ...examForm, examType: event.target.value })}><option>Examination</option><option>Quiz</option><option>Practical</option><option>Assessment</option><option>Project</option></select></label>
              <label>Class / course<select required value={examForm.courseName} onChange={(event) => setExamForm({ ...examForm, courseName: event.target.value, division: "", subjectId: "" })}><option value="">Select class</option>{courses.map((course) => <option key={course.id} value={course.name}>{course.name}</option>)}</select></label>
              <label>Division<select required value={examForm.division} onChange={(event) => setExamForm({ ...examForm, division: event.target.value, subjectId: "" })}>
                <option value="">{examForm.courseName && !(courses.find((course) => course.name === examForm.courseName)?.divisions?.length) ? "No divisions configured" : "Select division"}</option>
                {(courses.find((course) => course.name === examForm.courseName)?.divisions ?? []).map((division) => <option key={division}>{division}</option>)}
              </select></label>
              {examForm.courseName && !(courses.find((course) => course.name === examForm.courseName)?.divisions?.length) && <div className={`${styles.divisionNotice} ${styles.formWide}`}><span>Add divisions to this class before scheduling exams.</span><button type="button" onClick={() => router.push("/dashboard/courses")}>Manage class divisions</button></div>}
              <label>Subject<select required value={examForm.subjectId} onChange={(event) => setExamForm({ ...examForm, subjectId: event.target.value })}><option value="">Select subject</option>{data.subjects.filter((subject) => subject.courseName === examForm.courseName && (!subject.division || subject.division === examForm.division)).map((subject) => <option key={subject.id} value={subject.id}>{subject.name}</option>)}</select></label>
              <label>Exam date<input type="date" required min={examDateLimits.min} max={examDateLimits.max} value={examForm.examDate} onChange={(event) => setExamForm({ ...examForm, examDate: event.target.value })} /></label>
              <label>Start time<input type="time" required value={examForm.startTime} onChange={(event) => setExamForm({ ...examForm, startTime: event.target.value })} /></label>
              <label>End time<input type="time" required min={examForm.startTime} value={examForm.endTime} onChange={(event) => setExamForm({ ...examForm, endTime: event.target.value })} /></label>
              <label>Maximum marks<input type="number" min={1} max={10000} required value={examForm.maxMarks} onChange={(event) => setExamForm({ ...examForm, maxMarks: Number(event.target.value) })} /></label>
              <label>Venue<input maxLength={120} value={examForm.venue} onChange={(event) => setExamForm({ ...examForm, venue: event.target.value })} placeholder="e.g. Examination Hall" /></label>
            </div>}

            <div className={styles.modalActions}>
              <button type="button" className={styles.secondaryButton} onClick={() => setModal(null)}>Cancel</button>
              <button type="submit" className={styles.primaryButton} disabled={saving}>{saving ? "Saving…" : editingId ? "Save changes" : "Create"}</button>
            </div>
          </form>
        </div>
      )}

      {deleteTarget && (
        <div className={styles.backdrop} role="presentation" onMouseDown={() => setDeleteTarget(null)}>
          <div className={styles.confirmModal} role="dialog" aria-modal="true" onMouseDown={(event) => event.stopPropagation()}>
            <h2>Delete {deleteTarget.label}?</h2>
            <p>{deleteTarget.kind === "year" ? "Its terms, timetable lessons, and exams will also be deleted." : deleteTarget.kind === "subject" ? "Timetable lessons and exams using this subject will also be removed." : "This action cannot be undone."}</p>
            <div className={styles.modalActions}><button className={styles.secondaryButton} onClick={() => setDeleteTarget(null)}>Cancel</button><button className={styles.dangerButton} onClick={() => { void removeRecord(); }}>Delete</button></div>
          </div>
        </div>
      )}
      {toast && <div className={styles.toast} role="status">{toast}</div>}
    </main>
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object");
}
