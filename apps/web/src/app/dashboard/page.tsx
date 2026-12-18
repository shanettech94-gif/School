"use client";

import { readJson } from "@/lib/api";
import {
  Users,
  GraduationCap,
  ClipboardCheck,
  WalletCards,
  Megaphone,
  ArrowUpRight,
} from "lucide-react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import styles from "./dashboard.module.css";

type DashboardOverview = {
  stats: {
    totalStudents: number;
    totalTeachers: number;
    studentsPresent: number;
    attendanceRate: number;
    attendanceDate: string | null;
    feeCollected: number;
    feeCollectedMonth: string;
  };
  attendance: Array<{
    date: string;
    day: string;
    present: number;
    absent: number;
    presentCount: number;
    absentCount: number;
    marked: number;
  }>;
  attendanceClasses: string[];
  enrollment: Array<{ name: string; value: number }>;
  activities: Array<{
    title: string;
    detail: string;
    date: string;
    time: string;
    tone: "blue" | "green" | "orange" | "violet";
  }>;
};

type AttendancePeriod = "day" | "week" | "month" | "year" | "all";

type AttendanceRoster = {
  items: Array<{
    id: string;
    name: string;
    admissionNo: string;
    course: string;
    division: string;
    status: "Present" | "Absent" | "Sick Leave" | "Leave" | null;
  }>;
  total: number;
  page: number;
  pageSize: number;
  attendanceDate: string | null;
};

const ROSTER_PAGE_SIZE = 25;

function isAttendanceRoster(value: unknown): value is AttendanceRoster {
  if (!value || typeof value !== "object") return false;
  const record = value as Record<string, unknown>;
  return Array.isArray(record.items) && typeof record.total === "number" && typeof record.page === "number";
}

const enrollmentColors = ["#4267e9", "#6c8bf3", "#8da8f7", "#b4c5f7", "#9d83df", "#61b994"];

function isDashboardOverview(value: unknown): value is DashboardOverview {
  if (!value || typeof value !== "object") return false;
  const record = value as Record<string, unknown>;
  if (!record.stats || typeof record.stats !== "object") return false;
  const stats = record.stats as Record<string, unknown>;
  return typeof stats.totalStudents === "number"
    && typeof stats.totalTeachers === "number"
    && typeof stats.studentsPresent === "number"
    && typeof stats.attendanceRate === "number"
    && (typeof stats.attendanceDate === "string" || stats.attendanceDate === null)
    && typeof stats.feeCollected === "number"
    && typeof stats.feeCollectedMonth === "string"
    && Array.isArray(record.attendance)
    && Array.isArray(record.attendanceClasses)
    && Array.isArray(record.enrollment)
    && Array.isArray(record.activities);
}

function formatCurrency(value: number) {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 2,
  }).format(value);
}

function formatMonth(value: string) {
  const [year, month] = value.split("-").map(Number);
  if (!year || !month) return value;
  return new Intl.DateTimeFormat("en-IN", { month: "long", year: "numeric" }).format(new Date(year, month - 1, 1));
}

function formatDate(value: string) {
  const [year, month, day] = value.split("-").map(Number);
  if (!year || !month || !day) return value;
  return new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short" }).format(new Date(year, month - 1, day));
}

