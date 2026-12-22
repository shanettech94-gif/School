"use client";

import Link from "next/link";
import { FormEvent, useState } from "react";
import { apiErrorMessage, readJson, API_BASE } from "@/lib/api";
import AuthFrame from "../signin/auth-frame";
import styles from "../signin/signin.module.css";

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [sent, setSent] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setSending(true);
    try {
      const response = await fetch(`${API_BASE}/api/auth/forgot-password`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim() }),
      });
      const result = await readJson<{ message?: string }>(response);
      if (!response.ok) throw new Error(apiErrorMessage(result, "Could not send the reset link. Try again."));
      setSent(result.message ?? "If that email belongs to a school administrator, a reset link has been sent to it.");
    } catch (sendError) {
      setError(sendError instanceof Error ? sendError.message : "Could not send the reset link. Try again.");
    } finally {
      setSending(false);
    }
  }

  return (
    <AuthFrame>
      <span className={styles.eyebrow}>FORGOT PASSWORD</span>
      <h2>Reset your password</h2>
      <p className={styles.subtitle}>Enter your school administrator email. We will send a link to choose a new password.</p>
      {sent ? (
        <p className={styles.demoNotice} role="status">{sent} Check your inbox and spam folder.</p>
      ) : (
        <form onSubmit={submit}>
          <label htmlFor="email">Email address</label>
          <input id="email" type="email" autoComplete="username" placeholder="you@school.edu" value={email} onChange={(event) => setEmail(event.target.value)} required maxLength={254} />
          {error && <p className={styles.errorMessage} role="alert">{error}</p>}
          <button type="submit" className={styles.submitButton} disabled={sending}>{sending ? "Sending..." : "Send reset link"}</button>
        </form>
      )}
      <p className={styles.demoNotice}>Students and parents: ask your school to reset your portal password. The system administrator password is set in the server configuration.</p>
      <div className={styles.registerPrompt}><Link href="/signin">Back to sign in</Link></div>
    </AuthFrame>
  );
}
