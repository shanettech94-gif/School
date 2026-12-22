import { BadRequestException, Injectable, NotFoundException, OnModuleInit } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { createHash, randomBytes, randomUUID, scryptSync, timingSafeEqual } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";

export type SchoolInput = {
  institutionName: string;
  institutionType: string;
  contactName: string;
  adminEmail: string;
  adminPassword: string;
  email: string;
  phone: string;
  addressLine1: string;
  addressLine2: string;
  country: string;
  state: string;
  city: string;
  postalCode: string;
  website: string;
};

export type SchoolDocumentDesign = {
  template: "classic" | "modern" | "minimal";
  primaryColor: string;
  accentColor: string;
  fontFamily: "Arial" | "Georgia" | "Verdana" | "Courier New";
  title: string;
  subtitle: string;
  footer: string;
  showLogo: boolean;
  showSchoolContact: boolean;
};

export type SchoolDocumentDesigns = {
  idCard: SchoolDocumentDesign;
  travelPass: SchoolDocumentDesign;
  invoice: SchoolDocumentDesign;
  receipt: SchoolDocumentDesign;
};

type School = Omit<SchoolInput, "adminPassword" | "adminEmail"> & {
  id: string;
  createdAt: string;
  adminEmail?: string;
  adminPasswordSalt?: string;
  adminPasswordHash?: string;
  /** SHA-256 of a one-time "forgot password" token, and when it stops working. */
  passwordResetHash?: string;
  passwordResetExpiresAt?: string;
  /** Raised on every password change or reset; sessions signed with an older value stop working. */
  adminSessionVersion?: number;
  /** false until the administrator opens the emailed link. Schools registered before this check have no value. */
  emailVerified?: boolean;
  /** SHA-256 of the one-time email verification token, and when it stops working. */
  emailVerificationHash?: string;
  emailVerificationExpiresAt?: string;
  logoDataUrl?: string;
  documentDesigns?: SchoolDocumentDesigns;
};

export type SchoolAdminAccount = {
  schoolId: string;
  schoolName: string;
  adminName: string;
  email: string;
  passwordSalt: string;
  passwordHash: string;
  sessionVersion: number;
  emailVerified: boolean;
};

export type SchoolProfile = {
  id: string;
  institutionName: string;
  institutionType: string;
  email: string;
  phone: string;
  addressLine1: string;
  addressLine2: string;
  country: string;
  state: string;
  city: string;
  postalCode: string;
  website: string;
  logoDataUrl?: string;
  documentDesigns?: SchoolDocumentDesigns;
};

export type SchoolProfileInput = Omit<SchoolProfile, "id" | "postalCode"> & { postalCode?: string };

/** Institution types offered on registration and in Settings (one list, so saving Settings never changes the type). */
export const institutionTypes = ["School", "College", "University", "Training institute", "Other"] as const;
/** Older Settings pages saved this value; it stays valid so those schools can still save. */
const legacyInstitutionTypes = ["Other education institution"];

const RESET_TOKEN_LIFETIME_MS = 30 * 60 * 1000;
const VERIFICATION_TOKEN_LIFETIME_MS = 48 * 60 * 60 * 1000;

function hashResetToken(token: string) {
  return createHash("sha256").update(token).digest("base64url");
}

function isSchool(value: unknown): value is School {
  if (!value || typeof value !== "object") return false;
  const record = value as Record<string, unknown>;
  return typeof record.id === "string"
    && typeof record.createdAt === "string"
    && typeof record.institutionName === "string"
    && typeof record.institutionType === "string"
    && typeof record.contactName === "string"
    && (record.adminEmail === undefined || typeof record.adminEmail === "string")
    && (record.adminPasswordSalt === undefined || typeof record.adminPasswordSalt === "string")
    && (record.adminPasswordHash === undefined || typeof record.adminPasswordHash === "string")
    && typeof record.email === "string"
    && typeof record.phone === "string"
    && typeof record.addressLine1 === "string"
    && typeof record.addressLine2 === "string"
    && typeof record.country === "string"
    && typeof record.state === "string"
    && typeof record.city === "string"
    && typeof record.postalCode === "string"
    && typeof record.website === "string"
    && (record.adminSessionVersion === undefined || (typeof record.adminSessionVersion === "number" && Number.isInteger(record.adminSessionVersion)))
    && (record.emailVerified === undefined || typeof record.emailVerified === "boolean")
    && (record.logoDataUrl === undefined || typeof record.logoDataUrl === "string")
    && (record.documentDesigns === undefined || isSchoolDocumentDesigns(record.documentDesigns));
}

