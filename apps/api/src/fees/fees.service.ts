import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { PrismaService } from "../prisma/prisma.service";
import { StudentsService } from "../students/students.service";

export type FeeCategory = "Tuition" | "Admission" | "Transport" | "Examination" | "Library" | "Other";
export type PaymentMethod = "Cash" | "Bank transfer" | "Card" | "Online" | "Cheque";

export type CreateFeeInput = {
  studentId: string;
  category: FeeCategory;
  description: string;
  academicYear: string;
  term: string;
  amount: number;
  dueDate: string;
  validFrom?: string;
  validTo?: string;
};

export type RecordFeePaymentInput = {
  amount: number;
  paidAt: string;
  method: PaymentMethod;
  reference?: string;
};

type FeePayment = RecordFeePaymentInput & {
  id: string;
  reference: string;
};

/** A fee as the API returns it (same shape as when fees were stored in fees.json). */
export type FeeRecord = CreateFeeInput & {
  id: string;
  schoolId?: string;
  payments: FeePayment[];
  createdAt: string;
  updatedAt: string;
};

export type TransportFeeWindow = { validFrom: string; validTo: string };

const feeCategories: FeeCategory[] = ["Tuition", "Admission", "Transport", "Examination", "Library", "Other"];
const paymentMethods: PaymentMethod[] = ["Cash", "Bank transfer", "Card", "Online", "Cheque"];

const WITH_PAYMENTS = {
  payments: { orderBy: [{ createdAt: "asc" }, { id: "asc" }] },
} satisfies Prisma.FeeInclude;

type FeeRow = Prisma.FeeGetPayload<{ include: typeof WITH_PAYMENTS }>;

