import { Injectable, Logger } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { createTransport, type Transporter } from "nodemailer";

/**
 * Sends account emails through the SMTP server set in apps/api/.env:
 * SMTP_HOST, SMTP_PORT (default 587), SMTP_USER, SMTP_PASSWORD, MAIL_FROM.
 * Without SMTP_HOST, development servers write the message to the API console instead,
 * and production servers refuse (so a reset link is never silently lost).
 */
@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);
  private readonly transporter?: Transporter;
  private readonly from: string;

  constructor(private readonly config: ConfigService) {
    const host = config.get<string>("SMTP_HOST");
    const port = Number(config.get<string>("SMTP_PORT") ?? 587);
    const user = config.get<string>("SMTP_USER");
    this.from = config.get<string>("MAIL_FROM") ?? user ?? "no-reply@localhost";
    if (host) {
      this.transporter = createTransport({
        host,
        port,
        secure: port === 465,
        auth: user ? { user, pass: config.get<string>("SMTP_PASSWORD") ?? "" } : undefined,
      });
    }
  }

  get configured() {
    return Boolean(this.transporter);
  }

  async send(to: string, subject: string, text: string) {
    if (this.transporter) {
      await this.transporter.sendMail({ from: this.from, to, subject, text });
      return;
    }
    if (process.env.NODE_ENV === "production") {
      throw new Error("Email is not configured: set SMTP_HOST in apps/api/.env");
    }
    this.logger.warn(`SMTP_HOST is not set, so this email was not sent. To: ${to}\nSubject: ${subject}\n${text}`);
  }
}
