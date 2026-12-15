/*
 * One-time import of apps/api/data/students.json into the PostgreSQL "students" table.
 *
 *   npm run db:import-students -w apps/api            (uses data/students.json)
 *   npm run db:import-students -w apps/api -- <file>  (uses another JSON file)
 *
 * Safe to re-run: students whose id (or school + admission number) already exist are skipped.
 * The JSON file is only read, never modified or deleted.
 */
const { readFileSync } = require("node:fs");
const { join, resolve } = require("node:path");
const { PrismaClient } = require("@prisma/client");

const STRING_FIELDS = [
  "firstName", "middleName", "lastName", "dateOfBirth", "motherName", "fatherName",
  "portalGuardianName", "guardianPhone", "guardianName", "addressLine1", "addressLine2",
  "country", "state", "city", "pinCode", "course", "division", "lastCompletedCourse",
  "lastSchoolName", "lastSchoolAddress", "syllabus", "phone", "emergencyPhone",
  "bloodGroup", "disabilityDetails", "photoDataUrl",
];
const BATCH_SIZE = 500;

function toRow(student, index, importedAt) {
  if (!student || typeof student.id !== "string" || typeof student.name !== "string" || typeof student.admissionNo !== "string") {
    throw new Error(`Record #${index + 1} is missing id, name or admissionNo`);
  }
  const row = {
    id: student.id,
    schoolId: typeof student.schoolId === "string" ? student.schoolId : null,
    name: student.name.trim(),
    admissionNo: student.admissionNo.trim(),
    admissionNoKey: student.admissionNo.trim().toLowerCase(),
    status: student.status === "Pending" ? "Pending" : "Active",
    guardianIsOther: student.guardianIsOther === true,
    hasDisability: student.hasDisability === true,
    // The JSON list is newest-first; keep that order by spacing createdAt one millisecond apart.
    createdAt: new Date(importedAt - index),
  };
  for (const field of STRING_FIELDS) row[field] = typeof student[field] === "string" ? student[field] : "";
  const updated = typeof student.updated === "string" ? new Date(student.updated) : null;
  row.updatedAt = updated && !Number.isNaN(updated.getTime()) ? updated : new Date(importedAt);
  return row;
}

async function main() {
  const file = resolve(process.argv[2] ?? join(__dirname, "..", "data", "students.json"));
  const parsed = JSON.parse(readFileSync(file, "utf8"));
  if (!Array.isArray(parsed)) throw new Error(`${file} must contain a JSON array of students`);
  const importedAt = Date.now();
  const rows = parsed.map((student, index) => toRow(student, index, importedAt));

  const prisma = new PrismaClient();
  try {
    let inserted = 0;
    for (let start = 0; start < rows.length; start += BATCH_SIZE) {
      const result = await prisma.student.createMany({ data: rows.slice(start, start + BATCH_SIZE), skipDuplicates: true });
      inserted += result.count;
    }
    const total = await prisma.student.count();
    console.log(`Read ${rows.length} students from ${file}`);
    console.log(`Inserted ${inserted}, skipped ${rows.length - inserted} already present. Table now has ${total} students.`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
