import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { AuthGuard } from "../auth/auth.guard";
import { StudentsModule } from "../students/students.module";
import { FeesController } from "./fees.controller";
import { FeesService } from "./fees.service";

@Module({
  imports: [AuthModule, StudentsModule],
  controllers: [FeesController],
  providers: [FeesService, AuthGuard],
  exports: [FeesService],
})
export class FeesModule {}
