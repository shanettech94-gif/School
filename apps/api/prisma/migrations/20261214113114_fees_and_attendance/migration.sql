-- CreateTable
CREATE TABLE "fees" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT,
    "studentId" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "academicYear" TEXT NOT NULL,
    "term" TEXT NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "paidAmount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "dueDate" TEXT NOT NULL,
    "validFrom" TEXT,
    "validTo" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "fees_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fee_payments" (
    "id" TEXT NOT NULL,
    "feeId" TEXT NOT NULL,
    "schoolId" TEXT,
    "amount" DECIMAL(14,2) NOT NULL,
    "paidAt" TEXT NOT NULL,
    "method" TEXT NOT NULL,
    "reference" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "fee_payments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "attendance_records" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "teacherId" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "courseName" TEXT NOT NULL,
    "division" TEXT NOT NULL,
    "date" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "comment" TEXT NOT NULL DEFAULT '',
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "attendance_records_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "fees_schoolId_dueDate_idx" ON "fees"("schoolId", "dueDate");

-- CreateIndex
CREATE INDEX "fees_schoolId_studentId_idx" ON "fees"("schoolId", "studentId");

-- CreateIndex
CREATE INDEX "fees_schoolId_category_studentId_idx" ON "fees"("schoolId", "category", "studentId");

-- CreateIndex
CREATE INDEX "fee_payments_feeId_createdAt_idx" ON "fee_payments"("feeId", "createdAt");

-- CreateIndex
CREATE INDEX "fee_payments_schoolId_paidAt_idx" ON "fee_payments"("schoolId", "paidAt");

-- CreateIndex
CREATE INDEX "attendance_records_schoolId_date_status_idx" ON "attendance_records"("schoolId", "date", "status");

-- CreateIndex
CREATE INDEX "attendance_records_schoolId_studentId_date_idx" ON "attendance_records"("schoolId", "studentId", "date");

-- CreateIndex
CREATE UNIQUE INDEX "attendance_records_schoolId_courseName_division_date_studen_key" ON "attendance_records"("schoolId", "courseName", "division", "date", "studentId");

-- AddForeignKey
ALTER TABLE "fee_payments" ADD CONSTRAINT "fee_payments_feeId_fkey" FOREIGN KEY ("feeId") REFERENCES "fees"("id") ON DELETE CASCADE ON UPDATE CASCADE;
