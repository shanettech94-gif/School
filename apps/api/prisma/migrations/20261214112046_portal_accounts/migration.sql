-- CreateTable
CREATE TABLE "portal_accounts" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "username" TEXT NOT NULL,
    "usernameKey" TEXT NOT NULL,
    "studentId" TEXT,
    "guardianPhone" TEXT,
    "passwordSalt" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "mustChangePassword" BOOLEAN NOT NULL DEFAULT true,
    "authVersion" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastLoginAt" TIMESTAMP(3),

    CONSTRAINT "portal_accounts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "parent_student_links" (
    "parentAccountId" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "linkedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "parent_student_links_pkey" PRIMARY KEY ("parentAccountId","studentId")
);

-- CreateIndex
CREATE UNIQUE INDEX "portal_accounts_usernameKey_key" ON "portal_accounts"("usernameKey");

-- CreateIndex
CREATE INDEX "portal_accounts_schoolId_name_idx" ON "portal_accounts"("schoolId", "name");

-- CreateIndex
CREATE UNIQUE INDEX "portal_accounts_schoolId_studentId_key" ON "portal_accounts"("schoolId", "studentId");

-- CreateIndex
CREATE UNIQUE INDEX "portal_accounts_schoolId_guardianPhone_key" ON "portal_accounts"("schoolId", "guardianPhone");

-- CreateIndex
CREATE INDEX "parent_student_links_studentId_idx" ON "parent_student_links"("studentId");

-- AddForeignKey
ALTER TABLE "parent_student_links" ADD CONSTRAINT "parent_student_links_parentAccountId_fkey" FOREIGN KEY ("parentAccountId") REFERENCES "portal_accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;
