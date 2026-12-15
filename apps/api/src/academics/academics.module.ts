import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { AuthGuard } from "../auth/auth.guard";
import { AcademicsController } from "./academics.controller";
import { AcademicsService } from "./academics.service";

@Module({
  imports: [AuthModule],
  controllers: [AcademicsController],
  providers: [AcademicsService, AuthGuard],
  exports: [AcademicsService],
})
export class AcademicsModule {}
