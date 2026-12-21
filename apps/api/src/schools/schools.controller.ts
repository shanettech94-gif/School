import { BadRequestException, Body, Controller, ForbiddenException, Get, HttpException, HttpStatus, Logger, Param, Patch, Post, Req, UseGuards } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { AuthGuard, AuthenticatedRequest } from "../auth/auth.guard";
import { MailService } from "../auth/mail.service";
import { SchoolInput, SchoolProfileInput, SchoolsService } from "./schools.service";

/** New school registrations allowed from one network address per hour. */
const REGISTRATIONS_PER_HOUR = 5;

@Controller("schools")
export class SchoolsController {
  private readonly logger = new Logger(SchoolsController.name);
  private readonly registrations = new Map<string, number[]>();

  constructor(
    private readonly schoolsService: SchoolsService,
    private readonly mailService: MailService,
    private readonly config: ConfigService,
  ) {}

  /**
   * Registers a school. The administrator cannot sign in until they open the confirmation link
   * emailed to the administrator address (valid for 48 hours).
   */
  @Post()
  async create(@Body() body: SchoolInput, @Req() request: { ip?: string }) {
    this.limitRegistrations(request.ip);
    const { verificationToken, ...school } = await this.schoolsService.create(body);
    const webUrl = (this.config.get<string>("WEB_URL") ?? "http://localhost:5006").replace(/\/+$/, "");
    const link = `${webUrl}/verify-email?token=${encodeURIComponent(verificationToken)}`;
    try {
      await this.mailService.send(
        school.adminEmail,
        `Confirm your ${school.institutionName} administrator account`,
        `${school.institutionName} was registered on EduCore with this email as its administrator.\n\n`
          + `Open this link within 48 hours to confirm the email and activate the account:\n${link}\n\n`
          + "If you did not register this school, ignore this email; the account stays inactive.",
      );
    } catch (error) {
      this.logger.error(`Could not send the confirmation email: ${error instanceof Error ? error.message : String(error)}`);
    }
    return { ...school, verificationRequired: true };
  }

  /** Confirms a new school's administrator email with the token from the emailed link. */
  @Post("verify-email")
  verifyEmail(@Body() body: { token?: unknown }) {
    if (typeof body.token !== "string") throw new BadRequestException("Open the link from the confirmation email.");
    return this.schoolsService.verifyAdminEmail(body.token);
  }

  @Get(":id")
  @UseGuards(AuthGuard)
  getPublicProfile(@Param("id") id: string, @Req() request: AuthenticatedRequest) {
    this.assertSchoolAccess(id, request);
    return this.schoolsService.findPublicProfile(id);
  }

  @Patch(":id")
  @UseGuards(AuthGuard)
  updateProfile(@Param("id") id: string, @Body() body: SchoolProfileInput, @Req() request: AuthenticatedRequest) {
    this.assertSchoolAccess(id, request);
    return this.schoolsService.updateProfile(id, body);
  }

  private assertSchoolAccess(id: string, request: AuthenticatedRequest) {
    if (request.user.schoolId !== id) {
      throw new ForbiddenException("You can only view or update your own school profile");
    }
  }

  private limitRegistrations(address: string | undefined) {
    const key = address ?? "unknown";
    const hourAgo = Date.now() - 60 * 60 * 1000;
    const recent = (this.registrations.get(key) ?? []).filter((time) => time > hourAgo);
    if (recent.length >= REGISTRATIONS_PER_HOUR) {
      throw new HttpException("Too many schools registered from this network. Try again in an hour.", HttpStatus.TOO_MANY_REQUESTS);
    }
    recent.push(Date.now());
    this.registrations.set(key, recent);
    if (this.registrations.size > 10_000) {
      for (const [entry, times] of this.registrations) if (!times.some((time) => time > hourAgo)) this.registrations.delete(entry);
    }
  }
}
