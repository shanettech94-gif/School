import { BadRequestException, Injectable, NotFoundException, OnModuleInit } from "@nestjs/common";
import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { plural } from "../common/record-links";
import { StudentsService } from "../students/students.service";

export type LibraryBookInput = {
  title: string;
  author: string;
  isbn: string;
  category: string;
  publisher: string;
  publishedYear: string;
  shelfLocation: string;
  totalCopies: number;
};

export type IssueLibraryBookInput = {
  bookId: string;
  studentId: string;
  dueDate: string;
};

type LibraryBook = LibraryBookInput & {
  id: string;
  schoolId?: string;
  createdAt: string;
  updatedAt: string;
};

type LibraryLoan = IssueLibraryBookInput & {
  id: string;
  schoolId?: string;
  bookTitle: string;
  studentName: string;
  admissionNo: string;
  course: string;
  division: string;
  issuedAt: string;
  returnedAt: string | null;
};

type LibraryStore = {
  books: LibraryBook[];
  loans: LibraryLoan[];
};

const emptyStore = (): LibraryStore => ({ books: [], loans: [] });

function isLibraryBook(value: unknown): value is LibraryBook {
  if (!value || typeof value !== "object") return false;
  const book = value as Record<string, unknown>;
  return typeof book.id === "string"
    && typeof book.title === "string"
    && typeof book.author === "string"
    && typeof book.isbn === "string"
    && typeof book.category === "string"
    && typeof book.publisher === "string"
    && typeof book.publishedYear === "string"
    && typeof book.shelfLocation === "string"
    && typeof book.totalCopies === "number"
    && Number.isInteger(book.totalCopies)
    && typeof book.createdAt === "string"
    && typeof book.updatedAt === "string"
    && (book.schoolId === undefined || typeof book.schoolId === "string");
}

function isLibraryLoan(value: unknown): value is LibraryLoan {
  if (!value || typeof value !== "object") return false;
  const loan = value as Record<string, unknown>;
  return typeof loan.id === "string"
    && typeof loan.bookId === "string"
    && typeof loan.bookTitle === "string"
    && typeof loan.studentId === "string"
    && typeof loan.studentName === "string"
    && typeof loan.admissionNo === "string"
    && typeof loan.course === "string"
    && typeof loan.division === "string"
    && typeof loan.dueDate === "string"
    && typeof loan.issuedAt === "string"
    && (loan.returnedAt === null || typeof loan.returnedAt === "string")
    && (loan.schoolId === undefined || typeof loan.schoolId === "string");
}

function normalizedIsbn(value: string) {
  return value.trim().toUpperCase().replace(/[\s-]/g, "");
}

@Injectable()
export class LibraryService implements OnModuleInit {
  private readonly dataDirectory = join(__dirname, "..", "..", "data");
  private readonly dataFile = join(this.dataDirectory, "library.json");
  private store = emptyStore();
  private mutationQueue: Promise<void> = Promise.resolve();

  constructor(private readonly studentsService: StudentsService) {}

  async onModuleInit() {
    this.studentsService.links.register({
      describe: (count) => plural(count, "library loan"),
      count: ({ schoolId, studentId }) => this.store.loans.filter((loan) => loan.schoolId === schoolId && loan.studentId === studentId).length,
    });
    await mkdir(this.dataDirectory, { recursive: true });
    try {
      const contents = await readFile(this.dataFile, "utf8");
      const parsed: unknown = JSON.parse(contents);
      if (!parsed || typeof parsed !== "object" || !("books" in parsed) || !("loans" in parsed)) {
        throw new Error(`Library data file has an invalid format: ${this.dataFile}`);
      }
      const library = parsed as Record<string, unknown>;
      if (!Array.isArray(library.books) || !library.books.every(isLibraryBook)
        || !Array.isArray(library.loans) || !library.loans.every(isLibraryLoan)) {
        throw new Error(`Library data file has an invalid format: ${this.dataFile}`);
      }
      this.store = { books: library.books, loans: library.loans };
    } catch (error) {
      if (error instanceof Error && "code" in error && error.code === "ENOENT") {
        this.store = emptyStore();
        await this.writeStore(this.store);
        return;
      }
      throw error;
    }
  }

