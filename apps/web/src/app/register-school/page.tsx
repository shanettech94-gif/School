"use client";

import { FormEvent, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { ArrowLeft, ArrowRight, CheckCircle2 } from "lucide-react";
import { apiErrorMessage, readJson, API_BASE } from "@/lib/api";
import { institutionTypes } from "@/lib/institution-types";
import PhoneInput from "@/components/phone-input";
import styles from "./register-school.module.css";
import { ThemeToggle } from "../theme";

type SchoolForm = {
  institutionName: string;
  institutionType: string;
  contactName: string;
  adminEmail: string;
  adminPassword: string;
  email: string;
  phone: string;
  addressLine1: string;
  addressLine2: string;
  country: string;
  state: string;
  city: string;
  postalCode: string;
  website: string;
};

const initialForm: SchoolForm = {
  institutionName: "",
  institutionType: "School",
  contactName: "",
  adminEmail: "",
  adminPassword: "",
  email: "",
  phone: "",
  addressLine1: "",
  addressLine2: "",
  country: "",
  state: "",
  city: "",
  postalCode: "",
  website: "",
};

export default function RegisterSchoolPage() {
  const [form, setForm] = useState(initialForm);
  const [error, setError] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [confirmPassword, setConfirmPassword] = useState("");
  const [createdSchool, setCreatedSchool] = useState<{ id: string; institutionName: string; adminEmail: string } | null>(null);

  function updateField(field: keyof SchoolForm, value: string) {
    setForm((current) => ({ ...current, [field]: value }));
  }

  async function submitRegistration(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    if (form.adminPassword !== confirmPassword) {
      setError("The administrator passwords do not match");
      return;
    }
    setIsSubmitting(true);
    try {
      const response = await fetch(`${API_BASE}/api/schools`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      });
      const result = await readJson<{ id?: string; institutionName?: string; adminEmail?: string }>(response);
      if (!response.ok || !result.id || !result.institutionName || !result.adminEmail) {
        throw new Error(apiErrorMessage(result, "Could not register the institution"));
      }
      setCreatedSchool({ id: result.id, institutionName: result.institutionName, adminEmail: result.adminEmail });
    } catch (registrationError) {
      setError(registrationError instanceof Error ? registrationError.message : "Unable to submit. Please try again.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <main className={styles.page}>
      <header className={styles.header}>
        <Link className={styles.brand} href="/signin">
          <Image className={styles.brandLogo} src="/assets/nex1.png" width={130} height={31} alt="Nexalys logo" />
          <strong>Edu Core</strong>
        </Link>
        <div className={styles.headerActions}>
          <ThemeToggle />
          <Link className={styles.backLink} href="/signin"><ArrowLeft size={16} /> Back to sign in</Link>
        </div>
      </header>

      <section className={styles.content}>
        {createdSchool ? (
          <div className={styles.successCard}>
            <div className={styles.successIcon}><CheckCircle2 size={30} /></div>
            <span className={styles.eyebrow}>REGISTRATION RECEIVED</span>
            <h1>{createdSchool.institutionName}</h1>
            <p>We have sent a confirmation link to the administrator email. Open it within 48 hours to activate the account, then sign in with the email and password you created.</p>
            <div className={styles.reference}><span>Administrator login email</span><strong>{createdSchool.adminEmail}</strong></div>
            <div className={styles.reference}><span>Registration reference</span><strong>{createdSchool.id}</strong></div>
            <Link href="/signin" className={styles.submitButton}>Return to sign in <ArrowRight size={17} /></Link>
          </div>
        ) : (
          <>
            <div className={styles.intro}>
              <span className={styles.eyebrow}>NEXALYS EDU CORE</span>
              <h1>Create your school</h1>
              <p>Register the primary details for your school or education institution.</p>
            </div>
            <form className={styles.formCard} onSubmit={submitRegistration}>
              <section className={styles.formSection}>
                <h2>Institution information</h2>
                <div className={styles.formGrid}>
                  <label className={styles.wide}>Institution name<input required maxLength={160} value={form.institutionName} onChange={(event) => updateField("institutionName", event.target.value)} placeholder="e.g. Greenfield International School" /></label>
                  <label>Institution type<select required value={form.institutionType} onChange={(event) => updateField("institutionType", event.target.value)}>{institutionTypes.map((type) => <option key={type}>{type}</option>)}</select></label>
                  <label>Website <span className={styles.optional}>Optional</span><input type="url" value={form.website} onChange={(event) => updateField("website", event.target.value)} placeholder="https://example.edu" /></label>
                </div>
              </section>

              <section className={styles.formSection}>
                <h2>School administrator login</h2>
                <p className={styles.sectionHint}>These credentials will be used to sign in and manage this institution.</p>
                <div className={styles.formGrid}>
                  <label>Login email<input type="email" autoComplete="email" required maxLength={254} value={form.adminEmail} onChange={(event) => updateField("adminEmail", event.target.value)} placeholder="admin@school.edu" /></label>
                  <label>Password<input type="password" autoComplete="new-password" required minLength={12} maxLength={128} value={form.adminPassword} onChange={(event) => updateField("adminPassword", event.target.value)} placeholder="At least 12 characters" /></label>
                  <label>Confirm password<input type="password" autoComplete="new-password" required minLength={12} maxLength={128} value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} placeholder="Re-enter the password" /></label>
                </div>
              </section>

              <section className={styles.formSection}>
                <h2>Primary contact</h2>
                <div className={styles.formGrid}>
                  <label>Contact person<input required maxLength={120} value={form.contactName} onChange={(event) => updateField("contactName", event.target.value)} placeholder="Full name" /></label>
                  <label>Official email<input type="email" required maxLength={254} value={form.email} onChange={(event) => updateField("email", event.target.value)} placeholder="office@school.edu" /></label>
                  <PhoneInput label="Phone number" required value={form.phone} onChange={(phone) => updateField("phone", phone)} placeholder="Phone number" />
                </div>
              </section>

              <section className={styles.formSection}>
                <h2>Institution address</h2>
                <div className={styles.formGrid}>
                  <label className={styles.wide}>Address line 1<input required maxLength={200} value={form.addressLine1} onChange={(event) => updateField("addressLine1", event.target.value)} placeholder="Street address" /></label>
                  <label className={styles.wide}>Address line 2 <span className={styles.optional}>Optional</span><input maxLength={200} value={form.addressLine2} onChange={(event) => updateField("addressLine2", event.target.value)} placeholder="Building, suite, or locality" /></label>
                  <label>Country<input required maxLength={100} value={form.country} onChange={(event) => updateField("country", event.target.value)} /></label>
                  <label>State / Province<input required maxLength={100} value={form.state} onChange={(event) => updateField("state", event.target.value)} /></label>
                  <label>City<input required maxLength={100} value={form.city} onChange={(event) => updateField("city", event.target.value)} /></label>
                  <label>PIN / Postal code<input required maxLength={20} value={form.postalCode} onChange={(event) => updateField("postalCode", event.target.value)} /></label>
                </div>
              </section>

              {error && <p className={styles.errorMessage} role="alert">{error}</p>}
              <div className={styles.formActions}>
                <Link href="/signin" className={styles.cancelButton}>Cancel</Link>
                <button type="submit" className={styles.submitButton} disabled={isSubmitting}>
                  {isSubmitting ? "Saving institution..." : "Create institution"} {!isSubmitting && <ArrowRight size={17} />}
                </button>
              </div>
            </form>
          </>
        )}
      </section>
      <footer className={styles.footer}>© 2026 Nexalys Edu Core</footer>
    </main>
  );
}
