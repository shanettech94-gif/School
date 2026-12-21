import { forwardRef, Module } from "@nestjs/common";
import { SchoolsModule } from "../schools/schools.module";
import { AuthController } from "./auth.controller";
import { AuthGuard } from "./auth.guard";
import { AuthService } from "./auth.service";
import { LoginThrottleService } from "./login-throttle.service";
import { MailService } from "./mail.service";

@Module({
  imports: [forwardRef(() => SchoolsModule)],
  controllers: [AuthController],
  providers: [AuthService, AuthGuard, MailService, LoginThrottleService],
  exports: [AuthGuard, AuthService, MailService, LoginThrottleService],
})
export class AuthModule {}
