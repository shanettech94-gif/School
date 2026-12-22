import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { AuthGuard } from "../auth/auth.guard";
import { CoursesModule } from "../courses/courses.module";
import { PortalAccountsModule } from "../portal-accounts/portal-accounts.module";
import { StudentsController } from "./students.controller";
import { StudentsService } from "./students.service";

@Module({
  imports: [AuthModule, CoursesModule, PortalAccountsModule],
  controllers: [StudentsController],
  providers: [StudentsService, AuthGuard],
  exports: [StudentsService],
})
export class StudentsModule {}
