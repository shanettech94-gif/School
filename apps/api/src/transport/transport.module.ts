import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { AuthGuard } from "../auth/auth.guard";
import { FeesModule } from "../fees/fees.module";
import { StudentsModule } from "../students/students.module";
import { TransportController } from "./transport.controller";
import { TransportService } from "./transport.service";

@Module({
  imports: [AuthModule, FeesModule, StudentsModule],
  controllers: [TransportController],
  providers: [TransportService, AuthGuard],
})
export class TransportModule {}
