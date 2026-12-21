"use client";

import Image from "next/image";
import { type ChangeEvent, type FormEvent, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  defaultDocumentDesigns,
  documentFonts,
  documentTemplates,
  documentTypes,
  getDocumentDesigns,
  type DocumentDesign,
  type DocumentType,
  type SchoolDocumentDesigns,
} from "../document-designs";
import styles from "../dashboard.module.css";
import { clearAdminSession, readJson, apiErrorMessage, API_BASE } from "@/lib/api";
import { institutionTypes } from "@/lib/institution-types";
import PhoneInput from "@/components/phone-input";

type SchoolProfileForm = {
  institutionName: string;
  institutionType: string;
  addressLine1: string;
  addressLine2: string;
  country: string;
  state: string;
  city: string;
  postalCode: string;
  phone: string;
  email: string;
  website: string;
  logoDataUrl: string;
};

type SchoolProfile = SchoolProfileForm & {
  id: string;
  documentDesigns?: SchoolDocumentDesigns;
};

/** The saved type is kept exactly as it is, even an older one that is no longer offered. */
function toForm(profile: SchoolProfile): SchoolProfileForm {
  return {
    institutionName: profile.institutionName,
    institutionType: profile.institutionType,
    addressLine1: profile.addressLine1,
    addressLine2: profile.addressLine2,
    country: profile.country,
    state: profile.state,
    city: profile.city,
    postalCode: profile.postalCode ?? "",
    phone: profile.phone,
    email: profile.email,
    website: profile.website,
    logoDataUrl: profile.logoDataUrl ?? "",
  };
}

async function prepareSchoolLogo(file: File) {
  const supportedTypes = ["image/png", "image/jpeg", "image/webp"];
  if (!supportedTypes.includes(file.type)) throw new Error("Choose a PNG, JPEG, or WebP image.");
  if (file.size > 5 * 1024 * 1024) throw new Error("The selected logo must be 5 MB or smaller.");

  const objectUrl = URL.createObjectURL(file);
  try {
    const image = new window.Image();
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error("The selected file could not be read as an image."));
      image.src = objectUrl;
    });
    if (!image.naturalWidth || !image.naturalHeight) throw new Error("The selected image has invalid dimensions.");
    const scale = Math.min(1, 512 / image.naturalWidth, 512 / image.naturalHeight);
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Could not prepare the school logo.");
    context.drawImage(image, 0, 0, canvas.width, canvas.height);

    let dataUrl = canvas.toDataURL("image/png");
    if (dataUrl.length > 1_000_000) {
      context.fillStyle = "#ffffff";
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      dataUrl = canvas.toDataURL("image/jpeg", 0.82);
    }
    if (dataUrl.length > 1_000_000) throw new Error("The logo is still too large after optimization. Choose a simpler image.");
    return dataUrl;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

