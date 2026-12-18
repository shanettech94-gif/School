"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Activity, BookOpen, CalendarDays, KeyRound, LogOut, WalletCards } from "lucide-react";
import { apiErrorMessage, readJson } from "@/lib/api";
import { ThemeToggle } from "../theme";
import styles from "./portal.module.css";

type PortalRole = "student" | "parent";

type PortalChild = {
  id: string;
  name: string;
  admissionNo: string;
  course: string;
  division: string;
  photoDataUrl: string;
};

type AttendanceEntry = {
  date: string;
  status: string;
  className: string;
  division: string;
  comment: string;
};

type FeeEntry = {
  id: string;
  category: string;
  description: string;
  academicYear: string;
  term: string;
  amount: number;
  paidAmount: number;
  balance: number;
  dueDate: string;
  status: string;
  payments: Array<{ id: string; amount: number; paidAt: string; method: string; reference: string }>;
};

type ExamEntry = {
  id: string;
  title: string;
  examType: string;
  subjectName: string;
  examDate: string;
  startTime: string;
  endTime: string;
  maxMarks: number;
  venue: string;
  termId: string;
};

type StudentPortalData = {
  profile: {
    id: string;
    name: string;
    admissionNo: string;
    firstName: string;
    middleName: string;
    lastName: string;
    dateOfBirth: string;
    course: string;
    division: string;
    academicYear: string;
    photoDataUrl: string;
  };
  attendanceSummary: {
    totalMarked: number;
    daysCounted: number;
    present: number;
    absent: number;
    sickLeave: number;
    leave: number;
    percentage: number | null;
  };
  attendance: AttendanceEntry[];
  fees: FeeEntry[];
  pendingFees: number;
  exams: ExamEntry[];
};

type PortalPayload = {
  role: PortalRole;
  student?: StudentPortalData;
  children?: PortalChild[];
  selectedStudent?: StudentPortalData | null;
};

const currency = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2 });
const displayDate = (value: string) => {
  if (!value) return "—";
  const parsed = new Date(`${value.slice(0, 10)}T00:00:00`);
  return Number.isNaN(parsed.getTime()) ? value : parsed.toLocaleDateString();
};

