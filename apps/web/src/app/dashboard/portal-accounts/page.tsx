"use client";

import { readJson } from "@/lib/api";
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
  portalGuardianName: string;
  guardianPhone: string;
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
};

type PortalCredentials = {
  student: { name: string; username: string; temporaryPassword: string; status: string; loginUrl: string };
  parent: { name: string; username: string; temporaryPassword?: string; status: string; loginUrl: string; linkedExistingAccount: boolean };
};

type CredentialReveal = { name: string; username: string; temporaryPassword: string; role: "student" | "parent"; loginUrl: string } | PortalCredentials;

const dateTime = (value?: string) => value ? new Date(value).toLocaleString() : "Never";

export default function PortalAccountsPage() {
  const router = useRouter();
  const [accounts, setAccounts] = useState<PortalAccount[]>([]);
  const [students, setStudents] = useState<Student[]>([]);
  const [search, setSearch] = useState("");
  const [classFilter, setClassFilter] = useState("all");
  const [divisionFilter, setDivisionFilter] = useState("all");
  const [loading, setLoading] = useState(true);
  const [workingId, setWorkingId] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [credentials, setCredentials] = useState<CredentialReveal | null>(null);
  const [linkParent, setLinkParent] = useState<PortalAccount | null>(null);
  const [linkStudentId, setLinkStudentId] = useState("");

  const loadData = useCallback(async () => {
    const token = window.localStorage.getItem("educore-admin-token");
    if (!token) {
      router.replace("/signin");
      return;
    }
    setLoading(true);
    setError("");
    try {
      const headers = { Authorization: `Bearer ${token}` };
      const [accountsResponse, studentsResponse] = await Promise.all([
        fetch("http://localhost:3008/api/portal-accounts", { headers }),
        fetch("http://localhost:3008/api/students", { headers }),
      ]);
      if (accountsResponse.status === 401 || studentsResponse.status === 401) {
        window.localStorage.removeItem("educore-admin-token");
        router.replace("/signin");
        throw new Error("Your administrator session expired.");
      }
      const accountData = await readJson<PortalAccount[] | { message?: string | string[] }>(accountsResponse);
      const studentData = await readJson<Student[] | { message?: string | string[] }>(studentsResponse);
      if (!accountsResponse.ok || !studentsResponse.ok || !Array.isArray(accountData) || !Array.isArray(studentData)) {
        const accountMessage = "message" in accountData ? accountData.message : undefined;
        const studentMessage = "message" in studentData ? studentData.message : undefined;
        const message = accountMessage ?? studentMessage;
        throw new Error(Array.isArray(message) ? message.join(", ") : message || "Could not load portal accounts.");
      }
      setAccounts(accountData);
      setStudents(studentData);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Could not load portal accounts.");
    } finally {
      setLoading(false);
    }
  }, [router]);

  useEffect(() => { void loadData(); }, [loadData]);

  const studentById = useMemo(() => new Map(students.map((student) => [student.id, student])), [students]);
  const classes = useMemo(() => [...new Set(students.map((student) => student.course).filter(Boolean))].sort(), [students]);
  const divisions = useMemo(() => [...new Set(students
    .filter((student) => classFilter === "all" || student.course === classFilter)
    .map((student) => student.division).filter(Boolean))].sort(), [students, classFilter]);
  const studentAccountIds = new Set(accounts.filter((account) => account.role === "student").map((account) => account.studentId));
  const missingAccounts = students.filter((student) => !studentAccountIds.has(student.id));
  const filteredAccounts = accounts.filter((account) => {
    const childIds = account.role === "student" ? [account.studentId ?? ""] : account.linkedStudentIds ?? [];
    const linkedStudents = childIds.map((id) => studentById.get(id)).filter((student): student is Student => Boolean(student));
    const searchable = `${account.name} ${account.username} ${linkedStudents.map((student) => `${student.name} ${student.admissionNo}`).join(" ")}`.toLowerCase();
    const classMatches = classFilter === "all" || linkedStudents.some((student) => student.course === classFilter);
    const divisionMatches = divisionFilter === "all" || linkedStudents.some((student) => student.division === divisionFilter);
    return searchable.includes(search.trim().toLowerCase()) && classMatches && divisionMatches;
  });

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
        <article><span>Student accounts</span><strong>{accounts.filter((account) => account.role === "student").length}</strong></article>
        <article><span>Parent accounts</span><strong>{accounts.filter((account) => account.role === "parent").length}</strong></article>
        <article><span>Active accounts</span><strong>{accounts.filter((account) => account.status === "Active").length}</strong></article>
        <article><span>Students without logins</span><strong>{missingAccounts.length}</strong></article>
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
              <tbody>{filteredAccounts.map((account) => {
                const linkedIds = account.role === "student" ? [account.studentId ?? ""] : account.linkedStudentIds ?? [];
                const linkedStudents = linkedIds.map((id) => studentById.get(id)).filter((student): student is Student => Boolean(student));
                return (
                  <tr key={account.id}>
                    <td><div className={styles.accountIdentity}><div className={styles.accountIcon}>{account.role === "student" ? <UserRound size={16} /> : <Users size={16} />}</div><div><strong>{account.name}</strong><small>{account.role === "student" ? "Student account" : "Parent account"} · created {dateTime(account.createdAt)}</small></div></div></td>
                    <td><strong>{account.username}</strong><small>{account.mustChangePassword ? "Password change required at sign-in" : "Password set"}</small></td>
                    <td>{linkedStudents.length ? linkedStudents.map((student) => <span className={styles.linkedChild} key={student.id}>{student.name}<small>{student.admissionNo} · {student.course}{student.division ? `-${student.division}` : ""}</small></span>) : <span className={styles.muted}>No linked student record</span>}</td>
                    <td><span className={`${styles.status} ${account.status === "Active" ? styles.active : styles.inactive}`}>{account.status}</span></td>
                    <td>{dateTime(account.lastLoginAt)}</td>
                    <td><div className={styles.actions}>
                      {account.role === "parent" && <button onClick={() => { setLinkParent(account); setLinkStudentId(""); }} title="Link another student"><Link2 size={14} /> Link</button>}
                      <button onClick={() => { void resetPassword(account); }} disabled={workingId === account.id} title="Generate a one-time temporary password"><KeyRound size={14} /> Reset</button>
                      <button className={account.status === "Active" ? styles.deactivate : ""} onClick={() => { void updateStatus(account); }} disabled={workingId === account.id}><LockKeyhole size={14} /> {account.status === "Active" ? "Deactivate" : "Activate"}</button>
                    </div></td>
                  </tr>
                );
              })}</tbody>
            </table>
            {!filteredAccounts.length && <div className={styles.emptyState}>{accounts.length ? "No accounts match your filters." : "No student or parent portal accounts have been generated."}</div>}
          </div>
        )}
      </section>

      <section className={styles.missingSection}>
        <div><h2>Students without portal accounts</h2><p>Existing students can be provisioned after their primary guardian name and mobile are added to the admission record.</p></div>
        {missingAccounts.length ? <div className={styles.missingList}>{missingAccounts.map((student) => <div key={student.id}><span><strong>{student.name}</strong><small>{student.admissionNo} · {student.course}{student.division ? `-${student.division}` : ""}</small></span><button className={styles.secondaryButton} onClick={() => { void generateAccounts(student); }} disabled={workingId === student.id}><ShieldCheck size={14} /> Generate accounts</button></div>)}</div> : <div className={styles.successNote}>Every listed student has a student portal login.</div>}
      </section>

      {linkParent && (
        <div className={styles.modalBackdrop} role="presentation" onMouseDown={() => setLinkParent(null)}>
          <section className={styles.modal} role="dialog" aria-modal="true" aria-labelledby="link-child-title" onMouseDown={(event) => event.stopPropagation()}>
            <h2 id="link-child-title">Link a student to {linkParent.name}</h2>
            <p>Only students in this school can be linked. The parent account will gain access to this student’s portal records.</p>
            <label>Student<select value={linkStudentId} onChange={(event) => setLinkStudentId(event.target.value)}><option value="">Select a student</option>{students.filter((student) => !(linkParent.linkedStudentIds ?? []).includes(student.id)).map((student) => <option key={student.id} value={student.id}>{student.name} · {student.admissionNo} · {student.course}{student.division ? `-${student.division}` : ""}</option>)}</select></label>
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
