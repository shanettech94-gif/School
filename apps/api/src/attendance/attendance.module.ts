import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { StudentsModule } from "../students/students.module";
import { TeachersModule } from "../teachers/teachers.module";
import { AttendanceController } from "./attendance.controller";
import { AttendanceService } from "./attendance.service";

@Module({
  imports: [AuthModule, StudentsModule, TeachersModule],
  controllers: [AttendanceController],
  providers: [AttendanceService],
  exports: [AttendanceService],
})
export class AttendanceModule {}
