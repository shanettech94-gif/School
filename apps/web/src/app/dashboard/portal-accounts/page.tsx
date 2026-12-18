"use client";

import { apiErrorMessage, clearAdminSession, readJson } from "@/lib/api";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, KeyRound, Link2, LockKeyhole, RefreshCw, ShieldCheck, UserRound, Users } from "lucide-react";
import { jsPDF } from "jspdf";
import styles from "./portal-accounts.module.css";

type Student = {
  id: string;
  name: string;
  admissionNo: string;
  course: string;
  division: string;
};

type PortalAccount = {
  id: string;
  schoolId: string;
  role: "student" | "parent";
  name: string;
  username: string;
  status: "Active" | "Inactive";
  mustChangePassword: boolean;
  createdAt: string;
  lastLoginAt?: string;
  studentId?: string;
  linkedStudentIds?: string[];
  /** Name details of the linked students, sent with each page of accounts. */
  linkedStudents?: Student[];
};

type PortalCredentials = {
  student: { name: string; username: string; temporaryPassword: string; status: string; loginUrl: string };
  parent: { name: string; username: string; temporaryPassword?: string; status: string; loginUrl: string; linkedExistingAccount: boolean };
};

type CredentialReveal = { name: string; username: string; temporaryPassword: string; role: "student" | "parent"; loginUrl: string } | PortalCredentials;

const PAGE_SIZE = 25;

