import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { StudentsModule } from "../students/students.module";
import { TeachersModule } from "../teachers/teachers.module";
import { AdminAttendanceController } from "./admin-attendance.controller";
import { AttendanceController } from "./attendance.controller";
import { AttendanceService } from "./attendance.service";

@Module({
  imports: [AuthModule, StudentsModule, TeachersModule],
  controllers: [AdminAttendanceController, AttendanceController],
  providers: [AttendanceService],
  exports: [AttendanceService],
})
export class AttendanceModule {}
