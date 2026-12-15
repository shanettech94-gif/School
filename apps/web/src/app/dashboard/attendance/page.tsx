"use client";

import { ArrowLeft, CalendarDays, Check, ClipboardCheck, Download, LogOut, Save } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import styles from "./attendance.module.css";

type AttendanceStatus = "Present" | "Absent" | "Sick Leave" | "Leave";

type Teacher = {
  id: string;
  name: string;
  employeeId: string;
  assignedClass: string;
  division: string;
};

type StudentAttendance = {
  id: string;
  name: string;
  admissionNo: string;
  status: AttendanceStatus | null;
  comment: string;
};

type AttendanceResponse = {
  date: string;
  className: string;
  division: string;
  students: StudentAttendance[];
};

type MonthlyReportResponse = {
  month: string;
  className: string;
  division: string;
  dates: string[];
  students: Array<{
    name: string;
    admissionNo: string;
    attendance: Record<string, AttendanceStatus>;
  }>;
};

type TeacherLoginResponse = {
  token: string;
  teacher: Teacher;
  message?: string;
};

const attendanceStatuses: AttendanceStatus[] = ["Present", "Absent", "Sick Leave", "Leave"];
const statusClasses: Record<AttendanceStatus, string> = {
  Present: styles.statusPresent,
  Absent: styles.statusAbsent,
  "Sick Leave": styles.statusSickLeave,
  Leave: styles.statusLeave,
};