function isSchoolDocumentDesigns(value: unknown): value is SchoolDocumentDesigns {
  if (!value || typeof value !== "object") return false;
  const record = value as Record<string, unknown>;
  return ["idCard", "travelPass", "invoice", "receipt"].every((key) => {
    const design = record[key];
    if (!design || typeof design !== "object") return false;
    const fields = design as Record<string, unknown>;
    return ["classic", "modern", "minimal"].includes(String(fields.template))
      && typeof fields.primaryColor === "string" && /^#[\da-f]{6}$/i.test(fields.primaryColor)
      && typeof fields.accentColor === "string" && /^#[\da-f]{6}$/i.test(fields.accentColor)
      && ["Arial", "Georgia", "Verdana", "Courier New"].includes(String(fields.fontFamily))
      && typeof fields.title === "string" && fields.title.length <= 80
      && typeof fields.subtitle === "string" && fields.subtitle.length <= 120
      && typeof fields.footer === "string" && fields.footer.length <= 180
      && typeof fields.showLogo === "boolean"
      && typeof fields.showSchoolContact === "boolean";
  });
}

@Injectable()
export class SchoolsService implements OnModuleInit {
  private readonly dataDirectory = join(__dirname, "..", "..", "data");
  private readonly dataFile = join(this.dataDirectory, "schools.json");
  private schools: School[] = [];
  private mutationQueue: Promise<void> = Promise.resolve();
  private readonly systemAdminEmail: string;

  constructor(config: ConfigService) {
    this.systemAdminEmail = (config.get<string>("ADMIN_EMAIL") ?? "").trim().toLowerCase();
  }

  async onModuleInit() {
    await mkdir(this.dataDirectory, { recursive: true });
    try {
      const contents = await readFile(this.dataFile, "utf8");
      const parsed: unknown = JSON.parse(contents);
      if (!Array.isArray(parsed) || !parsed.every(isSchool)) {
        throw new Error(`School data file has an invalid format: ${this.dataFile}`);
      }
      this.schools = parsed;
    } catch (error) {
      if (error instanceof Error && "code" in error && error.code === "ENOENT") {
        this.schools = [];
        await this.writeStore([]);
        return;
      }
      throw error;
    }
  }

  async create(input: SchoolInput) {
    this.validateInput(input);
    let result!: { id: string; institutionName: string; adminEmail: string; createdAt: string; verificationToken: string };
    const operation = this.mutationQueue.then(async () => {
      const adminEmail = input.adminEmail.trim().toLowerCase();
      if (this.schools.some((school) => school.adminEmail === adminEmail)) {
        throw new BadRequestException("An account already uses this administrator email");
      }
      const { adminPassword, ...schoolInput } = input;
      const passwordSalt = randomBytes(16).toString("base64url");
      const verificationToken = randomBytes(32).toString("base64url");
      const school: School = {
        ...schoolInput,
        emailVerified: false,
        emailVerificationHash: hashResetToken(verificationToken),
        emailVerificationExpiresAt: new Date(Date.now() + VERIFICATION_TOKEN_LIFETIME_MS).toISOString(),
        institutionName: input.institutionName.trim(),
        contactName: input.contactName.trim(),
        adminEmail,
        adminPasswordSalt: passwordSalt,
        adminPasswordHash: scryptSync(adminPassword, passwordSalt, 64).toString("base64url"),
        email: input.email.trim().toLowerCase(),
        phone: input.phone.trim(),
        addressLine1: input.addressLine1.trim(),
        addressLine2: input.addressLine2.trim(),
        country: input.country.trim(),
        state: input.state.trim(),
        city: input.city.trim(),
        postalCode: input.postalCode.trim(),
        website: input.website.trim(),
        id: `SCH-${randomUUID().slice(0, 8).toUpperCase()}`,
        createdAt: new Date().toISOString(),
      };
      const next = [school, ...this.schools];
      await this.writeStore(next);
      this.schools = next;
      result = {
        id: school.id,
        institutionName: school.institutionName,
        adminEmail,
        createdAt: school.createdAt,
        verificationToken,
      };
    });
    this.mutationQueue = operation.then(() => undefined, () => undefined);
    await operation;
    return result;
  }

