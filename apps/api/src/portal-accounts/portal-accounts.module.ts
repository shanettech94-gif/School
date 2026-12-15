import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { PortalAccountsService } from "./portal-accounts.service";

@Module({
  imports: [AuthModule],
  providers: [PortalAccountsService],
  exports: [PortalAccountsService],
})
export class PortalAccountsModule {}
