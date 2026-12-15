-- CreateIndex
CREATE INDEX "students_schoolId_course_division_name_idx" ON "students"("schoolId", "course", "division", "name");
