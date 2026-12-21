import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { CoursesModule } from "../courses/courses.module";
import { AuthGuard } from "../auth/auth.guard";
import { TeacherAuthController } from "./teacher-auth.controller";
import { TeacherAuthGuard } from "./teacher-auth.guard";
import { TeacherAuthService } from "./teacher-auth.service";
import { TeachersController } from "./teachers.controller";
import { TeachersService } from "./teachers.service";

@Module({
  imports: [AuthModule, CoursesModule],
  controllers: [TeachersController, TeacherAuthController],
  providers: [TeachersService, TeacherAuthService, TeacherAuthGuard, AuthGuard],
  exports: [TeacherAuthGuard, TeachersService],
})
export class TeachersModule {}
