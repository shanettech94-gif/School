import Image from "next/image";
import { ShieldCheck } from "lucide-react";
import type { ReactNode } from "react";
import { ThemeToggle } from "../theme";
import styles from "./signin.module.css";

/** The sign-in page's two-panel frame, for the forgot-password and reset-password pages. */
export default function AuthFrame({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <main className={styles.page}>
      <section className={styles.brandPanel}>
        <div className={styles.brand}>
          <Image className={styles.brandLogo} src="/assets/nex1.png" width={154} height={36} alt="Nexalys logo" />
          <div><strong>Edu Core</strong><span>School ERP</span></div>
        </div>
        <div className={styles.brandMessage}>
          <span className={styles.eyebrow}>ACCOUNT RECOVERY</span>
          <h1>Get back into your school.</h1>
          <p>Reset links go only to the school administrator&apos;s email address and work once, for 30 minutes.</p>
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
          {children}
        </div>
        <footer className={styles.copyright}>© 2026 Nexalys Edu Core</footer>
      </section>
    </main>
  );
}
