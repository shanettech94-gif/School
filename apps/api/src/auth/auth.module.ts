import { forwardRef, Module } from "@nestjs/common";
import { SchoolsModule } from "../schools/schools.module";
import { AuthController } from "./auth.controller";
import { AuthGuard } from "./auth.guard";
import { AuthService } from "./auth.service";

@Module({
  imports: [forwardRef(() => SchoolsModule)],
  controllers: [AuthController],
  providers: [AuthService, AuthGuard],
  exports: [AuthGuard, AuthService],
})
export class AuthModule {}
