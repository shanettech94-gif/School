/*
 * One-time import of apps/api/data/fees.json and apps/api/data/attendance.json into PostgreSQL
 * (tables "fees", "fee_payments" and "attendance_records").
 *
 *   npm run db:import-fees-attendance -w apps/api
 *
 * Safe to re-run: records that already exist are skipped. The JSON files are only read, never modified.
 */
const { existsSync, readFileSync } = require("node:fs");
const { join } = require("node:path");
const { PrismaClient, Prisma } = require("@prisma/client");

const BATCH_SIZE = 1000;
const dataDir = join(__dirname, "..", "data");

function readArray(file) {
  const path = join(dataDir, file);
  if (!existsSync(path)) return [];
  const parsed = JSON.parse(readFileSync(path, "utf8"));
  if (!Array.isArray(parsed)) throw new Error(`${path} must contain a JSON array`);
  return parsed;
}

const money = (value) => new Prisma.Decimal(Math.round(Number(value) * 100)).dividedBy(100);
const date = (value, fallback) => {
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? fallback : parsed;
};

async function insertInBatches(model, rows) {
  let inserted = 0;
  for (let start = 0; start < rows.length; start += BATCH_SIZE) {
    inserted += (await model.createMany({ data: rows.slice(start, start + BATCH_SIZE), skipDuplicates: true })).count;
  }
  return inserted;
}

async function main() {
  const fees = readArray("fees.json");
  const attendance = readArray("attendance.json");
  const now = new Date();

  const feeRows = fees.map((fee, index) => {
    for (const key of ["id", "studentId", "category", "description", "academicYear", "term", "dueDate"]) {
      if (typeof fee?.[key] !== "string") throw new Error(`Fee #${index + 1} is missing "${key}"`);
    }
    const paid = (fee.payments ?? []).reduce((sum, payment) => sum + Math.round(Number(payment.amount) * 100), 0);
    return {
      id: fee.id,
      schoolId: typeof fee.schoolId === "string" ? fee.schoolId : null,
      studentId: fee.studentId,
      category: fee.category,
      description: fee.description,
      academicYear: fee.academicYear,
      term: fee.term,
      amount: money(fee.amount),
      paidAmount: new Prisma.Decimal(paid).dividedBy(100),
      dueDate: fee.dueDate,
      validFrom: typeof fee.validFrom === "string" ? fee.validFrom : null,
      validTo: typeof fee.validTo === "string" ? fee.validTo : null,
      createdAt: date(fee.createdAt, now),
      updatedAt: date(fee.updatedAt, now),
    };
  });
  // createdAt one millisecond apart keeps each fee's payments in their original order.
  const paymentRows = fees.flatMap((fee) => (fee.payments ?? []).map((payment, position) => ({
    id: payment.id,
    feeId: fee.id,
    schoolId: typeof fee.schoolId === "string" ? fee.schoolId : null,
    amount: money(payment.amount),
    paidAt: payment.paidAt,
    method: payment.method,
    reference: typeof payment.reference === "string" ? payment.reference : "",
    createdAt: new Date(date(fee.createdAt, now).getTime() + position + 1),
  })));
  const attendanceRows = attendance.map((record) => ({
    id: record.id,
    schoolId: record.schoolId,
    teacherId: record.teacherId,
    studentId: record.studentId,
    courseName: record.courseName,
    division: record.division,
    date: record.date,
    status: record.status,
    comment: typeof record.comment === "string" ? record.comment : "",
    updatedAt: date(record.updatedAt, now),
  }));

  const prisma = new PrismaClient();
  try {
    const insertedFees = await insertInBatches(prisma.fee, feeRows);
    const knownFees = new Set((await prisma.fee.findMany({ where: { id: { in: feeRows.map((fee) => fee.id) } }, select: { id: true } })).map((fee) => fee.id));
    const insertedPayments = await insertInBatches(prisma.feePayment, paymentRows.filter((payment) => knownFees.has(payment.feeId)));
    const insertedAttendance = await insertInBatches(prisma.attendanceRecord, attendanceRows);
    console.log(`Fees: read ${feeRows.length}, inserted ${insertedFees}, skipped ${feeRows.length - insertedFees}.`);
    console.log(`Fee payments: read ${paymentRows.length}, inserted ${insertedPayments}, skipped ${paymentRows.length - insertedPayments}.`);
    console.log(`Attendance: read ${attendanceRows.length}, inserted ${insertedAttendance}, skipped ${attendanceRows.length - insertedAttendance}.`);
    console.log(`Tables now hold ${await prisma.fee.count()} fees, ${await prisma.feePayment.count()} payments, ${await prisma.attendanceRecord.count()} attendance marks.`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
