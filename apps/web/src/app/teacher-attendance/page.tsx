import AttendanceWorkspace from "../attendance-shared/AttendanceWorkspace";

/** Class teachers sign in here with their teacher ID, outside the admin dashboard. */
export default function TeacherAttendancePage() {
  return <AttendanceWorkspace area="teacher" />;
}