export default function PortalDashboard({ role }: { role: PortalRole }) {
  const router = useRouter();
  const [payload, setPayload] = useState<PortalPayload | null>(null);
  const childrenLoaded = useRef<PortalChild[] | null>(null);
  // A parent's chosen child survives a page reload for this browser tab.
  const [selectedStudentId, setSelectedStudentIdState] = useState(() =>
    typeof window === "undefined" || role !== "parent" ? "" : window.sessionStorage.getItem("educore-parent-selected-student") ?? "");
  const setSelectedStudentId = (id: string) => {
    if (id) window.sessionStorage.setItem("educore-parent-selected-student", id);
    else window.sessionStorage.removeItem("educore-parent-selected-student");
    setSelectedStudentIdState(id);
  };
  const [tab, setTab] = useState<"overview" | "attendance" | "fees" | "exams">("overview");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [accountName, setAccountName] = useState("");

  useEffect(() => {
    let active = true;
    const tokenKey = `educore-${role}-token`;
    const token = window.localStorage.getItem(tokenKey);
    if (!token) {
      router.replace(`/${role}-login`);
      return () => { active = false; };
    }
    setAccountName(window.localStorage.getItem(`educore-${role}-name`) ?? "");
    setLoading(true);
    setError("");
    // After the first load the parent already has the children list, so only the chosen child is fetched.
    const haveChildren = Boolean(childrenLoaded.current?.length);
    const query = role === "parent" && selectedStudentId
      ? `?studentId=${encodeURIComponent(selectedStudentId)}${haveChildren ? "&children=0" : ""}`
      : "";
    void fetch(`http://localhost:3008/api/portal/dashboard${query}`, {
      headers: { Authorization: `Bearer ${token}` },
    }).then(async (response) => {
      const result = await readJson<PortalPayload>(response);
      if (response.status === 401) {
        window.localStorage.removeItem(tokenKey);
        window.localStorage.removeItem(`educore-${role}-name`);
        window.localStorage.removeItem("educore-portal-role");
        router.replace(`/${role}-login`);
        throw new Error("Your session expired. Please sign in again.");
      }
      const message = apiErrorMessage(result, "");
      // Only a temporary password sends the user to change it; any other 403 is shown as an error.
      if (response.status === 403 && /temporary password/i.test(message)) {
        router.replace("/portal-change-password");
        return null;
      }
      if (response.status === 403 && selectedStudentId) {
        // The remembered child is no longer linked to this parent: fall back to the default child.
        setSelectedStudentId("");
        return null;
      }
      if (!response.ok) throw new Error(message || "Could not load portal records.");
      return result as PortalPayload;
    }).then((result) => {
      if (!active || !result) return;
      if (result.children) childrenLoaded.current = result.children;
      setPayload({ ...result, children: result.children ?? childrenLoaded.current ?? [] });
      if (role === "parent" && !selectedStudentId && result.selectedStudent?.profile.id) {
        setSelectedStudentId(result.selectedStudent.profile.id);
      }
    }).catch((loadError: unknown) => {
      if (active) setError(loadError instanceof Error ? loadError.message : "Could not load portal records.");
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [role, router, selectedStudentId]);

  const studentData = role === "student" ? payload?.student : payload?.selectedStudent;
  const children = payload?.children ?? [];
  const tabs = useMemo(() => [
    { id: "overview" as const, label: "Overview", icon: Activity },
    { id: "attendance" as const, label: "Attendance", icon: CalendarDays },
    { id: "fees" as const, label: "Fees", icon: WalletCards },
    { id: "exams" as const, label: "Examinations", icon: BookOpen },
  ], []);

  function signOut() {
    window.localStorage.removeItem(`educore-${role}-token`);
    window.localStorage.removeItem(`educore-${role}-name`);
    window.localStorage.removeItem("educore-portal-role");
    window.sessionStorage.removeItem("educore-parent-selected-student");
    router.replace(`/${role}-login`);
  }

  if (loading && !payload) {
    return <main className={styles.portalPage}><div className={styles.portalLoading}>Loading your school records...</div></main>;
  }

  return (
    <main className={styles.portalPage}>
      <header className={styles.portalHeader}>
        <div className={styles.portalBrand}><div className={styles.brandIcon}><BookOpen size={18} /></div><div><span>NEXALYS EDU CORE</span><strong>{role === "student" ? "Student Portal" : "Parent Portal"}</strong></div></div>
        <div className={styles.portalHeaderActions}><ThemeToggle /><span className={styles.portalAccountName}>{accountName}</span><button className={styles.outlineButton} onClick={() => router.push("/portal-change-password")}><KeyRound size={15} /> Change password</button><button className={styles.outlineButton} onClick={signOut}><LogOut size={15} /> Sign out</button></div>
      </header>

      <section className={styles.portalContent}>
        {error && <div className={styles.portalError} role="alert">{error}</div>}
        {role === "parent" && (
          <div className={styles.childPicker}>
            <label htmlFor="linked-child">Viewing child</label>
            <select id="linked-child" value={selectedStudentId} onChange={(event) => setSelectedStudentId(event.target.value)}>
              {children.map((child) => <option key={child.id} value={child.id}>{child.name} · {child.admissionNo}</option>)}
            </select>
            <span>{children.length} linked student{children.length === 1 ? "" : "s"}</span>
          </div>
        )}

        {loading && payload && <div className={styles.refreshing}>Refreshing selected student records...</div>}
        {studentData ? (
          <>
            <section className={styles.studentHero}>
              <div className={styles.studentPortrait}>
                {studentData.profile.photoDataUrl
                  ? <img src={studentData.profile.photoDataUrl} alt={`${studentData.profile.name} portrait`} />
                  : <span>{studentData.profile.name.split(/\s+/).map((part) => part[0]).join("").slice(0, 2).toUpperCase()}</span>}
              </div>
              <div className={styles.studentIdentity}>
                <span>{role === "student" ? "YOUR STUDENT PROFILE" : "LINKED STUDENT PROFILE"}</span>
                <h1>{studentData.profile.name}</h1>
                <p>{studentData.profile.course || "Class not set"}{studentData.profile.division ? ` · Division ${studentData.profile.division}` : ""} · Admission {studentData.profile.admissionNo}</p>
                <small>{studentData.profile.academicYear ? `Academic year ${studentData.profile.academicYear}` : "Academic year not set"}</small>
              </div>
            </section>

            <nav className={styles.portalTabs} aria-label="Portal sections">
              {tabs.map(({ id, label, icon: Icon }) => <button key={id} className={tab === id ? styles.activePortalTab : ""} onClick={() => setTab(id)}><Icon size={16} />{label}</button>)}
            </nav>

            {tab === "overview" && (
              <>
                <div className={styles.portalStats}>
                  <article><span>Attendance</span><strong>{studentData.attendanceSummary.percentage === null ? "—" : `${studentData.attendanceSummary.percentage}%`}</strong><small>{studentData.attendanceSummary.present} present of {studentData.attendanceSummary.daysCounted} attendance days</small></article>
                  <article><span>Outstanding fees</span><strong>{currency.format(studentData.pendingFees)}</strong><small>Based on recorded invoices</small></article>
                  <article><span>Upcoming examinations</span><strong>{studentData.exams.filter((exam) => exam.examDate >= new Date().toISOString().slice(0, 10)).length}</strong><small>Scheduled for your class</small></article>
                </div>
                <div className={styles.portalGrid}>
                  <section className={styles.portalPanel}>
                    <div className={styles.panelHeading}><h2>Recent attendance</h2><button onClick={() => setTab("attendance")}>View all</button></div>
                    {studentData.attendance.length ? <div className={styles.compactList}>{studentData.attendance.slice(-5).reverse().map((entry) => <div key={`${entry.date}-${entry.status}`}><span>{displayDate(entry.date)}</span><strong>{entry.status}</strong></div>)}</div> : <p className={styles.noRecords}>No attendance entries have been recorded.</p>}
                  </section>
                  <section className={styles.portalPanel}>
                    <div className={styles.panelHeading}><h2>Upcoming exams</h2><button onClick={() => setTab("exams")}>View all</button></div>
                    {studentData.exams.filter((exam) => exam.examDate >= new Date().toISOString().slice(0, 10)).slice(0, 5).length
                      ? <div className={styles.compactList}>{studentData.exams.filter((exam) => exam.examDate >= new Date().toISOString().slice(0, 10)).slice(0, 5).map((exam) => <div key={exam.id}><span>{displayDate(exam.examDate)} · {exam.subjectName}</span><strong>{exam.title}</strong></div>)}</div>
                      : <p className={styles.noRecords}>No upcoming examinations are scheduled for this class.</p>}
                  </section>
                </div>
              </>
            )}

            {tab === "attendance" && (
              <section className={styles.portalPanel}>
                <div className={styles.panelHeading}><h2>Attendance history</h2><span>{studentData.attendanceSummary.percentage === null ? "No records" : `${studentData.attendanceSummary.percentage}% present`}</span></div>
                {studentData.attendance.length ? <div className={styles.portalTableWrap}><table><thead><tr><th>Date</th><th>Status</th><th>Class</th><th>Note</th></tr></thead><tbody>{[...studentData.attendance].reverse().map((entry) => <tr key={`${entry.date}-${entry.status}`}><td>{displayDate(entry.date)}</td><td><span className={styles.statusPill}>{entry.status}</span></td><td>{entry.className}{entry.division ? ` · ${entry.division}` : ""}</td><td>{entry.comment || "—"}</td></tr>)}</tbody></table></div> : <p className={styles.noRecords}>No attendance entries have been recorded.</p>}
              </section>
            )}

            {tab === "fees" && (
              <section className={styles.portalPanel}>
                <div className={styles.panelHeading}><h2>Fee invoices and payments</h2><strong>{currency.format(studentData.pendingFees)} outstanding</strong></div>
                {studentData.fees.length ? <div className={styles.portalTableWrap}><table><thead><tr><th>Invoice</th><th>Description</th><th>Due</th><th>Total</th><th>Paid</th><th>Balance</th><th>Status</th></tr></thead><tbody>{studentData.fees.map((fee) => <tr key={fee.id}><td>{fee.id}</td><td>{fee.category} · {fee.description}<small>{fee.academicYear}{fee.term ? ` · ${fee.term}` : ""}</small></td><td>{displayDate(fee.dueDate)}</td><td>{currency.format(fee.amount)}</td><td>{currency.format(fee.paidAmount)}</td><td>{currency.format(fee.balance)}</td><td><span className={styles.statusPill}>{fee.status}</span></td></tr>)}</tbody></table>
                  <div className={styles.paymentHistory}><h3>Recorded payments</h3>{studentData.fees.flatMap((fee) => fee.payments.map((payment) => ({ ...payment, feeId: fee.id, description: fee.description }))).length
                    ? studentData.fees.flatMap((fee) => fee.payments.map((payment) => ({ ...payment, feeId: fee.id, description: fee.description }))).map((payment) => <div key={payment.id}><span>{displayDate(payment.paidAt)} · {payment.feeId} · {payment.method}{payment.reference ? ` · ${payment.reference}` : ""}</span><strong>{currency.format(payment.amount)}</strong></div>)
                    : <p className={styles.noRecords}>No confirmed payments have been recorded.</p>}</div>
                </div> : <p className={styles.noRecords}>No fee invoices have been recorded.</p>}
              </section>
            )}

            {tab === "exams" && (
              <section className={styles.portalPanel}>
                <div className={styles.panelHeading}><h2>Examination schedule</h2><span>Schedules published for this class</span></div>
                {studentData.exams.length ? <div className={styles.portalTableWrap}><table><thead><tr><th>Date</th><th>Examination</th><th>Subject</th><th>Time</th><th>Maximum marks</th><th>Venue</th></tr></thead><tbody>{studentData.exams.map((exam) => <tr key={exam.id}><td>{displayDate(exam.examDate)}</td><td>{exam.title}<small>{exam.examType}</small></td><td>{exam.subjectName}</td><td>{exam.startTime}–{exam.endTime}</td><td>{exam.maxMarks}</td><td>{exam.venue || "—"}</td></tr>)}</tbody></table></div> : <p className={styles.noRecords}>No examination schedule is available for this class.</p>}
                <p className={styles.portalFootnote}>Published examination results are not available in the existing ERP yet.</p>
              </section>
            )}
          </>
        ) : !loading && !error ? <div className={styles.noRecords}>No linked student record is currently available for this portal account.</div> : null}
      </section>
    </main>
  );
}