  findAll(schoolId?: string) {
    const books = this.store.books.filter((book) => book.schoolId === schoolId);
    const loans = this.store.loans
      .filter((loan) => loan.schoolId === schoolId)
      .sort((left, right) => right.issuedAt.localeCompare(left.issuedAt));
    const issuedCounts = new Map<string, number>();
    for (const loan of loans) {
      if (!loan.returnedAt) issuedCounts.set(loan.bookId, (issuedCounts.get(loan.bookId) ?? 0) + 1);
    }
    return {
      books: books.map((book) => {
        const issuedCopies = issuedCounts.get(book.id) ?? 0;
        return { ...book, issuedCopies, availableCopies: Math.max(0, book.totalCopies - issuedCopies) };
      }),
      loans,
    };
  }

  async createBook(input: LibraryBookInput, schoolId?: string) {
    this.validateBook(input);
    return this.mutate((current) => {
      this.ensureUniqueIsbn(current.books, input.isbn, schoolId);
      const timestamp = new Date().toISOString();
      const book: LibraryBook = {
        id: `BK-${randomUUID().slice(0, 8).toUpperCase()}`,
        schoolId,
        title: input.title.trim(),
        author: input.author.trim(),
        isbn: input.isbn.trim(),
        category: input.category.trim(),
        publisher: input.publisher.trim(),
        publishedYear: input.publishedYear.trim(),
        shelfLocation: input.shelfLocation.trim(),
        totalCopies: input.totalCopies,
        createdAt: timestamp,
        updatedAt: timestamp,
      };
      return { next: { ...current, books: [book, ...current.books] }, result: book };
    });
  }

  async updateBook(id: string, input: LibraryBookInput, schoolId?: string) {
    this.validateBook(input);
    return this.mutate((current) => {
      const index = current.books.findIndex((book) => book.id === id && book.schoolId === schoolId);
      if (index < 0) throw new NotFoundException("Book not found");
      this.ensureUniqueIsbn(current.books, input.isbn, schoolId, id);
      const issuedCopies = current.loans.filter((loan) => loan.schoolId === schoolId && loan.bookId === id && !loan.returnedAt).length;
      if (input.totalCopies < issuedCopies) {
        throw new BadRequestException(`Total copies cannot be less than the ${issuedCopies} copies currently issued`);
      }
      const book: LibraryBook = {
        ...current.books[index],
        title: input.title.trim(),
        author: input.author.trim(),
        isbn: input.isbn.trim(),
        category: input.category.trim(),
        publisher: input.publisher.trim(),
        publishedYear: input.publishedYear.trim(),
        shelfLocation: input.shelfLocation.trim(),
        totalCopies: input.totalCopies,
        updatedAt: new Date().toISOString(),
      };
      const books = [...current.books];
      books[index] = book;
      return { next: { ...current, books }, result: book };
    });
  }

  async removeBook(id: string, schoolId?: string) {
    return this.mutate((current) => {
      const book = current.books.find((item) => item.id === id && item.schoolId === schoolId);
      if (!book) throw new NotFoundException("Book not found");
      if (current.loans.some((loan) => loan.schoolId === schoolId && loan.bookId === id && !loan.returnedAt)) {
        throw new BadRequestException("Return all issued copies before removing this book");
      }
      return {
        next: { ...current, books: current.books.filter((item) => item.id !== id || item.schoolId !== schoolId) },
        result: { id },
      };
    });
  }

  async issueBook(input: IssueLibraryBookInput, schoolId?: string) {
    this.validateIssue(input);
    const student = await this.studentsService.findActiveById(input.studentId, schoolId);
    if (!student) throw new BadRequestException("Select an active student from your school");
    return this.mutate((current) => {
      const book = current.books.find((item) => item.id === input.bookId && item.schoolId === schoolId);
      if (!book) throw new BadRequestException("Select a book from your school");
      const issuedCopies = current.loans.filter((loan) => loan.schoolId === schoolId && loan.bookId === book.id && !loan.returnedAt).length;
      if (issuedCopies >= book.totalCopies) throw new BadRequestException("No copies of this book are currently available");
      const loan: LibraryLoan = {
        id: `LON-${randomUUID().slice(0, 8).toUpperCase()}`,
        schoolId,
        bookId: book.id,
        bookTitle: book.title,
        studentId: student.id,
        studentName: student.name,
        admissionNo: student.admissionNo,
        course: student.course,
        division: student.division,
        dueDate: input.dueDate,
        issuedAt: new Date().toISOString(),
        returnedAt: null,
      };
      return { next: { ...current, loans: [loan, ...current.loans] }, result: loan };
    });
  }

