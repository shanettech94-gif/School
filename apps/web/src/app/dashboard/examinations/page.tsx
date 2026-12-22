"use client";

import { clearAdminSession, readJson, API_BASE } from "@/lib/api";
import {
  ArrowLeft,
  ArrowUpRight,
  BookOpen,
  CalendarDays,
  Check,
  Clock3,
  Download,
  GraduationCap,
  MapPin,
  Pencil,
  Plus,
  Search,
  Trash2,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import styles from "./examinations.module.css";

type Course = {
  id: string;
  name: string;
  divisions?: string[];
};

type AcademicYear = {
  id: string;
  name: string;
  startDate: string;
  endDate: string;
  active: boolean;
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
  exams: Exam[];
};

type ExamForm = Omit<Exam, "id">;
type ExamStatus = "Upcoming" | "Today" | "In progress" | "Completed";

const emptyData: AcademicData = { years: [], terms: [], subjects: [], exams: [] };
const examTypes = ["Examination", "Quiz", "Practical", "Assessment", "Project"];
const blankExam: ExamForm = {
  academicYearId: "",
  termId: "",
  title: "",
  examType: "Examination",
  courseName: "",
  division: "",
  subjectId: "",
  examDate: "",
  startTime: "",
  endTime: "",
  maxMarks: 100,
  venue: "",
};

function localDateValue() {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function localTimeValue() {
  const date = new Date();
  return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
}

function formatDate(value: string) {
  if (!value) return "—";
  const [year, month, day] = value.split("-").map(Number);
  if (!year || !month || !day) return "—";
  return new Date(year, month - 1, day).toLocaleDateString("en-IN", {
    weekday: "short",
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

function formatTime(value: string) {
  if (!value) return "—";
  const [hours, minutes] = value.split(":").map(Number);
  if (!Number.isFinite(hours) || !Number.isFinite(minutes)) return value;
  return new Date(2000, 0, 1, hours, minutes).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" });
}

function statusOf(exam: Exam, today: string, time: string): ExamStatus {
  if (exam.examDate < today || (exam.examDate === today && exam.endTime <= time)) return "Completed";
  if (exam.examDate > today) return "Upcoming";
  if (exam.startTime <= time) return "In progress";
  return "Today";
}

function responseMessage(value: unknown, fallback: string) {
  if (value && typeof value === "object" && "message" in value) {
    const message = (value as { message?: unknown }).message;
    if (typeof message === "string") return message;
    if (Array.isArray(message) && message.every((item) => typeof item === "string")) return message.join(", ");
  }
  return fallback;
}

export default function ExaminationsPage() {
  const router = useRouter();
  const [ready, setReady] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [modalError, setModalError] = useState("");
  const [notice, setNotice] = useState("");
  const [search, setSearch] = useState("");
  const [yearFilter, setYearFilter] = useState("all");
  const [classFilter, setClassFilter] = useState("all");
  const [typeFilter, setTypeFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [data, setData] = useState<AcademicData>(emptyData);
  const [courses, setCourses] = useState<Course[]>([]);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<Exam | null>(null);
  const [examForm, setExamForm] = useState<ExamForm>(blankExam);

  const request = useCallback(async <T,>(path: string, init?: RequestInit): Promise<T> => {
    const token = window.localStorage.getItem("educore-admin-token") ?? "";
    const response = await fetch(`${API_BASE}/api${path}`, {
      ...init,
      headers: {
        ...(init?.body ? { "Content-Type": "application/json" } : {}),
        Authorization: `Bearer ${token}`,
        ...init?.headers,
      },
    });
    if (response.status === 401) {
      clearAdminSession();
      router.replace("/signin");
      throw new Error("Session expired. Please sign in again.");
    }
    const result: unknown = await readJson<unknown>(response);
    if (!response.ok) throw new Error(responseMessage(result, "The request could not be completed."));
    return result as T;
  }, [router]);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [academicData, courseData] = await Promise.all([
        request<AcademicData>("/academics"),
        request<Course[]>("/courses"),
      ]);
      setData(academicData);
      setCourses(courseData);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Unable to load examination data.");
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

  // Links from other pages (Academics) open the add or edit form directly: ?new=1 or ?edit=<exam id>.
  const [linkHandled, setLinkHandled] = useState(false);
  useEffect(() => {
    if (loading || linkHandled) return;
    setLinkHandled(true);
    const params = new URLSearchParams(window.location.search);
    const editId = params.get("edit");
    const target = editId ? data.exams.find((exam) => exam.id === editId) : undefined;
    if (target) startEdit(target);
    else if (params.get("new") === "1") startCreate();
    if (editId || params.has("new")) router.replace("/dashboard/examinations");
    // startCreate/startEdit only set form state; running once after the first load is intended.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, linkHandled, data.exams, router]);

  const today = localDateValue();
  const now = localTimeValue();
  const classOptions = useMemo(() => courses.flatMap((course) =>
    (course.divisions ?? []).map((division) => ({
      value: `${course.name}::${division}`,
      label: `${course.name} · ${division}`,
    })),
  ), [courses]);
  const upcomingExams = useMemo(() => data.exams
    .filter((exam) => statusOf(exam, today, now) !== "Completed")
    .sort((left, right) => left.examDate.localeCompare(right.examDate) || left.startTime.localeCompare(right.startTime)), [data.exams, today, now]);
  const counts = useMemo(() => ({
    total: data.exams.length,
    upcoming: data.exams.filter((exam) => statusOf(exam, today, now) === "Upcoming").length,
    today: data.exams.filter((exam) => statusOf(exam, today, now) === "Today" || statusOf(exam, today, now) === "In progress").length,
    completed: data.exams.filter((exam) => statusOf(exam, today, now) === "Completed").length,
  }), [data.exams, today, now]);

  function subjectName(subjectId: string) {
    return data.subjects.find((subject) => subject.id === subjectId)?.name ?? "Removed subject";
  }

  const filteredExams = useMemo(() => [...data.exams]
    .filter((exam) => {
      const searchText = `${exam.id} ${exam.title} ${exam.examType} ${exam.courseName} ${exam.division} ${subjectName(exam.subjectId)} ${exam.venue}`
        .toLowerCase();
      const classValue = `${exam.courseName}::${exam.division}`;
      const examStatus = statusOf(exam, today, now).toLowerCase();
      const matchesStatus = statusFilter === "all"
        || (statusFilter === "today" ? exam.examDate === today && examStatus !== "completed" : examStatus === statusFilter);
      return searchText.includes(search.trim().toLowerCase())
        && (yearFilter === "all" || exam.academicYearId === yearFilter)
        && (classFilter === "all" || classValue === classFilter)
        && (typeFilter === "all" || exam.examType === typeFilter)
        && matchesStatus;
    })
    .sort((left, right) => left.examDate.localeCompare(right.examDate) || left.startTime.localeCompare(right.startTime)),
  // eslint-disable-next-line react-hooks/exhaustive-deps -- subjectName reads only data.subjects, listed here.
  [data.exams, data.subjects, search, yearFilter, classFilter, typeFilter, statusFilter, today, now]);

  const selectedCourse = courses.find((course) => course.name === examForm.courseName);
  const selectedYear = data.years.find((year) => year.id === examForm.academicYearId);
  const selectedTerm = data.terms.find((term) => term.id === examForm.termId);
  const availableSubjects = data.subjects.filter((subject) => subject.courseName === examForm.courseName
    && (!subject.division || subject.division === examForm.division));
  const availableTerms = data.terms.filter((term) => term.academicYearId === examForm.academicYearId);

  function startCreate() {
    const activeYear = data.years.find((year) => year.active);
    setEditingId("");
    setExamForm({
      ...blankExam,
      academicYearId: activeYear?.id ?? data.years[0]?.id ?? "",
    });
    setModalError("");
    setError("");
    setNotice("");
    setModalOpen(true);
  }

  function startEdit(exam: Exam) {
    setEditingId(exam.id);
    setExamForm({
      academicYearId: exam.academicYearId,
      termId: exam.termId,
      title: exam.title,
      examType: exam.examType,
      courseName: exam.courseName,
      division: exam.division,
      subjectId: exam.subjectId,
      examDate: exam.examDate,
      startTime: exam.startTime,
      endTime: exam.endTime,
      maxMarks: exam.maxMarks,
      venue: exam.venue,
    });
    setModalError("");
    setModalOpen(true);
  }

  async function saveExam(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setModalError("");
    const path = `/academics/exams${editingId ? `/${encodeURIComponent(editingId)}` : ""}`;
    try {
      await request(path, {
        method: editingId ? "PATCH" : "POST",
        body: JSON.stringify(examForm),
      });
      setModalOpen(false);
      setNotice(editingId ? "Exam schedule updated." : "Exam scheduled successfully.");
      await loadData();
    } catch (saveError) {
      setModalError(saveError instanceof Error ? saveError.message : "Could not save this exam.");
    } finally {
      setSaving(false);
    }
  }

  async function removeExam() {
    if (!deleteTarget) return;
    setSaving(true);
    setError("");
    try {
      await request(`/academics/exams/${encodeURIComponent(deleteTarget.id)}`, { method: "DELETE" });
      setDeleteTarget(null);
      setNotice("Exam removed from the schedule.");
      await loadData();
    } catch (deleteError) {
      setError(deleteError instanceof Error ? deleteError.message : "Could not remove this exam.");
    } finally {
      setSaving(false);
    }
  }

  function exportSchedule() {
    const cell = (value: string | number) => {
      let text = String(value);
      if (/^[\s]*[=+\-@\t\r]/.test(text)) text = `'${text}`;
      return `"${text.replace(/"/g, '""')}"`;
    };
    const rows: Array<Array<string | number>> = [
      ["Exam ID", "Exam", "Type", "Academic year", "Term", "Class", "Division", "Subject", "Date", "Start", "End", "Maximum marks", "Venue", "Status"],
      ...filteredExams.map((exam) => [
        exam.id,
        exam.title,
        exam.examType,
        data.years.find((year) => year.id === exam.academicYearId)?.name ?? "Unknown year",
        data.terms.find((term) => term.id === exam.termId)?.name ?? "",
        exam.courseName,
        exam.division,
        subjectName(exam.subjectId),
        exam.examDate,
        exam.startTime,
        exam.endTime,
        exam.maxMarks,
        exam.venue,
        statusOf(exam, today, now),
      ]),
    ];
    const csv = `\uFEFF${rows.map((row) => row.map(cell).join(",")).join("\r\n")}`;
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `examination-schedule-${today}.csv`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  if (!ready) return null;

  const nextExam = upcomingExams[0];
  const prerequisitesMissing = data.years.length === 0 || courses.length === 0 || data.subjects.length === 0;

  return (
    <main className={styles.page}>
      <header className={styles.header}>
        <button className={styles.backButton} onClick={() => router.push("/dashboard")} aria-label="Back to dashboard"><ArrowLeft size={18} /></button>
        <div className={styles.brandIcon}><CalendarDays size={20} /></div>
        <div className={styles.heading}><span>School ERP · Academics</span><h1>Examinations</h1><p>Plan and manage class examination schedules.</p></div>
        <button className={styles.setupLink} onClick={() => router.push("/dashboard/academics")}><BookOpen size={15} /> Academic setup <ArrowUpRight size={13} /></button>
        <button className={styles.primaryButton} onClick={startCreate} disabled={prerequisitesMissing}><Plus size={16} /> Schedule exam</button>
      </header>

      {error && <div className={styles.errorBanner} role="alert">{error}<button onClick={() => { void loadData(); }}>Retry</button></div>}
      {notice && <div className={styles.noticeBanner} role="status"><Check size={15} />{notice}<button onClick={() => setNotice("")} aria-label="Dismiss message">×</button></div>}

      <section className={styles.stats} aria-label="Examination summary">
        <article className={styles.statCard}><div className={`${styles.statIcon} ${styles.blue}`}><CalendarDays size={19} /></div><div><span>Total exams</span><strong>{counts.total}</strong><small>Across all academic years</small></div></article>
        <article className={styles.statCard}><div className={`${styles.statIcon} ${styles.violet}`}><Clock3 size={19} /></div><div><span>Upcoming</span><strong>{counts.upcoming}</strong><small>Scheduled for a future date</small></div></article>
        <article className={styles.statCard}><div className={`${styles.statIcon} ${styles.orange}`}><GraduationCap size={19} /></div><div><span>Today</span><strong>{counts.today}</strong><small>Today’s active exam slots</small></div></article>
        <article className={styles.statCard}><div className={`${styles.statIcon} ${styles.green}`}><Check size={19} /></div><div><span>Completed</span><strong>{counts.completed}</strong><small>Past exam sessions</small></div></article>
      </section>

      <section className={styles.nextExam}>
        <div className={styles.nextIcon}><CalendarDays size={20} /></div>
        {nextExam ? (
          <div className={styles.nextDetails}>
            <span>NEXT SCHEDULED EXAM</span>
            <h2>{nextExam.title}</h2>
            <p>{nextExam.courseName} · Division {nextExam.division} <i /> {subjectName(nextExam.subjectId)}</p>
            <div className={styles.nextMeta}><span><CalendarDays size={14} />{formatDate(nextExam.examDate)}</span><span><Clock3 size={14} />{formatTime(nextExam.startTime)} – {formatTime(nextExam.endTime)}</span>{nextExam.venue && <span><MapPin size={14} />{nextExam.venue}</span>}</div>
          </div>
        ) : (
          <div className={styles.nextDetails}><span>EXAM SCHEDULE</span><h2>{data.exams.length ? "No upcoming exams" : "Ready to plan your first exam?"}</h2><p>{data.exams.length ? "All scheduled exams have already taken place." : "Create an exam schedule to see upcoming assessments here."}</p></div>
        )}
        {nextExam && <span className={styles.nextType}>{nextExam.examType}</span>}
      </section>

      {prerequisitesMissing && !loading && (
        <section className={styles.setupNotice}>
          <BookOpen size={18} />
          <div><strong>Finish academic setup to schedule exams</strong><span>Add an academic year, at least one class, and subjects assigned to that class.</span></div>
          <button onClick={() => router.push("/dashboard/academics")}>Open academic setup <ArrowUpRight size={14} /></button>
        </section>
      )}

      <section className={styles.schedule}>
        <div className={styles.scheduleHeader}>
          <div><h2>Exam schedule</h2><p>Search and filter exams across academic years and classes.</p></div>
          <button className={styles.secondaryButton} onClick={exportSchedule} disabled={filteredExams.length === 0}><Download size={15} /> Export CSV</button>
        </div>
        <div className={styles.filters}>
          <label className={styles.search}><Search size={16} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search exams, subjects, venues…" aria-label="Search exams" /></label>
          <label><span>Academic year</span><select value={yearFilter} onChange={(event) => setYearFilter(event.target.value)}><option value="all">All years</option>{data.years.map((year) => <option value={year.id} key={year.id}>{year.name}</option>)}</select></label>
          <label><span>Class / division</span><select value={classFilter} onChange={(event) => setClassFilter(event.target.value)}><option value="all">All classes</option>{classOptions.map((option) => <option value={option.value} key={option.value}>{option.label}</option>)}</select></label>
          <label><span>Status</span><select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}><option value="all">All statuses</option><option value="upcoming">Upcoming</option><option value="today">Today</option><option value="in progress">In progress</option><option value="completed">Completed</option></select></label>
          <label><span>Exam type</span><select value={typeFilter} onChange={(event) => setTypeFilter(event.target.value)}><option value="all">All types</option>{[...new Set([...examTypes, ...data.exams.map((exam) => exam.examType)])].map((type) => <option key={type}>{type}</option>)}</select></label>
        </div>

        {loading ? <div className={styles.emptyState}>Loading examination schedule…</div> : filteredExams.length === 0 ? (
          <div className={styles.emptyState}>
            <div className={styles.emptyIcon}><CalendarDays size={22} /></div>
            <h3>{data.exams.length ? "No exams match these filters" : "No exams scheduled yet"}</h3>
            <p>{data.exams.length ? "Try a different search or filter." : prerequisitesMissing ? "Set up an academic year, classes, and subjects before scheduling." : "Schedule an exam to get started."}</p>
            {!data.exams.length && !prerequisitesMissing && <button className={styles.primaryButton} onClick={startCreate}><Plus size={15} /> Schedule first exam</button>}
          </div>
        ) : (
          <div className={styles.tableWrap}>
            <table>
              <thead><tr><th>Exam</th><th>Class / subject</th><th>Date &amp; time</th><th>Marks / venue</th><th>Status</th><th>Actions</th></tr></thead>
              <tbody>{filteredExams.map((exam) => {
                const status = statusOf(exam, today, now);
                const yearName = data.years.find((year) => year.id === exam.academicYearId)?.name ?? "Unknown year";
                const termName = data.terms.find((term) => term.id === exam.termId)?.name;
                return (
                  <tr key={exam.id}>
                    <td><strong>{exam.title}</strong><small>{exam.examType} · {yearName}{termName ? ` · ${termName}` : ""}</small><small>{exam.id}</small></td>
                    <td><strong>{exam.courseName} · {exam.division}</strong><small>{subjectName(exam.subjectId)}</small></td>
                    <td><strong>{formatDate(exam.examDate)}</strong><small>{formatTime(exam.startTime)} – {formatTime(exam.endTime)}</small></td>
                    <td><strong>{exam.maxMarks} marks</strong><small>{exam.venue || "Venue not set"}</small></td>
                    <td><span className={`${styles.status} ${styles[status.toLowerCase().replace(" ", "")]}`}>{status}</span></td>
                    <td><div className={styles.rowActions}><button onClick={() => startEdit(exam)} aria-label={`Edit ${exam.title}`}><Pencil size={14} /> Edit</button><button className={styles.deleteButton} onClick={() => setDeleteTarget(exam)} aria-label={`Delete ${exam.title}`}><Trash2 size={14} /> Delete</button></div></td>
                  </tr>
                );
              })}</tbody>
            </table>
            <div className={styles.tableFooter}>Showing {filteredExams.length} exam{filteredExams.length === 1 ? "" : "s"}</div>
          </div>
        )}
      </section>

      {modalOpen && (
        <div className={styles.backdrop} role="presentation" onMouseDown={() => { if (!saving) setModalOpen(false); }}>
          <form className={styles.modal} onSubmit={saveExam} onMouseDown={(event) => event.stopPropagation()}>
            <div className={styles.modalHeader}>
              <div><span>{editingId ? "UPDATE SCHEDULE" : "NEW SCHEDULE"}</span><h2>{editingId ? "Edit examination" : "Schedule examination"}</h2><p>Set the class, subject, date, timing, and assessment details.</p></div>
              <button type="button" className={styles.closeButton} onClick={() => setModalOpen(false)} aria-label="Close">×</button>
            </div>
            <div className={styles.formGrid}>
              <label>Academic year<select required value={examForm.academicYearId} onChange={(event) => setExamForm({ ...examForm, academicYearId: event.target.value, termId: "" })}><option value="">Select academic year</option>{data.years.map((year) => <option value={year.id} key={year.id}>{year.name}{year.active ? " · Current" : ""}</option>)}</select></label>
              <label>Term <span className={styles.optional}>(optional)</span><select value={examForm.termId} onChange={(event) => setExamForm({ ...examForm, termId: event.target.value })}><option value="">No term selected</option>{availableTerms.map((term) => <option value={term.id} key={term.id}>{term.name}</option>)}</select></label>
              <label>Exam title<input required maxLength={120} value={examForm.title} onChange={(event) => setExamForm({ ...examForm, title: event.target.value })} placeholder="e.g. Mid-term Mathematics" /></label>
              <label>Exam type<select value={examForm.examType} onChange={(event) => setExamForm({ ...examForm, examType: event.target.value })}>{examTypes.map((type) => <option key={type}>{type}</option>)}</select></label>
              <label>Class / course<select required value={examForm.courseName} onChange={(event) => setExamForm({ ...examForm, courseName: event.target.value, division: "", subjectId: "" })}><option value="">Select class</option>{courses.map((course) => <option value={course.name} key={course.id}>{course.name}</option>)}</select></label>
              <label>Division<select required value={examForm.division} onChange={(event) => setExamForm({ ...examForm, division: event.target.value, subjectId: "" })}><option value="">Select division</option>{(selectedCourse?.divisions ?? []).map((division) => <option value={division} key={division}>{division}</option>)}</select></label>
              {examForm.courseName && !selectedCourse?.divisions?.length && <div className={`${styles.divisionNotice} ${styles.fullWidth}`}><span>This class has no divisions configured yet.</span><button type="button" onClick={() => router.push("/dashboard/courses")}>Manage classes <ArrowUpRight size={13} /></button></div>}
              <label>Subject<select required value={examForm.subjectId} onChange={(event) => setExamForm({ ...examForm, subjectId: event.target.value })}><option value="">Select subject</option>{availableSubjects.map((subject) => <option value={subject.id} key={subject.id}>{subject.name} · {subject.code}</option>)}</select></label>
              <label>Maximum marks<input type="number" min={1} max={10000} required value={examForm.maxMarks} onChange={(event) => setExamForm({ ...examForm, maxMarks: Number(event.target.value) })} /></label>
              <label>Exam date<input type="date" required min={selectedTerm?.startDate ?? selectedYear?.startDate} max={selectedTerm?.endDate ?? selectedYear?.endDate} value={examForm.examDate} onChange={(event) => setExamForm({ ...examForm, examDate: event.target.value })} /></label>
              <label>Start time<input type="time" required value={examForm.startTime} onChange={(event) => setExamForm({ ...examForm, startTime: event.target.value })} /></label>
              <label>End time<input type="time" required min={examForm.startTime || undefined} value={examForm.endTime} onChange={(event) => setExamForm({ ...examForm, endTime: event.target.value })} /></label>
              <label>Venue <span className={styles.optional}>(optional)</span><input maxLength={120} value={examForm.venue} onChange={(event) => setExamForm({ ...examForm, venue: event.target.value })} placeholder="e.g. Examination Hall" /></label>
            </div>
            {modalError && <div className={styles.modalError} role="alert">{modalError}</div>}
            <div className={styles.modalActions}><button type="button" className={styles.secondaryButton} onClick={() => setModalOpen(false)} disabled={saving}>Cancel</button><button type="submit" className={styles.primaryButton} disabled={saving}>{saving ? "Saving…" : editingId ? "Save changes" : "Schedule exam"}</button></div>
          </form>
        </div>
      )}

      {deleteTarget && (
        <div className={styles.backdrop} role="presentation" onMouseDown={() => { if (!saving) setDeleteTarget(null); }}>
          <section className={styles.confirmModal} role="dialog" aria-modal="true" aria-labelledby="delete-exam-title" onMouseDown={(event) => event.stopPropagation()}>
            <div className={styles.deleteIconWrap}><Trash2 size={18} /></div>
            <h2 id="delete-exam-title">Delete this exam?</h2>
            <p><strong>{deleteTarget.title}</strong> · {deleteTarget.courseName} / {deleteTarget.division} · {formatDate(deleteTarget.examDate)}</p>
            <div className={styles.modalActions}><button className={styles.secondaryButton} onClick={() => setDeleteTarget(null)} disabled={saving}>Keep exam</button><button className={styles.deleteConfirm} onClick={() => { void removeExam(); }} disabled={saving}>{saving ? "Deleting…" : "Delete exam"}</button></div>
          </section>
        </div>
      )}
    </main>
  );
}
