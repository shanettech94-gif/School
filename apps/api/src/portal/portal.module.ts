import { Module } from "@nestjs/common";
import { AcademicsModule } from "../academics/academics.module";
import { AttendanceModule } from "../attendance/attendance.module";
import { AuthModule } from "../auth/auth.module";
import { FeesModule } from "../fees/fees.module";
import { PortalAccountsModule } from "../portal-accounts/portal-accounts.module";
import { StudentsModule } from "../students/students.module";
import { PortalAccountsController } from "./portal-accounts.controller";
import { PortalAuthController } from "./portal-auth.controller";
import { PortalDataController } from "./portal-data.controller";
import { PortalGuard } from "./portal.guard";

@Module({
  imports: [AuthModule, PortalAccountsModule, StudentsModule, AttendanceModule, FeesModule, AcademicsModule],
  controllers: [PortalAccountsController, PortalAuthController, PortalDataController],
  providers: [PortalGuard],
})
export class PortalModule {}
