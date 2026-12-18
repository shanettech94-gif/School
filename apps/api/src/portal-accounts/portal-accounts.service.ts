import { BadRequestException, Inject, Injectable, NotFoundException, UnauthorizedException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { randomBytes, randomUUID, scryptSync, timingSafeEqual } from "node:crypto";
import { AuthService } from "../auth/auth.service";
import { PrismaService } from "../prisma/prisma.service";
import { StudentDetails } from "../students/students.service";

type AccountStatus = "Active" | "Inactive";

type PortalSessionService = Pick<AuthService, "createPortalSession">;

const ACCOUNT_WITH_LINKS = {
  linkedStudents: { orderBy: [{ linkedAt: "asc" }, { studentId: "asc" }] },
} satisfies Prisma.PortalAccountInclude;

type AccountRow = Prisma.PortalAccountGetPayload<{ include: typeof ACCOUNT_WITH_LINKS }>;

/** The account as the admin API returns it: no password hash, salt or guardian phone. */
export type PublicPortalAccount = {
  id: string;
  schoolId: string;
  role: "student" | "parent";
  name: string;
  username: string;
  status: AccountStatus;
  mustChangePassword: boolean;
  authVersion: number;
  createdAt: string;
  lastLoginAt?: string;
  studentId?: string;
  linkedStudentIds?: string[];
};

export type NewStudentPortalCredentials = {
  student: {
    accountId: string;
    name: string;
    username: string;
    temporaryPassword: string;
    status: AccountStatus;
    loginUrl: string;
  };
  parent: {
    accountId: string;
    name: string;
    username: string;
    temporaryPassword?: string;
    status: AccountStatus;
    loginUrl: string;
    linkedExistingAccount: boolean;
  };
};

function normalizePhone(phone: string) {
  return phone.replace(/\D/g, "");
}

function normalizeUsername(username: string) {
  return username.trim().toLowerCase();
}

function isUniqueViolation(error: unknown) {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}

function asStatus(status: string): AccountStatus {
  return status === "Active" ? "Active" : "Inactive";
}

function passwordMatches(password: string, salt: string, hash: string) {
  const candidate = scryptSync(password, Buffer.from(salt, "base64url"), 64);
  const expected = Buffer.from(hash, "base64url");
  return candidate.length === expected.length && timingSafeEqual(candidate, expected);
}

@Injectable()
export class PortalAccountsService {
  constructor(
    @Inject(AuthService) private readonly authService: PortalSessionService,
    private readonly prisma: PrismaService,
  ) {}

  async createForStudent(
    student: Omit<StudentDetails, "photoDataUrl"> & { id: string; schoolId?: string; name: string; admissionNo: string; status: "Active" | "Pending" },
  ): Promise<NewStudentPortalCredentials> {
    if (!student.schoolId) {
      throw new BadRequestException("Student and parent portal accounts require a school administrator account");
    }
    const schoolId = student.schoolId;
    const guardianName = student.portalGuardianName?.trim();
    const guardianPhone = normalizePhone(student.guardianPhone ?? "");
    if (!guardianName) throw new BadRequestException("Enter the primary portal parent or guardian name");
    if (guardianPhone.length < 7 || guardianPhone.length > 15) {
      throw new BadRequestException("Enter a valid primary guardian mobile number");
    }
    const status: AccountStatus = student.status === "Active" ? "Active" : "Inactive";

    // Two admins adding siblings at the same moment can race to create the same parent account;
    // the unique (school, phone) constraint stops the second one, and the retry then links to it.
    for (let attempt = 1; ; attempt++) {
      try {
        return await this.prisma.$transaction(async (tx) => {
          const existingStudentAccount = await tx.portalAccount.findFirst({
            where: { schoolId, role: "student", studentId: student.id },
            select: { id: true },
          });
          if (existingStudentAccount) throw new BadRequestException("A student portal account already exists");

          const studentPassword = this.generatePassword();
          const studentAccount = await tx.portalAccount.create({
            data: {
              id: `PAC-${randomUUID().slice(0, 8).toUpperCase()}`,
              schoolId,
              role: "student",
              studentId: student.id,
              name: student.name,
              ...(await this.uniqueUsername(tx, `s-${schoolId}-${student.admissionNo.replace(/[^a-zA-Z0-9._-]/g, "-")}`)),
              ...this.hashPassword(studentPassword),
              status,
              mustChangePassword: true,
              authVersion: 1,
            },
          });

          let parent = await tx.portalAccount.findFirst({ where: { schoolId, role: "parent", guardianPhone } });
          let parentPassword: string | undefined;
          if (parent) {
            const alreadyLinked = await tx.parentStudentLink.findUnique({
              where: { parentAccountId_studentId: { parentAccountId: parent.id, studentId: student.id } },
            });
            if (alreadyLinked) throw new BadRequestException("This student is already linked to the parent portal account");
            await tx.parentStudentLink.create({ data: { parentAccountId: parent.id, studentId: student.id } });
          } else {
            parentPassword = this.generatePassword();
            parent = await tx.portalAccount.create({
              data: {
                id: `PAR-${randomUUID().slice(0, 8).toUpperCase()}`,
                schoolId,
                role: "parent",
                name: guardianName,
                ...(await this.uniqueUsername(tx, `p-${schoolId}-${randomUUID().slice(0, 8)}`)),
                guardianPhone,
                ...this.hashPassword(parentPassword),
                status,
                mustChangePassword: true,
                authVersion: 1,
                linkedStudents: { create: { studentId: student.id } },
              },
            });
          }

          return {
            student: {
              accountId: studentAccount.id,
              name: studentAccount.name,
              username: studentAccount.username,
              temporaryPassword: studentPassword,
              status: asStatus(studentAccount.status),
              loginUrl: "/student-login",
            },
            parent: {
              accountId: parent.id,
              name: parent.name,
              username: parent.username,
              ...(parentPassword ? { temporaryPassword: parentPassword } : {}),
              status: asStatus(parent.status),
              loginUrl: "/parent-login",
              linkedExistingAccount: !parentPassword,
            },
          };
        });
      } catch (error) {
        if (isUniqueViolation(error) && attempt < 3) continue;
        if (isUniqueViolation(error)) throw new BadRequestException("A portal account already exists for this student");
        throw error;
      }
    }
  }

  async authenticate(username: string, password: string, role: "student" | "parent") {
    if (typeof username !== "string" || typeof password !== "string") {
      throw new UnauthorizedException("Invalid username or password");
    }
    const account = await this.prisma.portalAccount.findUnique({ where: { usernameKey: normalizeUsername(username) } });
    if (!account || account.role !== role || password.length > 128) {
      throw new UnauthorizedException("Invalid username or password");
    }
    if (!passwordMatches(password, account.passwordSalt, account.passwordHash) || account.status !== "Active") {
      throw new UnauthorizedException("Invalid username or password");
    }

    const lastLoginAt = new Date();
    const touched = await this.prisma.portalAccount.updateMany({
      where: { id: account.id, schoolId: account.schoolId, status: "Active" },
      data: { lastLoginAt },
    });
    if (touched.count === 0) throw new UnauthorizedException("Invalid username or password");

    const session = this.authService.createPortalSession({
      email: `${account.username}@portal.invalid`,
      role,
      schoolId: account.schoolId,
      portalAccountId: account.id,
      ...(role === "student" && account.studentId ? { studentId: account.studentId } : {}),
      authVersion: account.authVersion,
    });
    return {
      ...session,
      username: account.username,
      accountName: account.name,
      role,
      mustChangePassword: account.mustChangePassword,
    };
  }

  async findAuthState(schoolId: string, accountId: string) {
    const account = await this.prisma.portalAccount.findFirst({ where: { schoolId, id: accountId }, include: ACCOUNT_WITH_LINKS });
    if (!account) return undefined;
    return {
      role: account.role as "student" | "parent",
      status: asStatus(account.status),
      mustChangePassword: account.mustChangePassword,
      authVersion: account.authVersion,
      ...(account.role === "student" && account.studentId ? { studentId: account.studentId } : {}),
      ...(account.role === "parent" ? { linkedStudentIds: account.linkedStudents.map((link) => link.studentId) } : {}),
    };
  }

  async listForSchool(schoolId?: string): Promise<PublicPortalAccount[]> {
    const accounts = await this.prisma.portalAccount.findMany({
      where: { schoolId },
      include: ACCOUNT_WITH_LINKS,
      orderBy: [{ name: "asc" }, { id: "asc" }],
    });
    return accounts.map((account) => this.toPublicAccount(account));
  }

  /**
   * One page of accounts for the admin list. `matchingStudentIds` (from a student search) also matches accounts
   * linked to those students; `classStudentIds` limits the list to accounts linked to students of one class.
   */
  async findPage(schoolId: string | undefined, query: {
    page: number; pageSize: number; search?: string; matchingStudentIds?: string[]; classStudentIds?: string[];
  }) {
    const linkedTo = (ids: string[]): Prisma.PortalAccountWhereInput[] => [
      { studentId: { in: ids } },
      { linkedStudents: { some: { studentId: { in: ids } } } },
    ];
    const and: Prisma.PortalAccountWhereInput[] = [];
    const search = query.search?.trim().slice(0, 100);
    if (search) {
      and.push({ OR: [
        { name: { contains: search, mode: "insensitive" } },
        { username: { contains: search, mode: "insensitive" } },
        ...linkedTo(query.matchingStudentIds ?? []),
      ] });
    }
    if (query.classStudentIds) and.push({ OR: linkedTo(query.classStudentIds) });
    const where: Prisma.PortalAccountWhereInput = { schoolId, ...(and.length ? { AND: and } : {}) };
    const [total, accounts] = await this.prisma.$transaction([
      this.prisma.portalAccount.count({ where }),
      this.prisma.portalAccount.findMany({
        where,
        include: ACCOUNT_WITH_LINKS,
        orderBy: [{ name: "asc" }, { id: "asc" }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
    ]);
    return { items: accounts.map((account) => this.toPublicAccount(account)), total, page: query.page, pageSize: query.pageSize };
  }

  /** Counts for the admin page cards. */
  async countSummary(schoolId: string | undefined) {
    const [studentAccounts, parentAccounts, activeAccounts] = await Promise.all([
      this.prisma.portalAccount.count({ where: { schoolId, role: "student" } }),
      this.prisma.portalAccount.count({ where: { schoolId, role: "parent" } }),
      this.prisma.portalAccount.count({ where: { schoolId, status: "Active" } }),
    ]);
    return { studentAccounts, parentAccounts, activeAccounts };
  }

  /** IDs of students that already have a student login. */
  async studentIdsWithAccounts(schoolId: string | undefined) {
    const rows = await this.prisma.portalAccount.findMany({ where: { schoolId, role: "student", studentId: { not: null } }, select: { studentId: true } });
    return rows.map((row) => row.studentId!);
  }

  async getParentStudentIds(schoolId: string, parentAccountId: string) {
    const account = await this.prisma.portalAccount.findFirst({
      where: { schoolId, id: parentAccountId, role: "parent" },
      include: ACCOUNT_WITH_LINKS,
    });
    if (!account) throw new UnauthorizedException("Parent portal account is no longer available");
    return account.linkedStudents.map((link) => link.studentId);
  }

  async linkStudentToParent(schoolId: string, parentAccountId: string, studentId: string) {
    const account = await this.prisma.portalAccount.findFirst({ where: { schoolId, id: parentAccountId, role: "parent" }, select: { id: true } });
    if (!account) throw new NotFoundException("Parent portal account not found");
    await this.prisma.parentStudentLink.upsert({
      where: { parentAccountId_studentId: { parentAccountId: account.id, studentId } },
      create: { parentAccountId: account.id, studentId },
      update: {},
    });
    return this.toPublicAccount(await this.prisma.portalAccount.findUniqueOrThrow({ where: { id: account.id }, include: ACCOUNT_WITH_LINKS }));
  }

  /** Called when a student is deleted: deactivates their login and removes them from parent accounts. */
  async unlinkStudent(schoolId: string | undefined, studentId: string) {
    await this.prisma.$transaction(async (tx) => {
      await tx.portalAccount.updateMany({
        where: { schoolId, role: "student", studentId },
        data: { status: "Inactive", authVersion: { increment: 1 } },
      });
      const links = await tx.parentStudentLink.findMany({
        where: { studentId, parent: { schoolId, role: "parent" } },
        select: { parentAccountId: true },
      });
      const parentIds = links.map((link) => link.parentAccountId);
      if (!parentIds.length) return;
      await tx.parentStudentLink.deleteMany({ where: { studentId, parentAccountId: { in: parentIds } } });
      await tx.portalAccount.updateMany({ where: { id: { in: parentIds } }, data: { authVersion: { increment: 1 } } });
      await tx.portalAccount.updateMany({
        where: { id: { in: parentIds }, linkedStudents: { none: {} } },
        data: { status: "Inactive" },
      });
    });
    return { studentId };
  }

  async syncStudentStatus(schoolId: string | undefined, studentId: string, status: AccountStatus) {
    await this.prisma.portalAccount.updateMany({
      where: { schoolId, role: "student", studentId, status: { not: status } },
      data: { status, authVersion: { increment: 1 } },
    });
    return { studentId, status };
  }

  async setStatus(schoolId: string | undefined, accountId: string, status: AccountStatus) {
    const updated = await this.prisma.portalAccount.updateMany({
      where: { schoolId, id: accountId },
      data: { status, authVersion: { increment: 1 } },
    });
    if (updated.count === 0) throw new NotFoundException("Portal account not found");
    return this.toPublicAccount(await this.prisma.portalAccount.findUniqueOrThrow({ where: { id: accountId }, include: ACCOUNT_WITH_LINKS }));
  }

  async resetPassword(schoolId: string | undefined, accountId: string) {
    const temporaryPassword = this.generatePassword();
    const updated = await this.prisma.portalAccount.updateMany({
      where: { schoolId, id: accountId },
      data: { ...this.hashPassword(temporaryPassword), mustChangePassword: true, authVersion: { increment: 1 } },
    });
    if (updated.count === 0) throw new NotFoundException("Portal account not found");
    const account = await this.prisma.portalAccount.findUniqueOrThrow({ where: { id: accountId }, include: ACCOUNT_WITH_LINKS });
    return { account: this.toPublicAccount(account), temporaryPassword };
  }

  async changePassword(
    schoolId: string,
    accountId: string,
    authVersion: number,
    currentPassword: string,
    newPassword: string,
  ) {
    if (typeof currentPassword !== "string" || typeof newPassword !== "string" || newPassword.length < 12 || newPassword.length > 128) {
      throw new BadRequestException("Enter your current password and a new password of 12 to 128 characters");
    }
    const existing = await this.prisma.portalAccount.findFirst({ where: { schoolId, id: accountId } });
    if (!existing) throw new UnauthorizedException("Portal account is no longer available");
    if (existing.status !== "Active" || existing.authVersion !== authVersion) {
      throw new UnauthorizedException("Your portal session has expired");
    }
    if (!passwordMatches(currentPassword, existing.passwordSalt, existing.passwordHash)) {
      throw new UnauthorizedException("Current password is incorrect");
    }
    // Only succeeds if nothing changed the account since it was read (same authVersion, still active).
    const updated = await this.prisma.portalAccount.updateMany({
      where: { id: existing.id, schoolId, authVersion, status: "Active" },
      data: { ...this.hashPassword(newPassword), mustChangePassword: false, authVersion: { increment: 1 } },
    });
    if (updated.count === 0) throw new UnauthorizedException("Your portal session has expired");
    return this.toPublicAccount(await this.prisma.portalAccount.findUniqueOrThrow({ where: { id: existing.id }, include: ACCOUNT_WITH_LINKS }));
  }

  private async uniqueUsername(tx: Prisma.TransactionClient, preferred: string) {
    const base = preferred.toLowerCase().slice(0, 90);
    let username = base;
    for (let suffix = 2; await tx.portalAccount.findUnique({ where: { usernameKey: username }, select: { id: true } }); suffix++) {
      username = `${base.slice(0, 80)}-${suffix}`;
    }
    return { username, usernameKey: normalizeUsername(username) };
  }

  private generatePassword() {
    return randomBytes(15).toString("base64url");
  }

  private hashPassword(password: string) {
    const salt = randomBytes(16);
    return {
      passwordSalt: salt.toString("base64url"),
      passwordHash: scryptSync(password, salt, 64).toString("base64url"),
    };
  }

  private toPublicAccount(account: AccountRow): PublicPortalAccount {
    const role = account.role === "parent" ? "parent" : "student";
    return {
      id: account.id,
      schoolId: account.schoolId,
      role,
      name: account.name,
      username: account.username,
      status: asStatus(account.status),
      mustChangePassword: account.mustChangePassword,
      authVersion: account.authVersion,
      createdAt: account.createdAt.toISOString(),
      ...(account.lastLoginAt ? { lastLoginAt: account.lastLoginAt.toISOString() } : {}),
      ...(role === "student" && account.studentId ? { studentId: account.studentId } : {}),
      ...(role === "parent" ? { linkedStudentIds: account.linkedStudents.map((link) => link.studentId) } : {}),
    };
  }
}
