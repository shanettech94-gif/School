"use client";

import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { ArrowRight, Eye, EyeOff, GraduationCap, ShieldCheck } from "lucide-react";
import { ThemeToggle } from "../theme";
import { apiErrorMessage, readJson, API_BASE } from "@/lib/api";
import styles from "./portal.module.css";

type PortalRole = "student" | "parent";

export default function PortalSignIn({ role }: { role: PortalRole }) {
  const router = useRouter();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const title = role === "student" ? "Student Portal" : "Parent Portal";

  async function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setIsSubmitting(true);
    try {
      const response = await fetch(`${API_BASE}/api/portal-auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password, role }),
      });
      const result = await readJson<{
        token?: string;
        username?: string;
        accountName?: string;
        mustChangePassword?: boolean;
      }>(response);
      if (!response.ok || !result.token) {
        throw new Error(apiErrorMessage(result, "Invalid username or password"));
      }
      window.sessionStorage.removeItem("educore-parent-selected-student");
      window.localStorage.setItem(`educore-${role}-token`, result.token);
      window.localStorage.setItem(`educore-${role}-name`, result.accountName ?? result.username ?? username);
      window.localStorage.setItem("educore-portal-role", role);
      router.replace(result.mustChangePassword ? "/portal-change-password" : `/${role}-portal`);
    } catch (loginError) {
      setError(loginError instanceof Error ? loginError.message : "Unable to sign in. Please try again.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <main className={styles.signInPage}>
      <section className={styles.signInCard}>
        <ThemeToggle className={styles.signInTheme} />
        <div className={styles.portalIcon}><GraduationCap size={24} /></div>
        <span className={styles.eyebrow}>NEXALYS EDU CORE</span>
        <h1>{title}</h1>
        <p>Sign in with the username and temporary or current password provided by your school.</p>
        <form onSubmit={signIn}>
          <label htmlFor="portal-username">Username</label>
          <input id="portal-username" autoComplete="username" value={username} onChange={(event) => setUsername(event.target.value)} required />
          <label htmlFor="portal-password">Password</label>
          <div className={styles.passwordInput}>
            <input id="portal-password" type={showPassword ? "text" : "password"} autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} required />
            <button type="button" onClick={() => setShowPassword((current) => !current)} aria-label={showPassword ? "Hide password" : "Show password"}>{showPassword ? <EyeOff size={17} /> : <Eye size={17} />}</button>
          </div>
          {error && <div className={styles.error} role="alert">{error}</div>}
          <button className={styles.primaryButton} type="submit" disabled={isSubmitting}>{isSubmitting ? "Signing in..." : "Sign in"} {!isSubmitting && <ArrowRight size={16} />}</button>
        </form>
        <div className={styles.signInLinks}>
          <Link href={role === "student" ? "/parent-login" : "/student-login"}>Go to {role === "student" ? "Parent" : "Student"} Portal</Link>
          <Link href="/signin">Staff / administrator sign in</Link>
        </div>
        <div className={styles.secureNote}><ShieldCheck size={15} /> Your portal only displays records linked to your account.</div>
      </section>
    </main>
  );
}
