import { Module } from "@nestjs/common";
import { AcademicsModule } from "../academics/academics.module";
import { AuthModule } from "../auth/auth.module";
import { AuthGuard } from "../auth/auth.guard";
import { AttendanceModule } from "../attendance/attendance.module";
import { FeesModule } from "../fees/fees.module";
import { StudentsModule } from "../students/students.module";
import { TeachersModule } from "../teachers/teachers.module";
import { DashboardController } from "./dashboard.controller";
import { DashboardService } from "./dashboard.service";

@Module({
  imports: [AcademicsModule, AuthModule, AttendanceModule, FeesModule, StudentsModule, TeachersModule],
  controllers: [DashboardController],
  providers: [DashboardService, AuthGuard],
})
export class DashboardModule {}
