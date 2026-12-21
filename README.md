# EduCore School ERP

Enterprise school ERP monorepo with a Next.js administrator dashboard and NestJS API.

## Run locally

```powers
npm install
npm run dev
```

- Web application: http://localhost:5006
- API: http://localhost:3008/api
- Swagger documentation: http://localhost:3008/docs

## Admin sign-in

The local admin account is configured in `apps/api/.env`. The API compares the password against a scrypt hash and issues an expiring signed token. Never commit `.env`; use `.env.example` to configure another environment. This starter provides one administrator account and does not include password recovery or account management.

## Database

Students, student/parent portal logins, fees and attendance are stored in PostgreSQL (tables `students`, `portal_accounts`, `parent_student_links`, `fees`, `fee_payments`, `attendance_records`; schema in `apps/api/prisma/schema.prisma`). The other modules (schools, teachers, courses, academics, library, transport, inventory) still use the JSON files in `apps/api/data/`.

The quickest setup is the Docker database in `docker-compose.yml` (PostgreSQL on `localhost:5433`, plus the Adminer viewer on http://localhost:8081):

```powers
docker compose up -d
```

1. Add `DATABASE_URL` to `apps/api/.env` (see `.env.example`). For the Docker database:
   `DATABASE_URL="postgresql://school_erp:school_erp_dev@localhost:5433/school_erp?schema=public"`
2. Create the tables and the Prisma client:

```powers
npm run db:migrate -w apps/api
npm run prisma:generate -w apps/api
```

3. One time only, copy existing data from the old JSON files into the database. The files are only read, re-running skips records that already exist, and portal passwords keep working because their hashes are copied as they are:

```powers
npm run db:import-students -w apps/api
npm run db:import-portal-accounts -w apps/api
npm run db:import-fees-attendance -w apps/api
```

The database tests (portal accounts, fees, attendance) run in throwaway `jest_*` schemas, so development data is not touched, and are skipped when no `DATABASE_URL` is configured.

After a schema change, create a new migration with `npm run db:migrate:dev -w apps/api -- --name <change>`.

## Student records

Student records live in the PostgreSQL `students` table and are scoped to the signed-in school. Admission numbers are unique per school (case-insensitive). Adding a student also creates their student and parent portal logins in `portal_accounts`; siblings with the same guardian mobile number share one parent account. Back up the database (e.g. `docker exec school-erp-postgres pg_dump -U school_erp school_erp > backup.sql`) rather than the old `students.json` / `portal-accounts.json`, which are no longer read or written after the import. The old JSON files are kept in `apps/api/data/backups/legacy-json/`; pass a file path to the import scripts to re-import from there (e.g. `npm run db:import-students -w apps/api -- data/backups/legacy-json/students.json`).

Student photos are resized in the browser before upload to passport size (fits within 360×450, JPEG, typically 20–60 KB) and stored with the student record. The API rejects new photos larger than 300 KB.

School registration submissions are stored separately in `apps/api/data/schools.json`. School admin passwords are stored as scrypt hashes, not plaintext. Each school admin's student records are scoped to that school.

## Fees

Fee invoices and their payments are stored in the `fees` and `fee_payments` tables, with amounts as exact decimals. Recording a payment locks the invoice row, so simultaneous payments can never exceed the balance. Transport fees carry a validity period; a fully paid transport fee covering today is required before a student can be assigned to a transport route.

## Academic planning

The Academics page manages academic years and terms, class subjects, weekly timetable entries, and exam schedules. Records are stored in `apps/api/data/academics.json` and scoped to the signed-in school. Timetable and exam entries reference their academic year, class, division, and subject; overlapping class or teacher timetable slots are rejected.

Courses/classes and their divisions are managed on the Courses page and stored in `apps/api/data/courses.json`. Academic subjects, timetables, and exams use these class and division names.

## Class attendance

Teachers assigned as class teachers sign in at `/dashboard/attendance` with their employee ID and password. Their account must have an assigned class and division; the page only loads active students in that exact school, class, and division. The attendance grid displays each student's name and selectable Present, Absent, Sick Leave, and Leave cells for the selected date. Teachers can add an optional comment for Sick Leave or Leave and save the complete class register. Attendance is stored in the PostgreSQL `attendance_records` table and scoped by school, class, division, and date; saving a class register for a date replaces that register in one transaction. The admin dashboard's attendance charts and totals are counted by the database.