/** Previous / next buttons for a paged list. */
function Pager({ page, total, onPage }: { page: number; total: number; onPage: (page: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  if (pages <= 1) return null;
  return (
    <div className={styles.pager}>
      <button type="button" className={styles.secondaryButton} disabled={page <= 1} onClick={() => onPage(page - 1)}>Previous</button>
      <span>Page {page} of {pages}</span>
      <button type="button" className={styles.secondaryButton} disabled={page >= pages} onClick={() => onPage(page + 1)}>Next</button>
    </div>
  );
}

const dateTime = (value?: string) => value ? new Date(value).toLocaleString() : "Never";

export default function PortalAccountsPage() {
  const router = useRouter();
  // Accounts, and students without logins, are loaded one page at a time; the API does the filtering.
  const [accounts, setAccounts] = useState<PortalAccount[]>([]);
  const [accountTotal, setAccountTotal] = useState(0);
  const [accountPage, setAccountPage] = useState(1);
  const [summary, setSummary] = useState({ studentAccounts: 0, parentAccounts: 0, activeAccounts: 0, studentsWithoutLogin: 0 });
  const [missingAccounts, setMissingAccounts] = useState<Student[]>([]);
  const [missingPage, setMissingPage] = useState(1);
  const [courses, setCourses] = useState<Array<{ name: string; divisions?: string[] }>>([]);
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [classFilter, setClassFilter] = useState("all");
  const [divisionFilter, setDivisionFilter] = useState("all");
  const [loading, setLoading] = useState(true);
  const [reloadKey, setReloadKey] = useState(0);
  const [workingId, setWorkingId] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [credentials, setCredentials] = useState<CredentialReveal | null>(null);
  const [linkParent, setLinkParent] = useState<PortalAccount | null>(null);
  const [linkStudentId, setLinkStudentId] = useState("");
  const [linkQuery, setLinkQuery] = useState("");
  const [linkOptions, setLinkOptions] = useState<Student[]>([]);

  const loadData = useCallback(() => setReloadKey((key) => key + 1), []);

  const apiGet = useCallback(async <T,>(path: string, signal?: AbortSignal): Promise<T> => {
    const token = window.localStorage.getItem("educore-admin-token");
    if (!token) {
      router.replace("/signin");
      throw new Error("Sign in to continue.");
    }
    const response = await fetch(`http://localhost:3008/api${path}`, { headers: { Authorization: `Bearer ${token}` }, signal });
    if (response.status === 401) {
      clearAdminSession();
      router.replace("/signin");
      throw new Error("Your administrator session expired.");
    }
    const result = await readJson(response);
    if (!response.ok) throw new Error(apiErrorMessage(result, "Could not load portal accounts."));
    return result as T;
  }, [router]);

  useEffect(() => {
    apiGet<Array<{ name: string; divisions?: string[] }>>("/courses")
      .then(setCourses)
      .catch((loadError: unknown) => setError(loadError instanceof Error ? loadError.message : "Could not load classes."));
  }, [apiGet]);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearch(search), 300);
    return () => window.clearTimeout(timer);
  }, [search]);

  useEffect(() => setAccountPage(1), [debouncedSearch, classFilter, divisionFilter]);

  useEffect(() => {
    const controller = new AbortController();
    const params = new URLSearchParams({ page: String(accountPage), pageSize: String(PAGE_SIZE) });
    if (debouncedSearch.trim()) params.set("search", debouncedSearch.trim());
    if (classFilter !== "all") params.set("className", classFilter);
    if (classFilter !== "all" && divisionFilter !== "all") params.set("division", divisionFilter);
    setLoading(true);
    setError("");
    Promise.all([
      apiGet<{ items: PortalAccount[]; total: number }>(`/portal-accounts/page?${params}`, controller.signal),
      apiGet<typeof summary>("/portal-accounts/summary", controller.signal),
      apiGet<{ items: Student[] }>(`/portal-accounts/students-without-login?page=${missingPage}&pageSize=${PAGE_SIZE}`, controller.signal),
    ])
      .then(([page, counts, missing]) => {
        setAccounts(page.items);
        setAccountTotal(page.total);
        setSummary(counts);
        setMissingAccounts(missing.items);
      })
      .catch((loadError: unknown) => {
        if (!controller.signal.aborted) setError(loadError instanceof Error ? loadError.message : "Could not load portal accounts.");
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [apiGet, accountPage, missingPage, debouncedSearch, classFilter, divisionFilter, reloadKey]);

  // "Link a student" searches as you type instead of listing every student.
  useEffect(() => {
    if (!linkParent) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      const params = new URLSearchParams({ page: "1", pageSize: "20", search: linkQuery.trim() });
      apiGet<{ items: Student[] }>(`/students?${params}`, controller.signal)
        .then((result) => setLinkOptions(result.items.filter((student) => !(linkParent.linkedStudentIds ?? []).includes(student.id))))
        .catch((searchError: unknown) => {
          if (!controller.signal.aborted) setError(searchError instanceof Error ? searchError.message : "Could not search students.");
        });
    }, 250);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [apiGet, linkParent, linkQuery]);

  const classes = useMemo(() => [...new Set(courses.map((course) => course.name))].sort(), [courses]);
  const divisions = useMemo(() => [...new Set(courses
    .filter((course) => classFilter === "all" || course.name === classFilter)
    .flatMap((course) => course.divisions ?? []))].sort(), [courses, classFilter]);

  async function updateStatus(account: PortalAccount) {
    const status = account.status === "Active" ? "Inactive" : "Active";
    setWorkingId(account.id);
    setError("");
    try {
      await request(`/portal-accounts/${encodeURIComponent(account.id)}/status`, "PATCH", { status });
      setNotice(`${account.role === "student" ? "Student" : "Parent"} account ${status.toLowerCase()}.`);
      await loadData();
    } catch (actionError) {
      setError(actionError instanceof Error ? actionError.message : "Could not update account status.");
    } finally {
      setWorkingId("");
    }
  }

  async function resetPassword(account: PortalAccount) {
    setWorkingId(account.id);
    setError("");
    try {
      const result = await request(`/portal-accounts/${encodeURIComponent(account.id)}/reset-password`, "POST") as { account: PortalAccount; temporaryPassword: string };
      setCredentials({ name: account.name, username: account.username, temporaryPassword: result.temporaryPassword, role: account.role, loginUrl: account.role === "student" ? "/student-login" : "/parent-login" });
      setNotice("Temporary password generated. Copy or download it now; it will not be shown again.");
      await loadData();
    } catch (actionError) {
      setError(actionError instanceof Error ? actionError.message : "Could not reset the password.");
    } finally {
      setWorkingId("");
    }
  }

  async function generateAccounts(student: Student) {
    setWorkingId(student.id);
    setError("");
    try {
      const result = await request(`/portal-accounts/students/${encodeURIComponent(student.id)}/generate`, "POST") as { portalCredentials: PortalCredentials };
      setCredentials(result.portalCredentials);
      setNotice("Portal credentials generated. Temporary passwords are shown only in this window.");
      await loadData();
    } catch (actionError) {
      setError(actionError instanceof Error ? actionError.message : "Could not generate portal accounts.");
    } finally {
      setWorkingId("");
    }
  }

  async function linkStudent() {
    if (!linkParent || !linkStudentId) return;
    setWorkingId(linkParent.id);
    setError("");
    try {
      await request(`/portal-accounts/parents/${encodeURIComponent(linkParent.id)}/link-student`, "POST", { studentId: linkStudentId });
      setLinkParent(null);
      setLinkStudentId("");
      setNotice("Student linked to the parent portal account.");
      await loadData();
    } catch (actionError) {
      setError(actionError instanceof Error ? actionError.message : "Could not link the student.");
    } finally {
      setWorkingId("");
    }
  }

  function credentialLines() {
    if (!credentials) return [];
    if ("student" in credentials) {
      return [
        "STUDENT ACCOUNT",
        `Name: ${credentials.student.name}`,
        `Username: ${credentials.student.username}`,
        `Temporary password: ${credentials.student.temporaryPassword}`,
        `Status: ${credentials.student.status}`,
        `Login: ${window.location.origin}${credentials.student.loginUrl}`,
        "",
        "PARENT ACCOUNT",
        `Name: ${credentials.parent.name}`,
        `Username: ${credentials.parent.username}`,
        ...(credentials.parent.temporaryPassword ? [`Temporary password: ${credentials.parent.temporaryPassword}`] : ["Existing parent account linked; password not regenerated."]),
        `Status: ${credentials.parent.status}`,
        `Login: ${window.location.origin}${credentials.parent.loginUrl}`,
        "",
        "Change temporary passwords immediately after first sign-in.",
      ];
    }
    return [
      `${credentials.role.toUpperCase()} ACCOUNT`,
      `Name: ${credentials.name}`,
      `Username: ${credentials.username}`,
      `Temporary password: ${credentials.temporaryPassword}`,
      `Login: ${window.location.origin}${credentials.loginUrl}`,
      "",
      "Change the temporary password immediately after sign-in.",
    ];
  }

  function makeCredentialPdf() {
    const pdf = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(11);
    pdf.text(["NEXALYS EDU CORE", "", ...credentialLines()], 16, 20, { lineHeightFactor: 1.65 });
    return pdf;
  }

  function downloadCredentials() {
    if (credentials) makeCredentialPdf().save("portal-login-credentials.pdf");
  }

  function printCredentials() {
    if (!credentials) return;
    const pdf = makeCredentialPdf();
    pdf.autoPrint();
    const url = URL.createObjectURL(pdf.output("blob"));
    const printWindow = window.open(url, "_blank");
    if (!printWindow) {
      URL.revokeObjectURL(url);
      setError("Allow pop-ups from this app to print the login PDF.");
      return;
    }
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
  }

  async function request(path: string, method: string, body?: object): Promise<unknown> {
    const token = window.localStorage.getItem("educore-admin-token") ?? "";
    const response = await fetch(`http://localhost:3008/api${path}`, {
      method,
      headers: { Authorization: `Bearer ${token}`, ...(body ? { "Content-Type": "application/json" } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    const result = await readJson<{ message?: string | string[] }>(response);
    if (!response.ok) {
      const message = Array.isArray(result.message) ? result.message.join(", ") : result.message;
      throw new Error(message || "Request failed.");
    }
    return result;
  }

  return (
    <main className={styles.page}>
      <header className={styles.header}>
        <button className={styles.backButton} onClick={() => router.push("/dashboard")} aria-label="Back to dashboard"><ArrowLeft size={18} /></button>
        <div className={styles.brandIcon}><Users size={19} /></div>
        <div className={styles.heading}><span>SCHOOL ERP · ACCESS MANAGEMENT</span><h1>Student &amp; Parent Portal Accounts</h1><p>Create, link, and manage separate portal logins.</p></div>
      </header>

      {error && <div className={styles.errorBanner} role="alert">{error}<button onClick={() => { void loadData(); }}>Retry</button></div>}
      {notice && <div className={styles.noticeBanner} role="status">{notice}<button onClick={() => setNotice("")} aria-label="Dismiss">×</button></div>}

      <section className={styles.metrics}>
        <article><span>Student accounts</span><strong>{summary.studentAccounts}</strong></article>
        <article><span>Parent accounts</span><strong>{summary.parentAccounts}</strong></article>
        <article><span>Active accounts</span><strong>{summary.activeAccounts}</strong></article>
        <article><span>Students without logins</span><strong>{summary.studentsWithoutLogin}</strong></article>
      </section>

      <section className={styles.workspace}>
        <div className={styles.toolbar}>
          <label className={styles.search}><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search account, student, admission number..." /></label>
          <label>Class<select value={classFilter} onChange={(event) => { setClassFilter(event.target.value); setDivisionFilter("all"); }}><option value="all">All classes</option>{classes.map((course) => <option key={course}>{course}</option>)}</select></label>
          <label>Division<select value={divisionFilter} onChange={(event) => setDivisionFilter(event.target.value)}><option value="all">All divisions</option>{divisions.map((division) => <option key={division}>{division}</option>)}</select></label>
          <button className={styles.secondaryButton} onClick={() => { void loadData(); }} disabled={loading}><RefreshCw size={14} /> Refresh</button>
        </div>

        {loading ? <div className={styles.emptyState}>Loading portal accounts...</div> : (
          <div className={styles.tableWrap}>
            <table>
              <thead><tr><th>Account</th><th>Portal / username</th><th>Linked students</th><th>Status</th><th>Last login</th><th>Actions</th></tr></thead>
              <tbody>{accounts.map((account) => {
                const linkedStudents = account.linkedStudents ?? [];
                return (
                  <tr key={account.id}>
                    <td><div className={styles.accountIdentity}><div className={styles.accountIcon}>{account.role === "student" ? <UserRound size={16} /> : <Users size={16} />}</div><div><strong>{account.name}</strong><small>{account.role === "student" ? "Student account" : "Parent account"} · created {dateTime(account.createdAt)}</small></div></div></td>
                    <td><strong>{account.username}</strong><small>{account.mustChangePassword ? "Password change required at sign-in" : "Password set"}</small></td>
                    <td>{linkedStudents.length ? linkedStudents.map((student) => <span className={styles.linkedChild} key={student.id}>{student.name}<small>{student.admissionNo} · {student.course}{student.division ? `-${student.division}` : ""}</small></span>) : <span className={styles.muted}>No linked student record</span>}</td>
                    <td><span className={`${styles.status} ${account.status === "Active" ? styles.active : styles.inactive}`}>{account.status}</span></td>
                    <td>{dateTime(account.lastLoginAt)}</td>
                    <td><div className={styles.actions}>
                      {account.role === "parent" && <button onClick={() => { setLinkParent(account); setLinkStudentId(""); setLinkQuery(""); setLinkOptions([]); }} title="Link another student"><Link2 size={14} /> Link</button>}
                      <button onClick={() => { void resetPassword(account); }} disabled={workingId === account.id} title="Generate a one-time temporary password"><KeyRound size={14} /> Reset</button>
                      <button className={account.status === "Active" ? styles.deactivate : ""} onClick={() => { void updateStatus(account); }} disabled={workingId === account.id}><LockKeyhole size={14} /> {account.status === "Active" ? "Deactivate" : "Activate"}</button>
                    </div></td>
                  </tr>
                );
              })}</tbody>
            </table>
            {!accounts.length && <div className={styles.emptyState}>{summary.studentAccounts + summary.parentAccounts ? "No accounts match your filters." : "No student or parent portal accounts have been generated."}</div>}
            <Pager page={accountPage} total={accountTotal} onPage={setAccountPage} />
          </div>
        )}
      </section>

      <section className={styles.missingSection}>
        <div><h2>Students without portal accounts</h2><p>Existing students can be provisioned after their primary guardian name and mobile are added to the admission record.</p></div>
        {missingAccounts.length ? <div className={styles.missingList}>{missingAccounts.map((student) => <div key={student.id}><span><strong>{student.name}</strong><small>{student.admissionNo} · {student.course}{student.division ? `-${student.division}` : ""}</small></span><button className={styles.secondaryButton} onClick={() => { void generateAccounts(student); }} disabled={workingId === student.id}><ShieldCheck size={14} /> Generate accounts</button></div>)}</div> : <div className={styles.successNote}>Every listed student has a student portal login.</div>}
        <Pager page={missingPage} total={summary.studentsWithoutLogin} onPage={setMissingPage} />
      </section>

      {linkParent && (
        <div className={styles.modalBackdrop} role="presentation" onMouseDown={() => setLinkParent(null)}>
          <section className={styles.modal} role="dialog" aria-modal="true" aria-labelledby="link-child-title" onMouseDown={(event) => event.stopPropagation()}>
            <h2 id="link-child-title">Link a student to {linkParent.name}</h2>
            <p>Only students in this school can be linked. The parent account will gain access to this student’s portal records.</p>
            <label>Find student<input type="search" value={linkQuery} onChange={(event) => setLinkQuery(event.target.value)} placeholder="Type a name, admission number or class" maxLength={100} /></label>
            <label>Student<select value={linkStudentId} onChange={(event) => setLinkStudentId(event.target.value)}><option value="">{linkOptions.length ? "Select a student" : "No students match"}</option>{linkOptions.map((student) => <option key={student.id} value={student.id}>{student.name} · {student.admissionNo} · {student.course}{student.division ? `-${student.division}` : ""}</option>)}</select></label>
            <div className={styles.modalActions}><button className={styles.secondaryButton} onClick={() => setLinkParent(null)}>Cancel</button><button className={styles.primaryButton} onClick={() => { void linkStudent(); }} disabled={!linkStudentId || workingId === linkParent.id}>Link student</button></div>
          </section>
        </div>
      )}

      {credentials && (
        <div className={styles.modalBackdrop} role="presentation" onMouseDown={() => setCredentials(null)}>
          <section className={styles.modal} role="dialog" aria-modal="true" aria-labelledby="credentials-title" onMouseDown={(event) => event.stopPropagation()}>
            <h2 id="credentials-title">Temporary portal credentials</h2>
            <p>These passwords are visible only now. Share them securely and require the account holder to change them on first sign-in.</p>
            {credentialLines().map((line, index) => line
              ? <div className={styles.credentialLine} key={`${line}-${index}`}>{line}</div>
              : <div className={styles.credentialGap} key={`gap-${index}`} />)}
            <div className={styles.modalActions}><button className={styles.secondaryButton} onClick={downloadCredentials}>Download PDF</button><button className={styles.secondaryButton} onClick={printCredentials}>Print</button><button className={styles.primaryButton} onClick={() => setCredentials(null)}>Done</button></div>
          </section>
        </div>
      )}
    </main>
  );
}
