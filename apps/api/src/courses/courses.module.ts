import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { AuthGuard } from "../auth/auth.guard";
import { CoursesController } from "./courses.controller";
import { CoursesService } from "./courses.service";

@Module({
  imports: [AuthModule],
  controllers: [CoursesController],
  providers: [CoursesService, AuthGuard],
  exports: [CoursesService],
})
export class CoursesModule {}