  async returnBook(id: string, schoolId?: string) {
    return this.mutate((current) => {
      const index = current.loans.findIndex((loan) => loan.id === id && loan.schoolId === schoolId);
      if (index < 0) throw new NotFoundException("Library loan not found");
      if (current.loans[index].returnedAt) throw new BadRequestException("This book has already been returned");
      const loan = { ...current.loans[index], returnedAt: new Date().toISOString() };
      const loans = [...current.loans];
      loans[index] = loan;
      return { next: { ...current, loans }, result: loan };
    });
  }

  private validateBook(input: LibraryBookInput) {
    if (!input || typeof input !== "object" || Array.isArray(input)) throw new BadRequestException("Book details are required");
    this.requireText(input.title, "Book title", 180);
    this.requireText(input.author, "Author", 120);
    this.requireText(input.category, "Category", 80);
    this.requireOptionalText(input.isbn, "ISBN", 40);
    this.requireOptionalText(input.publisher, "Publisher", 120);
    this.requireOptionalText(input.shelfLocation, "Shelf location", 80);
    if (typeof input.publishedYear !== "string"
      || (input.publishedYear !== "" && !/^\d{4}$/.test(input.publishedYear))) {
      throw new BadRequestException("Publication year must be a four-digit year");
    }
    if (input.publishedYear && Number(input.publishedYear) < 1000) {
      throw new BadRequestException("Enter a valid publication year");
    }
    if (typeof input.totalCopies !== "number" || !Number.isInteger(input.totalCopies) || input.totalCopies < 1 || input.totalCopies > 100_000) {
      throw new BadRequestException("Total copies must be a whole number between 1 and 100,000");
    }
  }

  private validateIssue(input: IssueLibraryBookInput) {
    if (!input || typeof input !== "object" || Array.isArray(input)) throw new BadRequestException("Checkout details are required");
    if (typeof input.bookId !== "string" || !input.bookId.trim()) throw new BadRequestException("Select a book");
    if (typeof input.studentId !== "string" || !input.studentId.trim()) throw new BadRequestException("Select a student");
    if (!this.isValidDate(input.dueDate)) throw new BadRequestException("Enter a valid due date");
    if (input.dueDate < new Date().toISOString().slice(0, 10)) throw new BadRequestException("Due date cannot be in the past");
  }

  private requireText(value: unknown, label: string, maxLength: number) {
    if (typeof value !== "string" || !value.trim()) throw new BadRequestException(`${label} is required`);
    if (value.trim().length > maxLength) throw new BadRequestException(`${label} must be ${maxLength} characters or fewer`);
  }

  private requireOptionalText(value: unknown, label: string, maxLength: number) {
    if (typeof value !== "string" || value.trim().length > maxLength) {
      throw new BadRequestException(`${label} must be ${maxLength} characters or fewer`);
    }
  }

  private isValidDate(value: unknown): value is string {
    if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const parsedDate = new Date(`${value}T00:00:00Z`);
    return !Number.isNaN(parsedDate.getTime()) && parsedDate.toISOString().slice(0, 10) === value;
  }

  private ensureUniqueIsbn(books: LibraryBook[], isbn: string, schoolId?: string, exceptId?: string) {
    const normalized = normalizedIsbn(isbn);
    if (normalized && books.some((book) => book.schoolId === schoolId && book.id !== exceptId && normalizedIsbn(book.isbn) === normalized)) {
      throw new BadRequestException("A book with this ISBN already exists in your library");
    }
  }

  private async mutate<T>(change: (current: LibraryStore) => { next: LibraryStore; result: T }): Promise<T> {
    let result!: T;
    const operation = this.mutationQueue.then(async () => {
      const { next, result: value } = change(this.store);
      await this.writeStore(next);
      this.store = next;
      result = value;
    });
    this.mutationQueue = operation.then(() => undefined, () => undefined);
    await operation;
    return result;
  }

  private async writeStore(store: LibraryStore) {
    const temporaryFile = join(this.dataDirectory, `library-${randomUUID()}.tmp`);
    await writeFile(temporaryFile, `${JSON.stringify(store, null, 2)}\n`, { encoding: "utf8", flag: "wx" });
    await rename(temporaryFile, this.dataFile);
  }
}