  findAdminByEmail(email: string): SchoolAdminAccount | undefined {
    return this.toAdminAccount(this.schools.find((record) => record.adminEmail === email.trim().toLowerCase()
      && typeof record.adminPasswordSalt === "string"
      && typeof record.adminPasswordHash === "string"));
  }

  findAdminBySchoolId(schoolId: string): SchoolAdminAccount | undefined {
    return this.toAdminAccount(this.schools.find((record) => record.id === schoolId));
  }

  private toAdminAccount(school: School | undefined): SchoolAdminAccount | undefined {
    if (!school || !school.adminPasswordSalt || !school.adminPasswordHash || !school.adminEmail) return undefined;
    return {
      schoolId: school.id,
      schoolName: school.institutionName,
      adminName: school.contactName,
      email: school.adminEmail,
      passwordSalt: school.adminPasswordSalt,
      passwordHash: school.adminPasswordHash,
      sessionVersion: school.adminSessionVersion ?? 0,
      emailVerified: school.emailVerified !== false,
    };
  }

  /** The current session version of a school's administrator, or undefined if the school is gone. */
  adminSessionVersion(schoolId: string): number | undefined {
    const school = this.schools.find((record) => record.id === schoolId);
    return school ? school.adminSessionVersion ?? 0 : undefined;
  }

  /** Marks a school's administrator email as confirmed, from the token in the emailed link. */
  async verifyAdminEmail(token: string) {
    if (typeof token !== "string" || !/^[A-Za-z0-9_-]{20,100}$/.test(token)) {
      throw new BadRequestException("This verification link is not valid.");
    }
    const tokenHash = hashResetToken(token);
    let schoolName = "";
    const operation = this.mutationQueue.then(async () => {
      const index = this.schools.findIndex((school) => school.emailVerificationHash === tokenHash);
      const current = this.schools[index];
      if (index === -1 || !current.emailVerificationExpiresAt || Date.parse(current.emailVerificationExpiresAt) <= Date.now()) {
        throw new BadRequestException("This verification link has expired or was already used. Register again or contact support.");
      }
      const { emailVerificationHash: _hash, emailVerificationExpiresAt: _expiry, ...rest } = current;
      const next = [...this.schools];
      next[index] = { ...rest, emailVerified: true };
      await this.writeStore(next);
      this.schools = next;
      schoolName = current.institutionName;
    });
    this.mutationQueue = operation.then(() => undefined, () => undefined);
    await operation;
    return { verified: true, schoolName };
  }

  findPublicProfile(id: string): SchoolProfile {
    const school = this.schools.find((record) => record.id === id);
    if (!school) throw new NotFoundException("School not found");
    return this.toPublicProfile(school);
  }

  async updateProfile(id: string, input: SchoolProfileInput) {
    this.validateProfileInput(input);
    let result!: SchoolProfile;
    const operation = this.mutationQueue.then(async () => {
      const index = this.schools.findIndex((school) => school.id === id);
      if (index === -1) throw new NotFoundException("School not found");
      const current = this.schools[index];
      const updated: School = {
        ...current,
        institutionName: input.institutionName.trim(),
        institutionType: input.institutionType,
        email: input.email.trim().toLowerCase(),
        phone: input.phone.trim(),
        addressLine1: input.addressLine1.trim(),
        addressLine2: input.addressLine2.trim(),
        country: input.country.trim(),
        state: input.state.trim(),
        city: input.city.trim(),
        ...(input.postalCode !== undefined ? { postalCode: input.postalCode.trim() } : {}),
        website: input.website.trim(),
        ...(input.logoDataUrl !== undefined ? { logoDataUrl: input.logoDataUrl || undefined } : {}),
        ...(input.documentDesigns !== undefined ? { documentDesigns: input.documentDesigns } : {}),
      };
      const next = [...this.schools];
      next[index] = updated;
      await this.writeStore(next);
      this.schools = next;
      result = this.toPublicProfile(updated);
    });
    this.mutationQueue = operation.then(() => undefined, () => undefined);
    await operation;
    return result;
  }