function dateKey(value: Date) {
  const year = value.getFullYear();
  const month = String(value.getMonth() + 1).padStart(2, "0");
  const day = String(value.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function startOfWeek(value: Date) {
  const start = new Date(value.getFullYear(), value.getMonth(), value.getDate());
  start.setDate(start.getDate() - ((start.getDay() + 6) % 7));
  return start;
}

export default function Dashboard() {
  const router = useRouter();
  const [overview, setOverview] = useState<DashboardOverview | null>(null);
  const [apiStatus, setApiStatus] = useState("Connecting...");
  const [loadError, setLoadError] = useState("");
  const [sessionReady, setSessionReady] = useState(false);
  const [adminName, setAdminName] = useState("Administrator");
  const [attendanceClass, setAttendanceClass] = useState("all");
  const [attendancePeriod, setAttendancePeriod] = useState<AttendancePeriod>("week");
  const [roster, setRoster] = useState<AttendanceRoster | null>(null);
  const [rosterPage, setRosterPage] = useState(1);
  const [rosterLoading, setRosterLoading] = useState(false);
  const [rosterError, setRosterError] = useState("");

  useEffect(() => {
    const token = window.localStorage.getItem("educore-admin-token");
    if (!token) {
      router.replace("/signin");
      return;
    }

    setAdminName(window.localStorage.getItem("educore-admin-name") ?? "Administrator");
    setSessionReady(true);
    const controller = new AbortController();
    let active = true;

    async function loadOverview() {
      try {
        const response = await fetch("http://localhost:3008/api/dashboard/overview", {
          headers: { Authorization: `Bearer ${token}` },
          signal: controller.signal,
        });
        if (response.status === 401) {
          window.localStorage.removeItem("educore-admin-token");
          window.localStorage.removeItem("educore-admin-email");
          window.localStorage.removeItem("educore-admin-name");
          window.localStorage.removeItem("educore-school-id");
          window.localStorage.removeItem("educore-school-name");
          router.replace("/signin");
          throw new Error("Your session expired. Please sign in again.");
        }
        if (!response.ok) throw new Error("Could not load dashboard records.");
        const result: unknown = await readJson<unknown>(response);
        if (!isDashboardOverview(result)) throw new Error("The dashboard data response was invalid.");
        if (active) {
          setOverview(result);
          setApiStatus("Live");
          setLoadError("");
        }
      } catch (error) {
        if (!active || (error instanceof Error && error.name === "AbortError")) return;
        setApiStatus("Unavailable");
        setLoadError(error instanceof Error ? error.message : "Could not load dashboard records.");
      }
    }

    void loadOverview();
    return () => {
      active = false;
      controller.abort();
    };
  }, [router]);

  // The roster is loaded one page at a time so the dashboard stays fast with many students.
  useEffect(() => {
    if (!sessionReady || !overview) return;
    const token = window.localStorage.getItem("educore-admin-token");
    if (!token) return;
    const controller = new AbortController();
    const params = new URLSearchParams({ page: String(rosterPage), pageSize: String(ROSTER_PAGE_SIZE), course: attendanceClass });
    setRosterLoading(true);
    setRosterError("");
    fetch(`http://localhost:3008/api/dashboard/attendance-students?${params}`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: controller.signal,
    })
      .then((response) => {
        if (response.status === 401) {
          router.replace("/signin");
          throw new Error("Your session expired. Please sign in again.");
        }
        if (!response.ok) throw new Error("Could not load the student attendance list.");
        return response.json();
      })
      .then((result: unknown) => {
        if (!isAttendanceRoster(result)) throw new Error("The student attendance list response was invalid.");
        setRoster(result);
        setRosterLoading(false);
      })
      .catch((error: unknown) => {
        if (error instanceof Error && error.name === "AbortError") return;
        setRosterLoading(false);
        setRosterError(error instanceof Error ? error.message : "Could not load the student attendance list.");
      });
    return () => controller.abort();
  }, [sessionReady, overview, attendanceClass, rosterPage, router]);

  if (!sessionReady) return null;

  const now = new Date();
  const hour = now.getHours();
  const greeting = hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
  const todayLabel = new Intl.DateTimeFormat("en-IN", {
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric",
  }).format(now);
  const stats = overview?.stats;
  const weekStart = dateKey(startOfWeek(now));
  const monthStart = `${dateKey(new Date(now.getFullYear(), now.getMonth(), 1))}`;
  const yearStart = `${now.getFullYear()}-01-01`;
  const selectedAttendance = (overview?.attendance ?? []).filter((entry) => {
    if (attendancePeriod === "all") return true;
    if (attendancePeriod === "day") return entry.date === stats?.attendanceDate;
    if (attendancePeriod === "week") return entry.date >= weekStart && entry.date <= dateKey(now);
    if (attendancePeriod === "month") return entry.date >= monthStart && entry.date <= dateKey(now);
    return entry.date >= yearStart && entry.date <= dateKey(now);
  });
  const attendanceBuckets = new Map<string, {
    date: string;
    presentCount: number;
    absentCount: number;
    marked: number;
  }>();
  for (const entry of selectedAttendance) {
    const bucketKey = attendancePeriod === "year" || attendancePeriod === "all"
      ? entry.date.slice(0, 7)
      : entry.date;
    const bucket = attendanceBuckets.get(bucketKey) ?? {
      date: bucketKey,
      presentCount: 0,
      absentCount: 0,
      marked: 0,
    };
    bucket.presentCount += entry.presentCount;
    bucket.absentCount += entry.absentCount;
    bucket.marked += entry.marked;
    attendanceBuckets.set(bucketKey, bucket);
  }
  const attendanceTrend = [...attendanceBuckets.values()].map((bucket) => {
    const bucketDate = new Date(`${bucket.date}${bucket.date.length === 7 ? "-01" : ""}T12:00:00`);
    const day = bucket.date.length === 7
      ? new Intl.DateTimeFormat("en-IN", { month: "short", year: "2-digit" }).format(bucketDate)
      : new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short" }).format(bucketDate);
    return {
      day,
      present: bucket.marked ? Math.round((bucket.presentCount / bucket.marked) * 100) : 0,
      absent: bucket.marked ? Math.round((bucket.absentCount / bucket.marked) * 100) : 0,
    };
  });
  const attendancePeriodLabel: Record<AttendancePeriod, string> = {
    day: "Latest day",
    week: "This week",
    month: "This month",
    year: "This year",
    all: "All time",
  };
  const attendanceClasses = overview?.attendanceClasses ?? [];
  const visibleAttendanceStudents = roster?.items ?? [];
  const rosterLastPage = roster ? Math.max(1, Math.ceil(roster.total / ROSTER_PAGE_SIZE)) : 1;
  const attendanceGroups = visibleAttendanceStudents.reduce<Array<{
    course: string;
    division: string;
    students: typeof visibleAttendanceStudents;
  }>>((groups, student) => {
    const lastGroup = groups[groups.length - 1];
    if (lastGroup && lastGroup.course === student.course && lastGroup.division === student.division) {
      lastGroup.students.push(student);
    } else {
      groups.push({ course: student.course, division: student.division, students: [student] });
    }
    return groups;
  }, []);
  const cards = [
    { label: "Total Students", value: stats ? stats.totalStudents.toLocaleString("en-IN") : "—", note: "Student records", icon: GraduationCap, tone: "blue", route: "/dashboard/students" },
    { label: "Total Teachers", value: stats ? stats.totalTeachers.toLocaleString("en-IN") : "—", note: "Teacher records", icon: Users, tone: "violet", route: "/dashboard/teachers" },
    {
      label: "Students Present",
      value: stats ? stats.studentsPresent.toLocaleString("en-IN") : "—",
      note: stats?.attendanceDate
        ? `${stats.attendanceRate}% present · ${formatDate(stats.attendanceDate)}`
        : "No attendance recorded",
      icon: ClipboardCheck,
      tone: "green",
      route: "/dashboard/attendance",
    },
    {
      label: "Fee Collected",
      value: stats ? formatCurrency(stats.feeCollected) : "—",
      note: stats ? `Payments received in ${formatMonth(stats.feeCollectedMonth)}` : "Current month",
      icon: WalletCards,
      tone: "orange",
      route: "/dashboard/fees",
    },
  ];

  return (
    <main className={styles.main}>
      <section className={styles.content}>
        <div className={styles.heading}>
          <div>
            <p>{todayLabel} · API: {apiStatus}</p>
            <h1>{greeting}, {adminName}</h1>
          </div>
          <button className={styles.primaryButton} onClick={() => router.push("/dashboard/students")}>+ Add student</button>
        </div>

        {loadError && <p className={styles.dataError} role="alert">{loadError}</p>}

        <div className={styles.statsGrid}>
          {cards.map((stat) => (
            <button className={styles.statCard} key={stat.label} onClick={() => router.push(stat.route)}>
              <div className={`${styles.statIcon} ${styles[stat.tone]}`}><stat.icon size={22} /></div>
              <div className={styles.statBody}>
                <span>{stat.label}</span>
                <strong>{stat.value}</strong>
                <small>{stat.note}</small>
              </div>
            </button>
          ))}
        </div>

        <div className={styles.chartGrid}>
          <article className={styles.card}>
            <div className={styles.cardHeader}>
              <div>
                <h2>Attendance Overview</h2>
                <p>
                  {stats?.attendanceDate
                    ? `Student marks as of ${formatDate(stats.attendanceDate)}`
                    : "All students · no attendance recorded yet"}
                </p>
              </div>
              <div className={styles.attendanceFilters}>
                <label className={styles.attendanceClassFilter}>
                  <span>Period</span>
                  <select
                    aria-label="Attendance period"
                    value={attendancePeriod}
                    onChange={(event) => setAttendancePeriod(event.target.value as AttendancePeriod)}
                  >
                    <option value="day">Day</option>
                    <option value="week">Week</option>
                    <option value="month">Month</option>
                    <option value="year">Year</option>
                    <option value="all">All</option>
                  </select>
                </label>
                <label className={styles.attendanceClassFilter}>
                  <span>Class</span>
                  <select
                    aria-label="Filter attendance by class"
                    value={attendanceClass}
                    onChange={(event) => {
                      setAttendanceClass(event.target.value);
                      setRosterPage(1);
                    }}
                  >
                    <option value="all">All classes</option>
                    {attendanceClasses.map((course) => <option key={course} value={course}>{course}</option>)}
                  </select>
                </label>
              </div>
            </div>
            <div className={styles.chart}>
              {attendanceTrend.length ? (
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={attendanceTrend} margin={{ left: -18, right: 8, top: 10, bottom: 0 }}>
                    <defs><linearGradient id="attendance" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#4267e9" stopOpacity={0.24} /><stop offset="100%" stopColor="#4267e9" stopOpacity={0} /></linearGradient></defs>
                    <CartesianGrid stroke="#edf1f7" vertical={false} />
                    <XAxis dataKey="day" axisLine={false} tickLine={false} tick={{ fill: "#8792a5", fontSize: 12 }} />
                    <YAxis axisLine={false} tickLine={false} tick={{ fill: "#8792a5", fontSize: 12 }} domain={[0, 100]} unit="%" />
                    <Tooltip formatter={(value) => [`${value}%`, ""]} />
                    <Legend />
                    <Area type="monotone" dataKey="present" name="Present" stroke="#4267e9" strokeWidth={3} fill="url(#attendance)" dot={{ r: 3 }} />
                    <Line type="monotone" dataKey="absent" name="Absent" stroke="#e98a52" strokeWidth={2} dot={{ r: 3 }} />
                  </AreaChart>
                </ResponsiveContainer>
              ) : (
                <div className={styles.chartEmpty}>
                  {overview ? `No attendance records for ${attendancePeriodLabel[attendancePeriod].toLowerCase()}.` : loadError ? "Dashboard records are unavailable." : "Loading attendance records..."}
                </div>
              )}
            </div>
            <div className={styles.attendanceRoster}>
              {stats?.totalStudents ? (
                <>
                <div className={styles.attendanceTableScroll}>
                  <table className={styles.attendanceTable}>
                    <thead>
                      <tr><th>Student</th><th>Admission no.</th><th>Attendance</th></tr>
                    </thead>
                    {attendanceGroups.map((group) => (
                      <tbody key={`${group.course}-${group.division}`}>
                        <tr className={styles.attendanceGroupHeading}>
                          <th colSpan={3} scope="rowgroup">
                            {attendanceClass === "all" ? `${group.course} · ` : ""}
                            {group.division ? `Division ${group.division}` : "No division assigned"}
                          </th>
                        </tr>
                        {group.students.map((student) => (
                          <tr key={student.id}>
                            <td>{student.name}</td>
                            <td>{student.admissionNo}</td>
                            <td>
                              <span className={`${styles.attendanceStatus} ${student.status ? styles[`attendance${student.status.replace(" ", "")}`] : ""}`}>
                                {student.status ?? "Not marked"}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    ))}
                    {attendanceGroups.length === 0 && (
                      <tbody>
                        <tr>
                          <td className={styles.attendanceEmpty} colSpan={3}>
                            {rosterError || (rosterLoading || !roster ? "Loading students..." : "No students are assigned to this class.")}
                          </td>
                        </tr>
                      </tbody>
                    )}
                  </table>
                </div>
                {roster && roster.total > 0 && (
                  <nav className={styles.pagination} aria-label="Attendance roster pages">
                    <span>
                      {((roster.page - 1) * ROSTER_PAGE_SIZE + 1).toLocaleString("en-IN")}–{Math.min(roster.page * ROSTER_PAGE_SIZE, roster.total).toLocaleString("en-IN")} of {roster.total.toLocaleString("en-IN")}
                    </span>
                    <div>
                      <button type="button" onClick={() => setRosterPage((page) => Math.max(1, page - 1))} disabled={rosterPage === 1 || rosterLoading}>Previous</button>
                      <strong>Page {rosterPage.toLocaleString("en-IN")} of {rosterLastPage.toLocaleString("en-IN")}</strong>
                      <button type="button" onClick={() => setRosterPage((page) => page + 1)} disabled={rosterPage >= rosterLastPage || rosterLoading}>Next</button>
                    </div>
                  </nav>
                )}
                </>
              ) : (
                <p className={styles.attendanceEmpty}>
                  {overview ? "No student records available." : loadError ? "Dashboard records are unavailable." : "Loading student records..."}
                </p>
              )}
            </div>
          </article>

          <article className={styles.card}>
            <div className={styles.cardHeader}>
              <div><h2>Student Enrollment</h2><p>Distribution by class</p></div>
              <button onClick={() => router.push("/dashboard/students")}>View students <ArrowUpRight size={14} /></button>
            </div>
            <div className={styles.donutWrap}>
              <div className={styles.donut}>
                {overview?.enrollment.length ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie data={overview.enrollment} dataKey="value" innerRadius={62} outerRadius={82} paddingAngle={3} stroke="none">
                        {overview.enrollment.map((entry, index) => <Cell key={entry.name} fill={enrollmentColors[index % enrollmentColors.length]} />)}
                      </Pie>
                      <Tooltip />
                    </PieChart>
                  </ResponsiveContainer>
                ) : null}
                <div className={styles.donutLabel}><strong>{stats ? stats.totalStudents.toLocaleString("en-IN") : "—"}</strong><span>Students</span></div>
              </div>
              {overview?.enrollment.length ? (
                <div className={styles.legend}>
                  {overview.enrollment.map((item, index) => (
                    <div key={item.name}>
                      <span><i style={{ background: enrollmentColors[index % enrollmentColors.length] }} />{item.name}</span>
                      <strong>{item.value.toLocaleString("en-IN")}</strong>
                    </div>
                  ))}
                </div>
              ) : (
                <p className={styles.chartEmpty}>
                  {overview ? "No student records available." : loadError ? "Dashboard records are unavailable." : "Loading student records..."}
                </p>
              )}
            </div>
          </article>
        </div>

        <div className={styles.bottomGrid}>
          <article className={styles.card}>
            <div className={styles.cardHeader}>
              <div><h2>Recent Activity</h2><p>Latest payments, attendance, and upcoming exams</p></div>
            </div>
            <div className={styles.activityList}>
              {overview?.activities.length ? overview.activities.map((item, index) => (
                <div className={styles.activity} key={`${item.title}-${item.date}-${index}`}>
                  <div className={`${styles.activityDot} ${styles[item.tone]}`} />
                  <div><strong>{item.title}</strong><span>{item.detail}</span></div>
                  <time dateTime={item.date}>{item.time}</time>
                </div>
              )) : (
                <p className={styles.activityEmpty}>
                  {overview ? "No recent school activity to show." : loadError ? "Dashboard records are unavailable." : "Loading recent activity..."}
                </p>
              )}
            </div>
          </article>

          <article className={styles.card}>
            <div className={styles.cardHeader}><div><h2>Quick Actions</h2><p>Open a school record page</p></div></div>
            <div className={styles.quickGrid}>
              <button onClick={() => router.push("/dashboard/students")}><GraduationCap /><span>Students</span></button>
              <button onClick={() => router.push("/dashboard/teachers")}><Users /><span>Teachers</span></button>
              <button onClick={() => router.push("/dashboard/fees")}><WalletCards /><span>Fees</span></button>
              <button onClick={() => router.push("/dashboard/announcements")}><Megaphone /><span>Announcements</span></button>
            </div>
          </article>
        </div>
      </section>
    </main>
  );
}
