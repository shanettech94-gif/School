"use client";

import { FormEvent, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { KeyRound } from "lucide-react";
import { ThemeToggle } from "../theme";
import { apiErrorMessage, readJson } from "@/lib/api";
import styles from "./portal.module.css";

export default function PortalPasswordChange() {
  const router = useRouter();
  const [role, setRole] = useState<"student" | "parent" | "">("");
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const storedRole = window.localStorage.getItem("educore-portal-role");
    if (storedRole !== "student" && storedRole !== "parent") {
      router.replace("/signin");
      return;
    }
    if (!window.localStorage.getItem(`educore-${storedRole}-token`)) {
      router.replace(`/${storedRole}-login`);
      return;
    }
    setRole(storedRole);
  }, [router]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    if (newPassword !== confirmPassword) {
      setError("New passwords do not match.");
      return;
    }
    setSaving(true);
    try {
      const token = window.localStorage.getItem(`educore-${role}-token`) ?? "";
      const response = await fetch("http://localhost:3008/api/portal-auth/change-password", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      const result = await readJson<{ token?: string }>(response);
      if (!response.ok || !result.token) {
        throw new Error(apiErrorMessage(result, "Could not change your password."));
      }
      window.localStorage.setItem(`educore-${role}-token`, result.token);
      router.replace(`/${role}-portal`);
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : "Could not change your password.");
    } finally {
      setSaving(false);
    }
  }

  if (!role) return null;

  return (
    <main className={styles.signInPage}>
      <section className={styles.signInCard}>
        <ThemeToggle className={styles.signInTheme} />
        <div className={styles.portalIcon}><KeyRound size={22} /></div>
        <span className={styles.eyebrow}>ACCOUNT SECURITY</span>
        <h1>Change your password</h1>
        <p>Enter your current password (the temporary one from your school if this is your first sign-in) and choose a new one of at least 12 characters.</p>
        <form onSubmit={submit}>
          <label htmlFor="current-password">Current password</label>
          <input id="current-password" type="password" autoComplete="current-password" value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} required />
          <label htmlFor="new-password">New password</label>
          <input id="new-password" type="password" autoComplete="new-password" minLength={12} maxLength={128} value={newPassword} onChange={(event) => setNewPassword(event.target.value)} required />
          <label htmlFor="confirm-password">Confirm new password</label>
          <input id="confirm-password" type="password" autoComplete="new-password" minLength={12} maxLength={128} value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} required />
          {error && <div className={styles.error} role="alert">{error}</div>}
          <button className={styles.primaryButton} type="submit" disabled={saving}>{saving ? "Saving..." : "Change password"}</button>
        </form>
      </section>
    </main>
  );
}