/** Lets a school administrator change their own sign-in password. */
function AdminPasswordCard() {
  const router = useRouter();
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  async function changePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setSuccess("");
    if (newPassword !== confirmPassword) {
      setError("The new passwords do not match.");
      return;
    }
    const token = window.localStorage.getItem("educore-admin-token");
    if (!token) {
      router.replace("/signin");
      return;
    }
    setSaving(true);
    try {
      const response = await fetch(`${API_BASE}/api/auth/change-password`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      if (response.status === 401) {
        clearAdminSession();
        router.replace("/signin");
        throw new Error("Session expired. Please sign in again.");
      }
      const result = await readJson(response);
      if (!response.ok) throw new Error(apiErrorMessage(result, "Could not change the password."));
      const session = (result as { session?: { token?: unknown } } | null)?.session;
      if (session && typeof session.token === "string") {
        window.localStorage.setItem("educore-admin-token", session.token);
      }
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setSuccess("Password changed. You have been signed out everywhere else; use the new password the next time you sign in.");
    } catch (changeError) {
      setError(changeError instanceof Error ? changeError.message : "Could not change the password.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className={`${styles.card} ${styles.settingsCard}`}>
      <div className={styles.cardHeader}>
        <div>
          <h2>Administrator password</h2>
          <p>Change the password you use to sign in to this school.</p>
        </div>
      </div>
      <form className={styles.settingsForm} onSubmit={changePassword}>
        <div className={`${styles.formGrid} ${styles.settingsGrid}`}>
          <label>
            Current password
            <input type="password" required autoComplete="current-password" maxLength={128} disabled={saving} value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} />
          </label>
          <label>
            New password
            <input type="password" required autoComplete="new-password" minLength={12} maxLength={128} disabled={saving} value={newPassword} onChange={(event) => setNewPassword(event.target.value)} placeholder="At least 12 characters" />
          </label>
          <label>
            Confirm new password
            <input type="password" required autoComplete="new-password" minLength={12} maxLength={128} disabled={saving} value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} />
          </label>
        </div>
        {error && <p className={styles.settingsError} role="alert">{error}</p>}
        {success && <p className={styles.settingsSuccess} role="status">{success}</p>}
        <div className={styles.settingsActions}>
          <button type="submit" className={styles.primaryButton} disabled={saving}>{saving ? "Changing..." : "Change password"}</button>
        </div>
      </form>
    </section>
  );
}

