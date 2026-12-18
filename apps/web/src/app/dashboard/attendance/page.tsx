import AttendanceWorkspace from "../../attendance-shared/AttendanceWorkspace";

/** School administrators: view or correct any class's attendance. Teachers use /teacher-attendance. */
export default function AdminAttendancePage() {
  return <AttendanceWorkspace area="admin" />;
}
