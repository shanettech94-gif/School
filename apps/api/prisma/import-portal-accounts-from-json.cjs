/*
 * One-time import of apps/api/data/portal-accounts.json into the PostgreSQL
 * "portal_accounts" and "parent_student_links" tables.
 *
 *   npm run db:import-portal-accounts -w apps/api            (uses data/portal-accounts.json)
 *   npm run db:import-portal-accounts -w apps/api -- <file>  (uses another JSON file)
 *
 * Password hashes are copied as they are, so every existing login keeps working.
 * Safe to re-run: accounts that already exist (same id or username) are skipped.
 * The JSON file is only read, never modified or deleted.
 */
const { readFileSync } = require("node:fs");
const { join, resolve } = require("node:path");
const { PrismaClient } = require("@prisma/client");

const BATCH_SIZE = 500;

function toRow(account, index) {
  const required = ["id", "schoolId", "name", "username", "passwordSalt", "passwordHash"];
  for (const key of required) {
    if (typeof account?.[key] !== "string") throw new Error(`Account #${index + 1} is missing "${key}"`);
  }
  if (account.role !== "student" && account.role !== "parent") throw new Error(`Account #${index + 1} has an unknown role`);
  const createdAt = new Date(account.createdAt);
  const lastLoginAt = account.lastLoginAt ? new Date(account.lastLoginAt) : null;
  return {
    id: account.id,
    schoolId: account.schoolId,
    role: account.role,
    name: account.name,
    username: account.username,
    usernameKey: account.username.trim().toLowerCase(),
    studentId: account.role === "student" && typeof account.studentId === "string" ? account.studentId : null,
    guardianPhone: account.role === "parent" && typeof account.guardianPhone === "string" ? account.guardianPhone.replace(/\D/g, "") : null,
    passwordSalt: account.passwordSalt,
    passwordHash: account.passwordHash,
    status: account.status === "Active" ? "Active" : "Inactive",
    mustChangePassword: account.mustChangePassword !== false,
    authVersion: Number.isInteger(account.authVersion) ? account.authVersion : 1,
    createdAt: Number.isNaN(createdAt.getTime()) ? new Date() : createdAt,
    lastLoginAt: lastLoginAt && !Number.isNaN(lastLoginAt.getTime()) ? lastLoginAt : null,
  };
}

async function main() {
  const file = resolve(process.argv[2] ?? join(__dirname, "..", "data", "portal-accounts.json"));
  const parsed = JSON.parse(readFileSync(file, "utf8"));
  const accounts = Array.isArray(parsed?.accounts) ? parsed.accounts : null;
  if (!accounts) throw new Error(`${file} must contain { "accounts": [...] }`);
  const rows = accounts.map(toRow);
  const importedAt = Date.now();
  // linkedAt keeps each parent's children in their original order.
  const links = accounts.flatMap((account) => (account.role === "parent" && Array.isArray(account.linkedStudentIds)
    ? account.linkedStudentIds.filter((id) => typeof id === "string")
      .map((studentId, position) => ({ parentAccountId: account.id, studentId, linkedAt: new Date(importedAt + position) }))
    : []));

  const prisma = new PrismaClient();
  try {
    let insertedAccounts = 0;
    for (let start = 0; start < rows.length; start += BATCH_SIZE) {
      insertedAccounts += (await prisma.portalAccount.createMany({ data: rows.slice(start, start + BATCH_SIZE), skipDuplicates: true })).count;
    }
    const existingParents = new Set((await prisma.portalAccount.findMany({
      where: { id: { in: [...new Set(links.map((link) => link.parentAccountId))] } },
      select: { id: true },
    })).map((parent) => parent.id));
    const validLinks = links.filter((link) => existingParents.has(link.parentAccountId));
    let insertedLinks = 0;
    for (let start = 0; start < validLinks.length; start += BATCH_SIZE) {
      insertedLinks += (await prisma.parentStudentLink.createMany({ data: validLinks.slice(start, start + BATCH_SIZE), skipDuplicates: true })).count;
    }
    console.log(`Read ${rows.length} portal accounts and ${links.length} parent-student links from ${file}`);
    console.log(`Inserted ${insertedAccounts} accounts (skipped ${rows.length - insertedAccounts}) and ${insertedLinks} links (skipped ${links.length - insertedLinks}).`);
    console.log(`Tables now hold ${await prisma.portalAccount.count()} accounts and ${await prisma.parentStudentLink.count()} links.`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
