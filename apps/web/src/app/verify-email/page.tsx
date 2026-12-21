"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { apiErrorMessage, readJson, API_BASE } from "@/lib/api";
import AuthFrame from "../signin/auth-frame";
import styles from "../signin/signin.module.css";

/** Opened from the confirmation email sent when a school registers. */
export default function VerifyEmailPage() {
  const [state, setState] = useState<"checking" | "done" | "failed">("checking");
  const [message, setMessage] = useState("");
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const token = new URLSearchParams(window.location.search).get("token") ?? "";
    // Keep the one-time token out of the address bar and browser history.
    window.history.replaceState(null, "", "/verify-email");
    if (!token) {
      setState("failed");
      setMessage("This page needs the link from the confirmation email.");
      return;
    }
    (async () => {
      try {
        const response = await fetch(`${API_BASE}/api/schools/verify-email`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ token }),
        });
        const result = await readJson<{ schoolName?: string }>(response);
        if (!response.ok) throw new Error(apiErrorMessage(result, "Could not confirm the email."));
        setMessage(result.schoolName ? `${result.schoolName} is now active.` : "Your school is now active.");
        setState("done");
      } catch (error) {
        setMessage(error instanceof Error ? error.message : "Could not confirm the email.");
        setState("failed");
      }
    })();
  }, []);

  return (
    <AuthFrame>
      <span className={styles.eyebrow}>CONFIRM EMAIL</span>
      <h2>{state === "done" ? "Email confirmed" : state === "failed" ? "Could not confirm" : "Confirming your email..."}</h2>
      {state === "done" && <p className={styles.demoNotice} role="status">{message} You can sign in now.</p>}
      {state === "failed" && <p className={styles.errorMessage} role="alert">{message}</p>}
      <div className={styles.registerPrompt}><Link href="/signin">Go to sign in</Link></div>
    </AuthFrame>
  );
}
