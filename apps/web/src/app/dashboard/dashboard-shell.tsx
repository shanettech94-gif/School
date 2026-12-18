"use client";

import {
  BookOpen,
  Boxes,
  Bus,
  CalendarDays,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  GraduationCap,
  LayoutDashboard,
  Library,
  Megaphone,
  Menu,
  Search,
  Settings,
  UserRoundCog,
  Users,
  WalletCards,
  X,
} from "lucide-react";
import Image from "next/image";
import { usePathname, useRouter } from "next/navigation";
import { type FormEvent, type ReactNode, useEffect, useState } from "react";
import { clearAdminSession, clearTeacherSession } from "@/lib/api";
import { ThemeToggle } from "../theme";
import styles from "./dashboard-shell.module.css";

const dashboardSections = [
  { label: "Dashboard", href: "/dashboard", icon: LayoutDashboard },
  { label: "Students", href: "/dashboard/students", icon: GraduationCap },
  { label: "Portal Accounts", href: "/dashboard/portal-accounts", icon: UserRoundCog },
  { label: "Courses", href: "/dashboard/courses", icon: Library },
  { label: "Teachers", href: "/dashboard/teachers", icon: Users },
  { label: "Academics", href: "/dashboard/academics", icon: BookOpen },
  { label: "Attendance", href: "/dashboard/attendance", icon: ClipboardCheck },
  { label: "Fees", href: "/dashboard/fees", icon: WalletCards },
  { label: "Examinations", href: "/dashboard/examinations", icon: CalendarDays },
  { label: "Library", href: "/dashboard/library", icon: Library },
  { label: "Transport", href: "/dashboard/transport", icon: Bus },
  { label: "Inventory", href: "/dashboard/inventory", icon: Boxes },
];