  /** Changes a school administrator's password after checking the current one. */
  async changeAdminPassword(schoolId: string, currentPassword: string, newPassword: string) {
    if (typeof currentPassword !== "string" || typeof newPassword !== "string") {
      throw new BadRequestException("Enter your current and new passwords");
    }
    if (newPassword.length < 12 || newPassword.length > 128) {
      throw new BadRequestException("The new password must be between 12 and 128 characters");
    }
    if (newPassword === currentPassword) throw new BadRequestException("Choose a new password that is different from the current one");
    const operation = this.mutationQueue.then(async () => {
      const index = this.schools.findIndex((school) => school.id === schoolId);
      const current = this.schools[index];
      if (index === -1 || !current.adminPasswordSalt || !current.adminPasswordHash) {
        throw new NotFoundException("School administrator account not found");
      }
      const candidate = scryptSync(currentPassword.slice(0, 128), current.adminPasswordSalt, 64);
      const expected = Buffer.from(current.adminPasswordHash, "base64url");
      if (candidate.length !== expected.length || !timingSafeEqual(candidate, expected)) {
        throw new BadRequestException("Your current password is incorrect");
      }
      const passwordSalt = randomBytes(16).toString("base64url");
      const next = [...this.schools];
      next[index] = {
        ...current,
        adminPasswordSalt: passwordSalt,
        adminPasswordHash: scryptSync(newPassword, passwordSalt, 64).toString("base64url"),
        adminSessionVersion: (current.adminSessionVersion ?? 0) + 1,
      };
      await this.writeStore(next);
      this.schools = next;
    });
    this.mutationQueue = operation.then(() => undefined, () => undefined);
    await operation;
    return { changed: true };
  }

  /**
   * Starts a "forgot password" reset for a school administrator.
   * Returns the one-time token to send by email, or undefined when the email is unknown
   * or a link was issued less than a minute ago (the caller answers the same way either way).
   */
  async createAdminPasswordReset(email: string): Promise<{ token: string; schoolName: string; adminEmail: string } | undefined> {
    if (typeof email !== "string" || !email.trim() || email.length > 254) return undefined;
    const adminEmail = email.trim().toLowerCase();
    let result: { token: string; schoolName: string; adminEmail: string } | undefined;
    const operation = this.mutationQueue.then(async () => {
      const index = this.schools.findIndex((school) => school.adminEmail === adminEmail && school.adminPasswordHash);
      if (index === -1) return;
      const current = this.schools[index];
      const issuedRecently = current.passwordResetExpiresAt
        && Date.parse(current.passwordResetExpiresAt) - RESET_TOKEN_LIFETIME_MS + 60_000 > Date.now();
      if (issuedRecently) return;
      const token = randomBytes(32).toString("base64url");
      const next = [...this.schools];
      next[index] = {
        ...current,
        passwordResetHash: hashResetToken(token),
        passwordResetExpiresAt: new Date(Date.now() + RESET_TOKEN_LIFETIME_MS).toISOString(),
      };
      await this.writeStore(next);
      this.schools = next;
      result = { token, schoolName: current.institutionName, adminEmail };
    });
    this.mutationQueue = operation.then(() => undefined, () => undefined);
    await operation;
    return result;
  }

  /** Sets a new administrator password from a valid, unexpired reset token; the token then stops working. */
  async resetAdminPassword(token: string, newPassword: string) {
    if (typeof token !== "string" || !/^[A-Za-z0-9_-]{20,100}$/.test(token)) {
      throw new BadRequestException("This reset link is not valid. Ask for a new one.");
    }
    if (typeof newPassword !== "string" || newPassword.length < 12 || newPassword.length > 128) {
      throw new BadRequestException("The new password must be between 12 and 128 characters");
    }
    const tokenHash = hashResetToken(token);
    const operation = this.mutationQueue.then(async () => {
      const index = this.schools.findIndex((school) => school.passwordResetHash === tokenHash);
      const current = this.schools[index];
      if (index === -1 || !current.passwordResetExpiresAt || Date.parse(current.passwordResetExpiresAt) <= Date.now()) {
        throw new BadRequestException("This reset link has expired or was already used. Ask for a new one.");
      }
      const passwordSalt = randomBytes(16).toString("base64url");
      const next = [...this.schools];
      const { passwordResetHash: _usedHash, passwordResetExpiresAt: _usedExpiry, ...rest } = current;
      next[index] = {
        ...rest,
        adminPasswordSalt: passwordSalt,
        adminPasswordHash: scryptSync(newPassword, passwordSalt, 64).toString("base64url"),
        adminSessionVersion: (rest.adminSessionVersion ?? 0) + 1,
      };
      await this.writeStore(next);
      this.schools = next;
    });
    this.mutationQueue = operation.then(() => undefined, () => undefined);
    await operation;
    return { reset: true };
  }

