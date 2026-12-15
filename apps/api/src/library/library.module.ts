import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { AuthGuard } from "../auth/auth.guard";
import { StudentsModule } from "../students/students.module";
import { LibraryController } from "./library.controller";
import { LibraryService } from "./library.service";

@Module({
  imports: [AuthModule, StudentsModule],
  controllers: [LibraryController],
  providers: [LibraryService, AuthGuard],
})
export class LibraryModule {}
