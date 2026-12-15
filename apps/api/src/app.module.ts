import { Module } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { AuthModule } from "./auth/auth.module";
import { DashboardModule } from "./dashboard/dashboard.module";
import { SchoolsModule } from "./schools/schools.module";
import { StudentsModule } from "./students/students.module";
import { CoursesModule } from "./courses/courses.module";
import { TeachersModule } from "./teachers/teachers.module";
import { AcademicsModule } from "./academics/academics.module";
import { AttendanceModule } from "./attendance/attendance.module";
import { FeesModule } from "./fees/fees.module";
import { LibraryModule } from "./library/library.module";
import { TransportModule } from "./transport/transport.module";
import { InventoryModule } from "./inventory/inventory.module";
import { PortalModule } from "./portal/portal.module";
import { PrismaModule } from "./prisma/prisma.module";

@Module({
  imports: [ConfigModule.forRoot({ isGlobal: true }), PrismaModule, AuthModule, DashboardModule, SchoolsModule, StudentsModule, CoursesModule, TeachersModule, AcademicsModule, AttendanceModule, FeesModule, LibraryModule, TransportModule, InventoryModule, PortalModule],
})
export class AppModule {}
