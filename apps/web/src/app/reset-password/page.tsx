"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { FormEvent, useEffect, useState } from "react";
import { apiErrorMessage, readJson } from "@/lib/api";
import AuthFrame from "../signin/auth-frame";
import styles from "../signin/signin.module.css";

export default function ResetPasswordPage() {
  const router = useRouter();
  const [token, setToken] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);

  useEffect(() => {
    const value = new URLSearchParams(window.location.search).get("token") ?? "";
    setToken(value);
    // Keep the one-time token out of the address bar and browser history.
    if (value) window.history.replaceState(null, "", "/reset-password");
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    if (newPassword !== confirmPassword) {
      setError("The new passwords do not match.");
      return;
    }
    setSaving(true);
    try {
      const response = await fetch("http://localhost:3008/api/auth/reset-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, newPassword }),
      });
      const result = await readJson(response);
      if (!response.ok) throw new Error(apiErrorMessage(result, "Could not reset the password."));
      setDone(true);
      window.setTimeout(() => router.replace("/signin"), 2500);
    } catch (resetError) {
      setError(resetError instanceof Error ? resetError.message : "Could not reset the password.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <AuthFrame>
      <span className={styles.eyebrow}>NEW PASSWORD</span>
      <h2>Choose a new password</h2>
      {done ? (
        <p className={styles.demoNotice} role="status">Your password has been changed. Taking you to sign in...</p>
      ) : !token ? (
        <p className={styles.errorMessage} role="alert">This page needs the link from the reset email. <Link href="/forgot-password">Ask for a new link</Link>.</p>
      ) : (
        <form onSubmit={submit}>
          <label htmlFor="new-password">New password</label>
          <input id="new-password" type="password" autoComplete="new-password" minLength={12} maxLength={128} placeholder="At least 12 characters" value={newPassword} onChange={(event) => setNewPassword(event.target.value)} required />
          <label htmlFor="confirm-password">Confirm new password</label>
          <input id="confirm-password" type="password" autoComplete="new-password" minLength={12} maxLength={128} value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} required />
          {error && <p className={styles.errorMessage} role="alert">{error}</p>}
          <button type="submit" className={styles.submitButton} disabled={saving}>{saving ? "Saving..." : "Set new password"}</button>
        </form>
      )}
      <div className={styles.registerPrompt}><Link href="/signin">Back to sign in</Link></div>
    </AuthFrame>
  );
}
