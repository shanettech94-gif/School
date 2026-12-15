import { Body, Controller, Delete, Get, Param, Patch, Post, Req, UseGuards } from "@nestjs/common";
import { AuthGuard, AuthenticatedRequest } from "../auth/auth.guard";
import { IssueLibraryBookInput, LibraryBookInput, LibraryService } from "./library.service";

@Controller("library")
@UseGuards(AuthGuard)
export class LibraryController {
  constructor(private readonly libraryService: LibraryService) {}

  @Get()
  findAll(@Req() request: AuthenticatedRequest) {
    return this.libraryService.findAll(request.user.schoolId);
  }

  @Post("books")
  createBook(@Body() body: LibraryBookInput, @Req() request: AuthenticatedRequest) {
    return this.libraryService.createBook(body, request.user.schoolId);
  }

  @Patch("books/:id")
  updateBook(@Param("id") id: string, @Body() body: LibraryBookInput, @Req() request: AuthenticatedRequest) {
    return this.libraryService.updateBook(id, body, request.user.schoolId);
  }

  @Delete("books/:id")
  removeBook(@Param("id") id: string, @Req() request: AuthenticatedRequest) {
    return this.libraryService.removeBook(id, request.user.schoolId);
  }

  @Post("loans")
  issueBook(@Body() body: IssueLibraryBookInput, @Req() request: AuthenticatedRequest) {
    return this.libraryService.issueBook(body, request.user.schoolId);
  }

  @Patch("loans/:id/return")
  returnBook(@Param("id") id: string, @Req() request: AuthenticatedRequest) {
    return this.libraryService.returnBook(id, request.user.schoolId);
  }
}