export default function DashboardShell({ children }: Readonly<{ children: ReactNode }>) {
  const pathname = usePathname();
  const router = useRouter();
  const [adminEmail, setAdminEmail] = useState("Administrator");
  const [profileOpen, setProfileOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [isMobile, setIsMobile] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [message, setMessage] = useState("");

  useEffect(() => {
    setAdminEmail(window.localStorage.getItem("educore-admin-email") ?? "Administrator");
    setCollapsed(window.localStorage.getItem("educore-dashboard-sidebar-collapsed") === "true");
    const mobileQuery = window.matchMedia("(max-width: 760px)");
    setIsMobile(mobileQuery.matches);
    const handleBreakpointChange = (event: MediaQueryListEvent) => {
      setIsMobile(event.matches);
      setMobileNavOpen(false);
    };
    mobileQuery.addEventListener("change", handleBreakpointChange);
    const handleSidebarToggle = () => {
      setCollapsed((current) => {
        const next = !current;
        window.localStorage.setItem("educore-dashboard-sidebar-collapsed", String(next));
        return next;
      });
    };
    window.addEventListener("educore-dashboard-sidebar-toggle", handleSidebarToggle);
    return () => {
      window.removeEventListener("educore-dashboard-sidebar-toggle", handleSidebarToggle);
      mobileQuery.removeEventListener("change", handleBreakpointChange);
    };
  }, []);

  function submitSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const query = search.trim().toLowerCase();
    if (!query) return;
    const section = dashboardSections.find((item) => item.label.toLowerCase().includes(query));
    if (section) {
      setMessage("");
      setSearch("");
      router.push(section.href);
      return;
    }
    // Not a section name: look it up as a student (name, admission number or class).
    setMessage("");
    setSearch("");
    router.push(`/dashboard/students?search=${encodeURIComponent(search.trim())}`);
  }

  function signOut() {
    // Sign out everyone using this browser tab: the administrator and any class teacher on the Attendance page.
    clearAdminSession();
    clearTeacherSession();
    router.replace("/signin");
  }

  function toggleSidebar() {
    if (isMobile) {
      setMobileNavOpen((open) => !open);
      return;
    }
    setCollapsed((current) => {
      const next = !current;
      window.localStorage.setItem("educore-dashboard-sidebar-collapsed", String(next));
      return next;
    });
  }

  function navigate(href: string) {
    if (href !== pathname) router.push(href);
    setMobileNavOpen(false);
  }

  return (
    <div className={`${styles.shell} ${collapsed ? styles.collapsed : ""} ${mobileNavOpen ? styles.mobileOpen : ""}`}>
      {mobileNavOpen && <button className={styles.backdrop} onClick={() => setMobileNavOpen(false)} aria-label="Close navigation menu" />}
      <aside id="dashboard-sidebar" className={styles.sidebar} aria-label="Dashboard navigation">
        <button className={styles.brand} onClick={() => navigate("/dashboard")} aria-label="Go to dashboard" title={collapsed ? "Nexalys Edu Core" : undefined}>
          <Image src="/assets/nex1.png" width={118} height={32} alt="Nexalys logo" priority />
          {!collapsed && <span><strong>Edu Core</strong><small>School ERP</small></span>}
        </button>
        <button className={styles.mobileClose} onClick={() => setMobileNavOpen(false)} aria-label="Close navigation menu">
          <X size={20} />
        </button>
        <nav className={styles.nav}>
          {dashboardSections.map(({ label, href, icon: Icon }) => {
            const active = pathname === href || (href !== "/dashboard" && pathname.startsWith(`${href}/`));
            return (
              <button
                key={href}
                className={`${styles.navItem} ${active ? styles.active : ""}`}
                onClick={() => navigate(href)}
                title={collapsed ? label : undefined}
                aria-current={active ? "page" : undefined}
              >
                <Icon size={20} strokeWidth={1.8} />
                {!collapsed && <span>{label}</span>}
              </button>
            );
          })}
        </nav>
        <div className={styles.navBottom}>
          <button className={styles.navItem} onClick={() => navigate("/dashboard/announcements")} title={collapsed ? "Announcements" : undefined}>
            <Megaphone size={20} strokeWidth={1.8} />{!collapsed && <span>Announcements</span>}
          </button>
          <button className={styles.navItem} onClick={() => navigate("/dashboard/settings")} title={collapsed ? "Settings" : undefined}>
            <Settings size={20} strokeWidth={1.8} />{!collapsed && <span>Settings</span>}
          </button>
        </div>
      </aside>

      <div className={styles.main}>
        <header className={styles.topbar}>
          <button
            className={styles.iconButton}
            onClick={toggleSidebar}
            aria-label={isMobile
              ? mobileNavOpen ? "Close navigation menu" : "Open navigation menu"
              : collapsed ? "Expand sidebar" : "Collapse sidebar"}
            aria-controls="dashboard-sidebar"
            aria-expanded={isMobile ? mobileNavOpen : !collapsed}
          >
            <span className={styles.desktopSidebarIcon}>
              {collapsed ? <ChevronRight size={20} /> : <ChevronLeft size={20} />}
            </span>
            <span className={styles.mobileSidebarIcon}>
              {mobileNavOpen ? <X size={20} /> : <Menu size={20} />}
            </span>
          </button>
          <form className={styles.search} onSubmit={submitSearch}>
            <Search size={18} />
            <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Go to a page or find a student..." aria-label="Go to a page or find a student" />
            {message && <span className={styles.searchMessage} role="status">{message}</span>}
          </form>
          <div className={styles.actions}>
            <ThemeToggle />
            <button className={styles.profile} onClick={() => setProfileOpen((open) => !open)} aria-expanded={profileOpen}>
              <span className={styles.avatar}>{adminEmail.slice(0, 1).toUpperCase()}</span>
              <span className={styles.profileText}><strong>{adminEmail}</strong><small>Administrator</small></span>
              <ChevronDown size={16} />
            </button>
            {profileOpen && (
              <div className={styles.profileMenu}>
                <strong>{adminEmail}</strong>
                <button onClick={() => navigate("/dashboard")}>Dashboard overview</button>
                <button onClick={signOut}>Sign out</button>
              </div>
            )}
          </div>
        </header>
        <div className={styles.content}>{children}</div>
      </div>
    </div>
  );
}