  private toPublicProfile(school: School): SchoolProfile {
    return {
      id: school.id,
      institutionName: school.institutionName,
      institutionType: school.institutionType,
      email: school.email,
      phone: school.phone,
      addressLine1: school.addressLine1,
      addressLine2: school.addressLine2,
      country: school.country,
      state: school.state,
      city: school.city,
      postalCode: school.postalCode,
      website: school.website,
      ...(school.logoDataUrl ? { logoDataUrl: school.logoDataUrl } : {}),
      ...(school.documentDesigns ? { documentDesigns: school.documentDesigns } : {}),
    };
  }

  private validateProfileInput(input: SchoolProfileInput) {
    if (!input || typeof input !== "object") throw new BadRequestException("School details are required");
    const requiredFields: Array<keyof SchoolProfileInput> = [
      "institutionName", "institutionType", "email", "phone", "addressLine1", "country", "state", "city",
    ];
    for (const field of requiredFields) {
      if (typeof input[field] !== "string" || !input[field].trim()) {
        throw new BadRequestException(`${field} is required`);
      }
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.email)) {
      throw new BadRequestException("Enter a valid contact email address");
    }
    if (![...institutionTypes, ...legacyInstitutionTypes].includes(input.institutionType)) {
      throw new BadRequestException("Choose a valid institution type");
    }
    if (typeof input.addressLine2 !== "string" || typeof input.website !== "string") {
      throw new BadRequestException("Optional school details must be text");
    }
    if (input.postalCode !== undefined && (typeof input.postalCode !== "string" || !input.postalCode.trim() || input.postalCode.trim().length > 20)) {
      throw new BadRequestException("Enter a PIN / postal code of up to 20 characters");
    }
    if (input.logoDataUrl !== undefined && input.logoDataUrl !== "") {
      if (typeof input.logoDataUrl !== "string" || input.logoDataUrl.length > 1_000_000) {
        throw new BadRequestException("School logo must be a PNG or JPEG under 750 KB");
      }
      const match = /^data:image\/(png|jpeg);base64,([A-Za-z0-9+/]+={0,2})$/.exec(input.logoDataUrl);
      if (!match) throw new BadRequestException("School logo must be a PNG or JPEG image");
      const imageBytes = Buffer.from(match[2], "base64");
      const isPng = match[1] === "png"
        && imageBytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
      const isJpeg = match[1] === "jpeg"
        && imageBytes[0] === 255
        && imageBytes[1] === 216
        && imageBytes[2] === 255;
      if (!isPng && !isJpeg) throw new BadRequestException("School logo image data is invalid");
    }
    if (input.documentDesigns !== undefined && !isSchoolDocumentDesigns(input.documentDesigns)) {
      throw new BadRequestException("Document design settings are invalid");
    }
  }

  private validateInput(input: SchoolInput) {
    if (!input || typeof input !== "object") throw new BadRequestException("Institution details are required");
    const requiredFields: Array<keyof SchoolInput> = [
      "institutionName", "institutionType", "contactName", "adminEmail", "adminPassword", "email", "phone",
      "addressLine1", "country", "state", "city", "postalCode",
    ];
    for (const field of requiredFields) {
      if (typeof input[field] !== "string" || !input[field].trim()) {
        throw new BadRequestException(`${field} is required`);
      }
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.email)) {
      throw new BadRequestException("Enter a valid contact email address");
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.adminEmail)) {
      throw new BadRequestException("Enter a valid administrator login email");
    }
    if (input.adminEmail.trim().toLowerCase() === this.systemAdminEmail) {
      throw new BadRequestException("Choose a different email from the Nexalys Edu Core system administrator");
    }
    if (input.adminPassword.length < 12 || input.adminPassword.length > 128) {
      throw new BadRequestException("Administrator password must be between 12 and 128 characters");
    }
    if (!(institutionTypes as readonly string[]).includes(input.institutionType)) {
      throw new BadRequestException("Choose a valid institution type");
    }
    for (const field of ["addressLine2", "website"] as const) {
      if (typeof input[field] !== "string") throw new BadRequestException(`${field} must be text`);
    }
  }

  private async writeStore(schools: School[]) {
    const temporaryFile = join(this.dataDirectory, `schools-${randomUUID()}.tmp`);
    await writeFile(temporaryFile, `${JSON.stringify(schools, null, 2)}\n`, { encoding: "utf8", flag: "wx" });
    await rename(temporaryFile, this.dataFile);
  }
}