function localDateValue() {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

export default function AttendancePage() {
  const router = useRouter();
  const [teacher, setTeacher] = useState<Teacher | null>(null);
  const [ready, setReady] = useState(false);
  const [teacherCode, setTeacherCode] = useState("");
  const [password, setPassword] = useState("");
  const [loginLoading, setLoginLoading] = useState(false);
  const [attendanceDate, setAttendanceDate] = useState(localDateValue);
  const [reportMonth, setReportMonth] = useState(() => localDateValue().slice(0, 7));
  const [downloadingReport, setDownloadingReport] = useState(false);
  const [students, setStudents] = useState<StudentAttendance[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const clearTeacherSession = useCallback(() => {
    sessionStorage.removeItem("educore-teacher-token");
    sessionStorage.removeItem("educore-teacher-id");
    sessionStorage.removeItem("educore-teacher-name");
    sessionStorage.removeItem("educore-teacher-code");
    sessionStorage.removeItem("educore-teacher-class");
    sessionStorage.removeItem("educore-teacher-division");
    setTeacher(null);
    setStudents([]);
  }, []);

  const loadAttendance = useCallback(async (date: string) => {
    const token = sessionStorage.getItem("educore-teacher-token");
    if (!token) return;
    setLoading(true);
    setError("");
    setMessage("");
    setStudents([]);
    try {
      const response = await fetch(`http://localhost:3008/api/attendance?date=${encodeURIComponent(date)}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const result = await response.json();
      if (response.status === 401) {
        clearTeacherSession();
        setError("Your teacher session has expired. Sign in again to continue.");
        return;
      }
      if (!response.ok) {
        throw new Error(typeof result.message === "string" ? result.message : "Unable to load attendance.");
      }
      const attendance = result as AttendanceResponse;
      setStudents(attendance.students);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Unable to load attendance.");
    } finally {
      setLoading(false);
    }
  }, [clearTeacherSession]);

  useEffect(() => {
    const token = sessionStorage.getItem("educore-teacher-token");
    const id = sessionStorage.getItem("educore-teacher-id");
    const name = sessionStorage.getItem("educore-teacher-name");
    const employeeId = sessionStorage.getItem("educore-teacher-code");
    const assignedClass = sessionStorage.getItem("educore-teacher-class");
    const division = sessionStorage.getItem("educore-teacher-division");
    if (token && id && name && employeeId && assignedClass && division) {
      setTeacher({ id, name, employeeId, assignedClass, division });
    } else {
      clearTeacherSession();
    }
    setReady(true);
  }, [clearTeacherSession]);

  useEffect(() => {
    if (teacher) void loadAttendance(attendanceDate);
  }, [teacher, attendanceDate, loadAttendance]);

  const counts = useMemo(() => ({
    Present: students.filter((student) => student.status === "Present").length,
    Absent: students.filter((student) => student.status === "Absent").length,
    "Sick Leave": students.filter((student) => student.status === "Sick Leave").length,
    Leave: students.filter((student) => student.status === "Leave").length,
    unmarked: students.filter((student) => !student.status).length,
  }), [students]);

  async function signIn(event: FormEvent) {
    event.preventDefault();
    setLoginLoading(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch("http://localhost:3008/api/teachers/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ employeeId: teacherCode.trim(), password }),
      });
      const result = await response.json();
      if (!response.ok) {
        throw new Error(typeof result.message === "string" ? result.message : "Invalid teacher ID or password.");
      }
      const login = result as TeacherLoginResponse;
      sessionStorage.setItem("educore-teacher-token", login.token);
      sessionStorage.setItem("educore-teacher-id", login.teacher.id);
      sessionStorage.setItem("educore-teacher-name", login.teacher.name);
      sessionStorage.setItem("educore-teacher-code", login.teacher.employeeId);
      sessionStorage.setItem("educore-teacher-class", login.teacher.assignedClass);
      sessionStorage.setItem("educore-teacher-division", login.teacher.division);
      setTeacher(login.teacher);
      setPassword("");
    } catch (loginError) {
      setError(loginError instanceof Error ? loginError.message : "Unable to sign in.");
    } finally {
      setLoginLoading(false);
    }
  }

  function updateStudent(studentId: string, update: Partial<StudentAttendance>) {
    setStudents((current) => current.map((student) => student.id === studentId
      ? {
        ...student,
        ...update,
        ...("status" in update && update.status !== "Sick Leave" && update.status !== "Leave" ? { comment: "" } : {}),
      }
      : student));
    setMessage("");
  }

  function markAllPresent() {
    setStudents((current) => current.map((student) => ({ ...student, status: "Present", comment: "" })));
    setMessage("");
  }

  async function saveAttendance() {
    if (counts.unmarked > 0) {
      setError("Choose an attendance status for every student before saving.");
      return;
    }
    const token = sessionStorage.getItem("educore-teacher-token");
    if (!token) {
      clearTeacherSession();
      setError("Sign in again to save attendance.");
      return;
    }
    setSaving(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch("http://localhost:3008/api/attendance", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          date: attendanceDate,
          records: students.map(({ id, status, comment }) => ({ studentId: id, status: status!, comment })),
        }),
      });
      const result = await response.json();
      if (response.status === 401) {
        clearTeacherSession();
        throw new Error("Your teacher session has expired. Sign in again.");
      }
      if (!response.ok) throw new Error(typeof result.message === "string" ? result.message : "Could not save attendance.");
      setMessage(`Attendance saved for ${students.length} student${students.length === 1 ? "" : "s"}.`);
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Could not save attendance.");
    } finally {
      setSaving(false);
    }
  }

  async function downloadMonthlyReport() {
    const token = sessionStorage.getItem("educore-teacher-token");
    if (!token) {
      clearTeacherSession();
      setError("Sign in again to download the attendance report.");
      return;
    }
    setDownloadingReport(true);
    setError("");
    setMessage("");
    try {
      const params = new URLSearchParams({
        month: reportMonth,
        className: teacher!.assignedClass,
        division: teacher!.division,
      });
      const response = await fetch(`http://localhost:3008/api/attendance/report?${params}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const result = await response.json();
      if (response.status === 401) {
        clearTeacherSession();
        throw new Error("Your teacher session has expired. Sign in again.");
      }
      if (!response.ok) {
        throw new Error(typeof result.message === "string" ? result.message : "Could not download the attendance report.");
      }

      const report = result as MonthlyReportResponse;
      const csvCell = (value: string | number) => {
        let text = String(value);
        if (/^[\s]*[=+\-@\t\r]/.test(text)) text = `'${text}`;
        return `"${text.replace(/"/g, '""')}"`;
      };
      const summaryHeaders = ["Present days", "Absent days", "Sick leave days", "Leave days", "Marked days", "Attendance %"];
      const rows: Array<Array<string | number>> = [
        ["Monthly attendance report", report.month],
        ["Class", report.className, "Division", report.division],
        [],
        ["Admission number", "Student", ...report.dates, ...summaryHeaders],
        ...report.students.map((student) => {
          const statuses = report.dates.map((date) => student.attendance[date] ?? "");
          const present = statuses.filter((status) => status === "Present").length;
          const absent = statuses.filter((status) => status === "Absent").length;
          const sickLeave = statuses.filter((status) => status === "Sick Leave").length;
          const leave = statuses.filter((status) => status === "Leave").length;
          const marked = present + absent + sickLeave + leave;
          const percentage = marked ? `${((present / marked) * 100).toFixed(1)}%` : "0.0%";
          return [student.admissionNo, student.name, ...statuses, present, absent, sickLeave, leave, marked, percentage];
        }),
      ];
      const csv = `\uFEFF${rows.map((row) => row.map(csvCell).join(",")).join("\r\n")}`;
      const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
      const link = document.createElement("a");
      link.href = url;
      const fileClass = `${report.className}-${report.division}`.replace(/[<>:"/\\|?*\x00-\x1f]/g, "-");
      link.download = `attendance-${fileClass}-${report.month}.csv`;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setMessage(`Monthly attendance report downloaded for ${report.className}, Division ${report.division}.`);
    } catch (reportError) {
      setError(reportError instanceof Error ? reportError.message : "Could not download the attendance report.");
    } finally {
      setDownloadingReport(false);
    }
  }

  if (!ready) return null;

  return (
    <main className={styles.page}>
      <header className={styles.header}>
        <button className={styles.backButton} onClick={() => router.push("/dashboard")} aria-label="Back to dashboard"><ArrowLeft size={18} /></button>
        <div className={styles.brand}><div className={styles.brandIcon}><ClipboardCheck size={19} /></div><div><span>School ERP</span><h1>Class attendance</h1></div></div>
      </header>

      {!teacher ? (
        <section className={styles.loginCard}>
          <div className={styles.loginIcon}><ClipboardCheck size={24} /></div>
          <h2>Teacher sign in</h2>
          <p>Sign in with the teacher ID and password provided by your school to access your assigned class.</p>
          <form onSubmit={signIn}>
            <label>Teacher ID<input required autoComplete="username" value={teacherCode} onChange={(event) => setTeacherCode(event.target.value)} placeholder="Enter your teacher code" /></label>
            <label>Password<input required type="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} placeholder="Enter your password" /></label>
            {error && <div className={styles.error} role="alert">{error}</div>}
            <button type="submit" className={styles.primaryButton} disabled={loginLoading}>{loginLoading ? "Signing in…" : "Sign in to attendance"}</button>
          </form>
        </section>
      ) : (
        <section className={styles.attendance}>
          <div className={styles.classBanner}>
            <div><span>Assigned class</span><h2>{teacher.assignedClass} <b>·</b> Division {teacher.division}</h2><p>{teacher.name} · Teacher ID {teacher.employeeId}</p></div>
            <button className={styles.logoutButton} onClick={clearTeacherSession}><LogOut size={15} /> Sign out</button>
          </div>

          <div className={styles.controls}>
            <label className={styles.dateControl}><CalendarDays size={17} /><span>Attendance date</span><input type="date" max={localDateValue()} value={attendanceDate} onChange={(event) => { if (event.target.value) setAttendanceDate(event.target.value); }} /></label>
            <button className={styles.markAllButton} onClick={markAllPresent} disabled={loading || students.length === 0}><Check size={16} /> Mark all present</button>
          </div>

          <section className={styles.reportControls} aria-label="Monthly attendance report">
            <div><h2>Monthly attendance report</h2><p>Download saved attendance as a CSV spreadsheet.</p></div>
            <label><span>Month</span><input type="month" value={reportMonth} onChange={(event) => { if (event.target.value) setReportMonth(event.target.value); }} /></label>
            <label><span>Class</span><select value={`${teacher.assignedClass}|${teacher.division}`} aria-label="Class (your assigned class)"><option value={`${teacher.assignedClass}|${teacher.division}`}>{teacher.assignedClass} · Division {teacher.division}</option></select></label>
            <button className={styles.primaryButton} onClick={() => { void downloadMonthlyReport(); }} disabled={downloadingReport}><Download size={16} />{downloadingReport ? "Preparing…" : "Download report"}</button>
          </section>

          <div className={styles.summary}>
            <div><span>Students</span><strong>{students.length}</strong></div>
            <div className={styles.presentSummary}><span>Present</span><strong>{counts.Present}</strong></div>
            <div className={styles.absentSummary}><span>Absent</span><strong>{counts.Absent}</strong></div>
            <div className={styles.sickSummary}><span>Sick leave</span><strong>{counts["Sick Leave"]}</strong></div>
            <div className={styles.leaveSummary}><span>Leave</span><strong>{counts.Leave}</strong></div>
            <div className={styles.unmarkedSummary}><span>Unmarked</span><strong>{counts.unmarked}</strong></div>
          </div>

          {error && <div className={styles.errorBanner} role="alert">{error}</div>}
          {message && <div className={styles.successBanner} role="status">{message}</div>}

          <section className={styles.rosterCard}>
            <div className={styles.rosterHeading}><div><h2>Attendance grid</h2><p>Students in your signed-in class are listed below. Select one status for each student.</p></div><span>{attendanceDate}</span></div>
            {loading ? <div className={styles.emptyState}>Loading class register…</div> : students.length === 0 ? (
              <div className={styles.emptyState}>No active students are assigned to {teacher.assignedClass}, Division {teacher.division}.</div>
            ) : (
              <div className={styles.tableWrap}>
                <table aria-label={`${teacher.assignedClass}, Division ${teacher.division} attendance for ${attendanceDate}`}>
                  <thead><tr><th>Student</th>{attendanceStatuses.map((status) => <th className={styles.statusHeading} key={status}>{status}</th>)}<th>Leave comment</th></tr></thead>
                  <tbody>
                    {students.map((student) => (
                      <tr key={student.id}>
                        <td><strong>{student.name}</strong><small>{student.admissionNo} · {student.id}</small></td>
                        {attendanceStatuses.map((status) => (
                          <td className={styles.statusCell} key={status}>
                            <button
                              type="button"
                              className={`${styles.statusChoice} ${student.status === status ? statusClasses[status] : ""}`}
                              aria-label={`${student.name}: ${status}`}
                              aria-pressed={student.status === status}
                              title={`${student.name}: ${status}`}
                              onClick={() => updateStudent(student.id, { status })}
                            >
                              {student.status === status ? <Check size={16} aria-hidden="true" /> : <span aria-hidden="true">—</span>}
                            </button>
                          </td>
                        ))}
                        <td>{student.status === "Sick Leave" || student.status === "Leave" ? (
                          <textarea rows={2} maxLength={500} value={student.comment} onChange={(event) => updateStudent(student.id, { comment: event.target.value })} placeholder="Optional leave comment" aria-label={`Leave comment for ${student.name}`} />
                        ) : <span className={styles.noComment}>—</span>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <div className={styles.rosterFooter}>
              <span>{counts.unmarked ? `${counts.unmarked} student${counts.unmarked === 1 ? "" : "s"} still need a status` : "All students have a status selected"}</span>
              <button className={styles.primaryButton} onClick={() => { void saveAttendance(); }} disabled={saving || loading || students.length === 0 || counts.unmarked > 0}><Save size={16} /> {saving ? "Saving…" : "Save attendance"}</button>
            </div>
          </section>
        </section>
      )}
    </main>
  );
}