function toFeeRecord(row: FeeRow): FeeRecord {
  return {
    id: row.id,
    ...(row.schoolId === null ? {} : { schoolId: row.schoolId }),
    studentId: row.studentId,
    category: row.category as FeeCategory,
    description: row.description,
    academicYear: row.academicYear,
    term: row.term,
    amount: row.amount.toNumber(),
    dueDate: row.dueDate,
    ...(row.validFrom ? { validFrom: row.validFrom } : {}),
    ...(row.validTo ? { validTo: row.validTo } : {}),
    payments: row.payments.map((payment) => ({
      id: payment.id,
      amount: payment.amount.toNumber(),
      paidAt: payment.paidAt,
      method: payment.method as PaymentMethod,
      reference: payment.reference,
    })),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

/** The latest-ending paid transport fee window that covers `date`, if any. */
export function pickTransportFeeValidity(windows: TransportFeeWindow[] | undefined, date: string): TransportFeeWindow | undefined {
  return (windows ?? [])
    .filter((window) => date >= window.validFrom && date <= window.validTo)
    .sort((left, right) => right.validTo.localeCompare(left.validTo))[0];
}

@Injectable()
export class FeesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly studentsService: StudentsService,
  ) {}

  async findAll(schoolId?: string) {
    const rows = await this.prisma.fee.findMany({
      where: { schoolId: schoolId ?? null },
      include: WITH_PAYMENTS,
      orderBy: [{ dueDate: "asc" }, { createdAt: "desc" }, { id: "asc" }],
    });
    return this.withStudentsAndBalances(rows, schoolId);
  }

  /** Fees of one student (parent/student portal). */
  async findForStudent(studentId: string, schoolId?: string) {
    const rows = await this.prisma.fee.findMany({
      where: { schoolId: schoolId ?? null, studentId },
      include: WITH_PAYMENTS,
      orderBy: [{ dueDate: "asc" }, { createdAt: "desc" }, { id: "asc" }],
    });
    return this.withStudentsAndBalances(rows, schoolId);
  }

  /** Totals for the admin dashboard, computed in the database instead of loading every fee. */
  async getDashboardSummary(schoolId: string | undefined, period: { month: string; fromDate: string; toDate: string; recentLimit: number }) {
    const [collected, recent] = await Promise.all([
      this.prisma.feePayment.aggregate({
        where: { schoolId: schoolId ?? null, paidAt: { startsWith: period.month } },
        _sum: { amount: true },
      }),
      this.prisma.feePayment.findMany({
        where: { schoolId: schoolId ?? null, paidAt: { gte: period.fromDate, lte: period.toDate } },
        select: { amount: true, paidAt: true, fee: { select: { studentId: true } } },
        orderBy: [{ paidAt: "desc" }, { createdAt: "desc" }],
        take: period.recentLimit,
      }),
    ]);
    const names = new Map((await this.studentsService.findSummariesByIds([...new Set(recent.map((payment) => payment.fee.studentId))], schoolId))
      .map((student) => [student.id, student.name]));
    return {
      collected: collected._sum.amount?.toNumber() ?? 0,
      recentPayments: recent.map((payment) => ({
        amount: payment.amount.toNumber(),
        paidAt: payment.paidAt,
        studentName: names.get(payment.fee.studentId) ?? null,
      })),
    };
  }

  async getPaidTransportFeeValidity(studentId: string, date: string, schoolId?: string) {
    const windows = await this.getPaidTransportFeeWindows([studentId], schoolId);
    return pickTransportFeeValidity(windows.get(studentId), date);
  }

  /** Fully paid transport fee periods for many students in one query (transport page). */
  async getPaidTransportFeeWindows(studentIds: string[], schoolId?: string): Promise<Map<string, TransportFeeWindow[]>> {
    const windows = new Map<string, TransportFeeWindow[]>();
    if (!studentIds.length) return windows;
    const rows = await this.prisma.fee.findMany({
      where: {
        schoolId: schoolId ?? null,
        studentId: { in: [...new Set(studentIds)] },
        category: "Transport",
        validFrom: { not: null },
        validTo: { not: null },
        paidAmount: { gte: this.prisma.fee.fields.amount },
      },
      select: { studentId: true, validFrom: true, validTo: true },
    });
    for (const row of rows) {
      if (!row.validFrom || !row.validTo) continue;
      const list = windows.get(row.studentId) ?? [];
      list.push({ validFrom: row.validFrom, validTo: row.validTo });
      windows.set(row.studentId, list);
    }
    return windows;
  }

  async create(input: CreateFeeInput, schoolId?: string): Promise<FeeRecord> {
    this.validateFee(input);
    if (!(await this.studentsService.exists(input.studentId, schoolId))) {
      throw new BadRequestException("Select a student from your school");
    }
    const row = await this.prisma.fee.create({
      data: {
        id: `FEE-${randomUUID().slice(0, 8).toUpperCase()}`,
        schoolId: schoolId ?? null,
        studentId: input.studentId,
        category: input.category,
        description: input.description.trim(),
        academicYear: input.academicYear.trim(),
        term: input.term.trim(),
        amount: this.toDecimal(input.amount),
        dueDate: input.dueDate,
        validFrom: input.category === "Transport" ? input.validFrom : null,
        validTo: input.category === "Transport" ? input.validTo : null,
      },
      include: WITH_PAYMENTS,
    });
    return toFeeRecord(row);
  }

  async recordPayment(id: string, input: RecordFeePaymentInput, schoolId?: string): Promise<FeeRecord> {
    this.validatePayment(input);
    return this.prisma.$transaction(async (tx) => {
      // Lock the fee row so two simultaneous payments cannot both pass the balance check.
      const locked = await tx.$queryRaw<Array<{ amount: Prisma.Decimal; paidAmount: Prisma.Decimal }>>`
        SELECT "amount", "paidAmount" FROM "fees"
        WHERE "id" = ${id} AND "schoolId" IS NOT DISTINCT FROM ${schoolId ?? null}
        FOR UPDATE`;
      if (!locked.length) throw new NotFoundException("Fee invoice not found");
      const remainingCents = this.toCents(new Prisma.Decimal(locked[0].amount).toNumber())
        - this.toCents(new Prisma.Decimal(locked[0].paidAmount).toNumber());
      if (this.toCents(input.amount) > remainingCents) {
        throw new BadRequestException("Payment cannot exceed the remaining balance");
      }
      const amount = this.toDecimal(input.amount);
      await tx.feePayment.create({
        data: {
          id: randomUUID(),
          feeId: id,
          schoolId: schoolId ?? null,
          amount,
          paidAt: input.paidAt,
          method: input.method,
          reference: input.reference?.trim() ?? "",
        },
      });
      const updated = await tx.fee.update({
        where: { id },
        data: { paidAmount: { increment: amount } },
        include: WITH_PAYMENTS,
      });
      return toFeeRecord(updated);
    });
  }

  private async withStudentsAndBalances(rows: FeeRow[], schoolId?: string) {
    const students = new Map((await this.studentsService.findSummariesByIds([...new Set(rows.map((row) => row.studentId))], schoolId))
      .map((student) => [student.id, student]));
    return rows.map((row) => {
      const fee = toFeeRecord(row);
      const student = students.get(fee.studentId);
      const paidAmount = this.toCents(row.paidAmount.toNumber()) / 100;
      const balance = Math.max(0, (this.toCents(fee.amount) - this.toCents(paidAmount)) / 100);
      return {
        ...fee,
        paidAmount,
        balance,
        status: balance === 0 ? "Paid" : paidAmount > 0 ? "Partial" : "Unpaid",
        student: student
          ? { id: student.id, name: student.name, admissionNo: student.admissionNo, course: student.course, division: student.division }
          : null,
      };
    });
  }

  private validateFee(input: CreateFeeInput) {
    if (!input || typeof input !== "object" || Array.isArray(input)) {
      throw new BadRequestException("Fee details are required");
    }
    if (typeof input.studentId !== "string" || !input.studentId.trim()) throw new BadRequestException("Select a student");
    if (!feeCategories.includes(input.category)) throw new BadRequestException("Select a valid fee category");
    this.requireText(input.description, "Fee description", 160);
    this.requireText(input.academicYear, "Academic year", 20);
    this.requireText(input.term, "Term", 40);
    this.validateAmount(input.amount);
    this.validateDate(input.dueDate, "Enter a valid due date");
    if (input.category === "Transport") {
      this.validateDate(input.validFrom, "Enter a valid transportation valid-from date");
      this.validateDate(input.validTo, "Enter a valid transportation valid-to date");
      if (typeof input.validFrom !== "string" || typeof input.validTo !== "string") {
        throw new BadRequestException("Transportation validity dates are required");
      }
      if (input.validFrom > input.validTo) {
        throw new BadRequestException("Transportation valid-to date must be on or after the valid-from date");
      }
    }
  }

  private validatePayment(input: RecordFeePaymentInput) {
    if (!input || typeof input !== "object" || Array.isArray(input)) {
      throw new BadRequestException("Payment details are required");
    }
    this.validateAmount(input.amount);
    this.validateDate(input.paidAt, "Enter a valid payment date");
    // One day of leeway so a school ahead of the server's time zone can still record today's payment.
    const latestAllowed = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    if (input.paidAt > latestAllowed) throw new BadRequestException("Payment date cannot be in the future");
    if (!paymentMethods.includes(input.method)) throw new BadRequestException("Select a valid payment method");
    if (input.reference !== undefined && (typeof input.reference !== "string" || input.reference.trim().length > 80)) {
      throw new BadRequestException("Payment reference must be 80 characters or fewer");
    }
  }

  private requireText(value: unknown, label: string, maxLength: number) {
    if (typeof value !== "string" || !value.trim()) throw new BadRequestException(`${label} is required`);
    if (value.trim().length > maxLength) throw new BadRequestException(`${label} must be ${maxLength} characters or fewer`);
  }

  private validateAmount(amount: unknown) {
    if (typeof amount !== "number" || !Number.isFinite(amount) || amount <= 0 || amount > 100_000_000) {
      throw new BadRequestException("Enter an amount greater than zero and no more than 100,000,000");
    }
    if (Math.abs(amount * 100 - Math.round(amount * 100)) > 0.000001) {
      throw new BadRequestException("Amounts can have no more than two decimal places");
    }
  }

  private validateDate(date: unknown, message: string) {
    if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new BadRequestException(message);
    const parsedDate = new Date(`${date}T00:00:00Z`);
    if (Number.isNaN(parsedDate.getTime()) || parsedDate.toISOString().slice(0, 10) !== date) {
      throw new BadRequestException(message);
    }
  }

  private toCents(amount: number) {
    return Math.round(amount * 100);
  }

  private toDecimal(amount: number) {
    return new Prisma.Decimal(this.toCents(amount)).dividedBy(100);
  }
}
