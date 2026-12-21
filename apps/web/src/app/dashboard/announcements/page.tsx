import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import styles from "../dashboard.module.css";

/** Announcements are not built yet; this page says so instead of showing a 404 from the sidebar link. */
export default function AnnouncementsPage() {
  return (
    <main className={styles.sectionPage}>
      <header className={styles.sectionHeader}>
        <Link href="/dashboard" aria-label="Back to dashboard"><ArrowLeft size={18} /></Link>
        <div><p>School ERP</p><h1>Announcements</h1></div>
      </header>
      <section className={`${styles.card} ${styles.settingsCard}`}>
        <div className={styles.cardHeader}>
          <div>
            <h2>Not available yet</h2>
            <p>School announcements for staff, students and parents have not been built in this version.</p>
          </div>
        </div>
      </section>
    </main>
  );
}