export default function SchoolSettings() {
  const router = useRouter();
  const [profile, setProfile] = useState<SchoolProfile | null>(null);
  const [form, setForm] = useState<SchoolProfileForm | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [savingDesigns, setSavingDesigns] = useState(false);
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [documentDesigns, setDocumentDesigns] = useState(defaultDocumentDesigns);
  const [activeDocument, setActiveDocument] = useState<DocumentType>("idCard");
  const [designError, setDesignError] = useState("");
  const [designSuccess, setDesignSuccess] = useState("");

  useEffect(() => {
    const token = window.localStorage.getItem("educore-admin-token");
    const schoolId = window.localStorage.getItem("educore-school-id");
    if (!token) {
      router.replace("/signin");
      return;
    }
    if (!schoolId) {
      setError("This account is not associated with a school.");
      setLoading(false);
      return;
    }

    const controller = new AbortController();
    const clearSession = () => {
      clearAdminSession();
      router.replace("/signin");
    };

    fetch(`${API_BASE}/api/schools/${encodeURIComponent(schoolId)}`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: controller.signal,
    })
      .then(async (response) => {
        if (response.status === 401) {
          clearSession();
          throw new Error("Session expired. Please sign in again.");
        }
        if (!response.ok) throw new Error("Could not load school details.");
        return readJson<SchoolProfile>(response);
      })
      .then((schoolProfile) => {
        if (controller.signal.aborted) return;
        setProfile(schoolProfile);
        setForm(toForm(schoolProfile));
        setDocumentDesigns(getDocumentDesigns(schoolProfile.documentDesigns));
      })
      .catch((loadError: unknown) => {
        if (controller.signal.aborted) return;
        setError(loadError instanceof Error ? loadError.message : "Could not load school details.");
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => controller.abort();
  }, [router]);

  function updateField<K extends keyof SchoolProfileForm>(field: K, value: SchoolProfileForm[K]) {
    setForm((current) => current ? { ...current, [field]: value } : current);
  }

  function updateDesign<K extends keyof DocumentDesign>(field: K, value: DocumentDesign[K]) {
    setDocumentDesigns((current) => ({
      ...current,
      [activeDocument]: { ...current[activeDocument], [field]: value },
    }));
    setDesignError("");
    setDesignSuccess("");
  }

  async function handleLogoSelection(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setError("");
    try {
      updateField("logoDataUrl", await prepareSchoolLogo(file));
      setSuccess("");
    } catch (logoError) {
      setError(logoError instanceof Error ? logoError.message : "Could not prepare the school logo.");
    }
  }

  function startEditing() {
    if (!profile) return;
    setForm(toForm(profile));
    setEditing(true);
    setError("");
    setSuccess("");
  }

  function cancelEditing() {
    if (profile) setForm(toForm(profile));
    setEditing(false);
    setError("");
    setSuccess("");
  }

  async function saveProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!profile || !form) return;
    const token = window.localStorage.getItem("educore-admin-token");
    if (!token) {
      router.replace("/signin");
      return;
    }

    setSaving(true);
    setError("");
    setSuccess("");
    try {
      const response = await fetch(`${API_BASE}/api/schools/${encodeURIComponent(profile.id)}`, {
        method: "PATCH",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ ...form, documentDesigns }),
      });
      if (response.status === 401) {
        clearAdminSession();
        router.replace("/signin");
        throw new Error("Session expired. Please sign in again.");
      }

      const result = await readJson(response);
      if (!response.ok) throw new Error(apiErrorMessage(result, "Could not save school details."));

      const updatedProfile = result as unknown as SchoolProfile;
      setProfile(updatedProfile);
      setForm(toForm(updatedProfile));
      setDocumentDesigns(getDocumentDesigns(updatedProfile.documentDesigns));
      setEditing(false);
      setSuccess("School details saved successfully.");
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Could not save school details.");
    } finally {
      setSaving(false);
    }
  }

  async function saveDocumentDesigns() {
    if (!profile) return;
    const token = window.localStorage.getItem("educore-admin-token");
    if (!token) {
      router.replace("/signin");
      return;
    }

    setSavingDesigns(true);
    setDesignError("");
    setDesignSuccess("");
    try {
      const response = await fetch(`${API_BASE}/api/schools/${encodeURIComponent(profile.id)}`, {
        method: "PATCH",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ ...toForm(profile), documentDesigns }),
      });
      if (response.status === 401) {
        clearAdminSession();
        router.replace("/signin");
        throw new Error("Session expired. Please sign in again.");
      }
      const result = await readJson(response);
      if (!response.ok) throw new Error(apiErrorMessage(result, "Could not save document designs."));
      const updatedProfile = result as unknown as SchoolProfile;
      setProfile(updatedProfile);
      setDocumentDesigns(getDocumentDesigns(updatedProfile.documentDesigns));
      if (!editing) setForm(toForm(updatedProfile));
      setDesignSuccess("Document designs saved successfully.");
    } catch (saveError) {
      setDesignError(saveError instanceof Error ? saveError.message : "Could not save document designs.");
    } finally {
      setSavingDesigns(false);
    }
  }

  const selectedDesign = documentDesigns[activeDocument];

  return (
    <>
    <section className={`${styles.card} ${styles.settingsCard}`}>
      <div className={styles.cardHeader}>
        <div>
          <h2>School details</h2>
          <p>Manage your school name and contact information.</p>
        </div>
        {profile && !editing && (
          <button type="button" className={styles.secondaryButton} onClick={startEditing}>Edit details</button>
        )}
      </div>

      {loading && <p className={styles.settingsNotice}>Loading school details...</p>}
      {!loading && error && !profile && <p className={styles.settingsError} role="alert">{error}</p>}

      {profile && form && (
        <form className={styles.settingsForm} onSubmit={saveProfile}>
          <div className={styles.schoolLogoField}>
            <div className={styles.schoolLogoPreview}>
              {form.logoDataUrl
                ? <Image src={form.logoDataUrl} alt="School logo preview" width={240} height={140} unoptimized />
                : <span>No school logo uploaded</span>}
            </div>
            <div className={styles.schoolLogoControls}>
              <strong>School logo</strong>
              <p>Used on student ID cards, fee invoices, receipts, and travel passes.</p>
              {editing && (
                <div>
                  <label className={styles.logoUploadButton}>
                    Upload logo
                    <input type="file" accept="image/png,image/jpeg,image/webp" disabled={saving} onChange={(event) => { void handleLogoSelection(event); }} />
                  </label>
                  {form.logoDataUrl && <button type="button" className={styles.secondaryButton} disabled={saving} onClick={() => updateField("logoDataUrl", "")}>Remove logo</button>}
                </div>
              )}
            </div>
          </div>
          <div className={`${styles.formGrid} ${styles.settingsGrid}`}>
            <label>
              Name of school
              <input required maxLength={160} disabled={!editing || saving} value={form.institutionName} onChange={(event) => updateField("institutionName", event.target.value)} />
            </label>
            <label>
              Type of institution
              <select required disabled={!editing || saving} value={form.institutionType} onChange={(event) => updateField("institutionType", event.target.value)}>
                {(institutionTypes as readonly string[]).includes(form.institutionType) ? null : <option value={form.institutionType}>{form.institutionType}</option>}
                {institutionTypes.map((type) => <option key={type} value={type}>{type}</option>)}
              </select>
            </label>
            <PhoneInput label="Phone number" required disabled={!editing || saving} value={form.phone} onChange={(phone) => updateField("phone", phone)} placeholder="Phone number" />
            <label>
              Email ID
              <input required maxLength={254} type="email" disabled={!editing || saving} value={form.email} onChange={(event) => updateField("email", event.target.value)} />
            </label>
            <label>
              Website
              <input maxLength={500} type="url" disabled={!editing || saving} value={form.website} onChange={(event) => updateField("website", event.target.value)} />
            </label>
            <label>
              Address line 1
              <input required maxLength={200} disabled={!editing || saving} value={form.addressLine1} onChange={(event) => updateField("addressLine1", event.target.value)} />
            </label>
            <label>
              Address line 2
              <input maxLength={200} disabled={!editing || saving} value={form.addressLine2} onChange={(event) => updateField("addressLine2", event.target.value)} />
            </label>
            <label>
              Country
              <input required maxLength={100} disabled={!editing || saving} value={form.country} onChange={(event) => updateField("country", event.target.value)} />
            </label>
            <label>
              State
              <input required maxLength={100} disabled={!editing || saving} value={form.state} onChange={(event) => updateField("state", event.target.value)} />
            </label>
            <label>
              City
              <input required maxLength={100} disabled={!editing || saving} value={form.city} onChange={(event) => updateField("city", event.target.value)} />
            </label>
            <label>
              PIN / Postal code
              <input required maxLength={20} disabled={!editing || saving} value={form.postalCode} onChange={(event) => updateField("postalCode", event.target.value)} />
            </label>
          </div>

          {error && <p className={styles.settingsError} role="alert">{error}</p>}
          {success && <p className={styles.settingsSuccess} role="status">{success}</p>}

          {editing && (
            <div className={styles.settingsActions}>
              <button type="button" className={styles.secondaryButton} disabled={saving} onClick={cancelEditing}>Cancel</button>
              <button type="submit" className={styles.primaryButton} disabled={saving}>{saving ? "Saving..." : "Save changes"}</button>
            </div>
          )}
        </form>
      )}
    </section>
    {profile && <AdminPasswordCard />}
    {profile && (
      <section className={`${styles.card} ${styles.designStudioCard}`}>
        <div className={styles.cardHeader}>
          <div>
            <h2>Document design studio</h2>
            <p>Choose and customize the layouts used on school documents.</p>
          </div>
        </div>
        <div className={styles.documentTypeTabs} role="tablist" aria-label="Document types">
          {documentTypes.map(({ key, label }) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={activeDocument === key}
              className={activeDocument === key ? styles.documentTypeActive : ""}
              onClick={() => setActiveDocument(key)}
            >
              {label}
            </button>
          ))}
        </div>
        <div className={styles.designStudioLayout}>
          <section className={styles.documentPreview} data-template={selectedDesign.template} style={{ borderColor: selectedDesign.accentColor, fontFamily: selectedDesign.fontFamily }}>
            <div className={styles.documentPreviewHeader} data-template={selectedDesign.template} style={{ backgroundColor: selectedDesign.primaryColor }}>
              {selectedDesign.showLogo && form?.logoDataUrl && <Image src={form.logoDataUrl} alt="" width={56} height={42} unoptimized />}
              <div>
                <small style={{ color: selectedDesign.accentColor }}>{selectedDesign.subtitle || documentTypes.find((item) => item.key === activeDocument)?.label}</small>
                <strong>{selectedDesign.title}</strong>
                <span>{profile.institutionName}</span>
              </div>
            </div>
            <div className={styles.documentPreviewBody}>
              <strong>{activeDocument === "idCard" ? "Student name" : activeDocument === "travelPass" ? "Passenger details" : "Document reference"}</strong>
              <span>{activeDocument === "idCard" ? "Aarav Sharma · Class 8-A" : activeDocument === "travelPass" ? "Aarav Sharma · Route 02" : "Example document content"}</span>
              {selectedDesign.showSchoolContact && <small>{profile.phone} · {profile.email}</small>}
              <div style={{ backgroundColor: selectedDesign.accentColor }} />
            </div>
            <footer style={{ color: selectedDesign.primaryColor }}>{selectedDesign.footer}</footer>
          </section>

          <div className={styles.designControls}>
            <div className={styles.designControlGroup}>
              <strong>Choose a template</strong>
              <div className={styles.templateChoices}>
                {documentTemplates.map((template) => (
                  <button
                    key={template.id}
                    type="button"
                    aria-pressed={selectedDesign.template === template.id}
                    className={selectedDesign.template === template.id ? styles.templateChoiceActive : ""}
                    onClick={() => updateDesign("template", template.id)}
                  >
                    <span className={styles.templateSample} data-template={template.id} style={{ backgroundColor: selectedDesign.primaryColor }} />
                    <strong>{template.label}</strong>
                    <small>{template.description}</small>
                  </button>
                ))}
              </div>
            </div>
            <div className={styles.designFieldGrid}>
              <label>Primary color<input type="color" value={selectedDesign.primaryColor} onChange={(event) => updateDesign("primaryColor", event.target.value)} /></label>
              <label>Accent color<input type="color" value={selectedDesign.accentColor} onChange={(event) => updateDesign("accentColor", event.target.value)} /></label>
              <label className={styles.designFontField}>Font family
                <select value={selectedDesign.fontFamily} onChange={(event) => updateDesign("fontFamily", event.target.value as DocumentDesign["fontFamily"])}>
                  {documentFonts.map((font) => <option value={font} key={font}>{font}</option>)}
                </select>
              </label>
              <label>Document title<input maxLength={80} value={selectedDesign.title} onChange={(event) => updateDesign("title", event.target.value)} /></label>
              <label>Subtitle<input maxLength={120} value={selectedDesign.subtitle} onChange={(event) => updateDesign("subtitle", event.target.value)} /></label>
              <label className={styles.designFontField}>Footer text<input maxLength={180} value={selectedDesign.footer} onChange={(event) => updateDesign("footer", event.target.value)} /></label>
            </div>
            <div className={styles.designVisibility}>
              <label><input type="checkbox" checked={selectedDesign.showLogo} onChange={(event) => updateDesign("showLogo", event.target.checked)} /> Include school logo</label>
              <label><input type="checkbox" checked={selectedDesign.showSchoolContact} onChange={(event) => updateDesign("showSchoolContact", event.target.checked)} /> Include school contact details</label>
            </div>
            {designError && <p className={styles.settingsError} role="alert">{designError}</p>}
            {designSuccess && <p className={styles.settingsSuccess} role="status">{designSuccess}</p>}
            <div className={styles.settingsActions}>
              <button type="button" className={styles.primaryButton} disabled={savingDesigns} onClick={() => { void saveDocumentDesigns(); }}>
                {savingDesigns ? "Saving design..." : "Save document design"}
              </button>
            </div>
          </div>
        </div>
      </section>
    )}
    </>
  );
}
