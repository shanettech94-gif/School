"use client";

import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import Image from "next/image";
import { ArrowRight, Eye, EyeOff, ShieldCheck } from "lucide-react";
import { apiErrorMessage, clearAdminSession, readJson } from "@/lib/api";
import styles from "./signin.module.css";
import { ThemeToggle } from "../theme";

export default function SignInPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setIsSubmitting(true);
    try {
      const response = await fetch("http://localhost:3008/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      const result = await readJson<{ token?: string; email?: string; adminName?: string; schoolId?: string; schoolName?: string }>(response);
      if (!response.ok || !result.token) {
        throw new Error(apiErrorMessage(result, "Invalid email or password"));
      }
      // Forget the previous account completely, so another school's ID or name is never reused.
      clearAdminSession();
      window.localStorage.setItem("educore-admin-token", result.token);
      window.localStorage.setItem("educore-admin-email", result.email ?? email.trim().toLowerCase());
      if (result.adminName) window.localStorage.setItem("educore-admin-name", result.adminName);
      if (result.schoolId) window.localStorage.setItem("educore-school-id", result.schoolId);
      if (result.schoolName) window.localStorage.setItem("educore-school-name", result.schoolName);
      router.replace("/dashboard");
    } catch (loginError) {
      setError(loginError instanceof Error ? loginError.message : "Unable to sign in. Please try again.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <main className={styles.page}>
      <section className={styles.brandPanel}>
        <div className={styles.brand}>
          <Image className={styles.brandLogo} src="/assets/nex1.png" width={154} height={36} alt="Nexalys logo" />
          <div><strong>Edu Core</strong><span>School ERP</span></div>
        </div>
        <div className={styles.brandMessage}>
          <span className={styles.eyebrow}>ONE PLATFORM. EVERY POSSIBILITY.</span>
          <h1>Better connected schools start here.</h1>
          <p>Bring your school community, daily operations, and student progress together in one place.</p>
        </div>
        <div className={styles.panelFooter}><ShieldCheck size={17} /> Built for your school community</div>
      </section>
      <section className={styles.formPanel}>
        <ThemeToggle className={styles.themeTogglePosition} />
        <div className={styles.signInCard}>
          <div className={styles.mobileBrand}>
            <Image className={styles.brandLogo} src="/assets/nex1.png" width={154} height={36} alt="Nexalys logo" />
            <strong>Edu Core</strong>
          </div>
          <span className={styles.eyebrow}>WELCOME BACK</span>
          <h2>Sign in to your account</h2>
          <p className={styles.subtitle}>Enter your details to continue to your dashboard.</p>

          <form onSubmit={signIn}>
            <label htmlFor="email">Email address</label>
            <input
              id="email"
              type="email"
              autoComplete="username"
              placeholder="you@school.edu"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              required
            />

            <label htmlFor="password">Password</label>
            <div className={styles.passwordField}>
              <input
                id="password"
                type={showPassword ? "text" : "password"}
                autoComplete="current-password"
                placeholder="Enter your password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                required
              />
              <button type="button" onClick={() => setShowPassword(!showPassword)} aria-label={showPassword ? "Hide password" : "Show password"}>
                {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
              </button>
            </div>

            <div className={styles.registerPrompt}><Link href="/forgot-password">Forgot password?</Link></div>
            {error && <p className={styles.errorMessage} role="alert">{error}</p>}
            <button type="submit" className={styles.submitButton} disabled={isSubmitting}>
              {isSubmitting ? "Signing in..." : "Sign in"} {!isSubmitting && <ArrowRight size={17} />}
            </button>
          </form>

          <p className={styles.demoNotice}>Sign in with your school administrator account or the Nexalys Edu Core system administrator account.</p>
          <div className={styles.registerPrompt}><Link href="/student-login">Student Portal</Link><span> · </span><Link href="/parent-login">Parent Portal</Link><span> · </span><Link href="/teacher-attendance">Teacher attendance</Link></div>
          <div className={styles.registerPrompt}>New to Nexalys Edu Core? <Link href="/register-school">Create a school</Link></div>
        </div>
        <footer className={styles.copyright}>© 2026 Nexalys Edu Core</footer>
      </section>
    </main>
  );
}
