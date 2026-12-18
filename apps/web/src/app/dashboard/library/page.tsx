"use client";

import { readJson } from "@/lib/api";
import {
  ArrowLeft,
  ArrowUpRight,
  BookOpen,
  Check,
  Clock3,
  Download,
  Library,
  MapPin,
  Pencil,
  Plus,
  Search,
  Trash2,
  UserRound,
  UsersRound,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import styles from "./library.module.css";

type Book = {
  id: string;
  title: string;
  author: string;
  isbn: string;
  category: string;
  publisher: string;
  publishedYear: string;
  shelfLocation: string;
  totalCopies: number;
  issuedCopies: number;
  availableCopies: number;
};

type Loan = {
  id: string;
  bookId: string;
  bookTitle: string;
  studentId: string;
  studentName: string;
  admissionNo: string;
  course: string;
  division: string;
  issuedAt: string;
  dueDate: string;
  returnedAt: string | null;
};

type Student = {
  id: string;
  name: string;
  admissionNo: string;
  course: string;
  division: string;
  status: string;
};

type LibraryData = {
  books: Book[];
  loans: Loan[];
};

type BookForm = Omit<Book, "id" | "issuedCopies" | "availableCopies">;

const categories = ["Fiction", "Non-fiction", "Reference", "Science", "Mathematics", "Literature", "History", "Biography", "Children", "Other"];
const emptyBook: BookForm = {
  title: "",
  author: "",
  isbn: "",
  category: "Fiction",
  publisher: "",
  publishedYear: "",
  shelfLocation: "",
  totalCopies: 1,
};

function localDateValue(date = new Date()) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function dueDateDefault() {
  const date = new Date();
  date.setDate(date.getDate() + 14);
  return localDateValue(date);
}

function formatDate(value: string) {
  const dateValue = value.slice(0, 10);
  const [year, month, day] = dateValue.split("-").map(Number);
  if (!year || !month || !day) return "—";
  return new Date(year, month - 1, day).toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

function responseMessage(value: unknown, fallback: string) {
  if (value && typeof value === "object" && "message" in value) {
    const message = (value as { message?: unknown }).message;
    if (typeof message === "string") return message;
    if (Array.isArray(message) && message.every((item) => typeof item === "string")) return message.join(", ");
  }
  return fallback;
}

function csvCell(value: string | number) {
  let text = String(value);
  if (/^[\s]*[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

export default function LibraryPage() {
  const router = useRouter();
  const [ready, setReady] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [data, setData] = useState<LibraryData>({ books: [], loans: [] });
  const [students, setStudents] = useState<Student[]>([]);
  const [error, setError] = useState("");
  const [modalError, setModalError] = useState("");
  const [notice, setNotice] = useState("");
  const [activeTab, setActiveTab] = useState<"catalog" | "circulation">("catalog");
  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [stockFilter, setStockFilter] = useState("all");
  const [loanFilter, setLoanFilter] = useState("all");
  const [bookModal, setBookModal] = useState(false);
  const [issueModal, setIssueModal] = useState(false);
  const [editingBookId, setEditingBookId] = useState("");
  const [bookForm, setBookForm] = useState<BookForm>(emptyBook);
  const [issueForm, setIssueForm] = useState({ bookId: "", studentId: "", dueDate: dueDateDefault() });
  const [deleteTarget, setDeleteTarget] = useState<Book | null>(null);
  const [returnTarget, setReturnTarget] = useState<Loan | null>(null);

  const request = useCallback(async <T,>(path: string, init?: RequestInit): Promise<T> => {
    const token = window.localStorage.getItem("educore-admin-token") ?? "";
    const response = await fetch(`http://localhost:3008/api${path}`, {
      ...init,
      headers: {
        ...(init?.body ? { "Content-Type": "application/json" } : {}),
        Authorization: `Bearer ${token}`,
        ...init?.headers,
      },
    });
    if (response.status === 401) {
      window.localStorage.removeItem("educore-admin-token");
      window.localStorage.removeItem("educore-admin-email");
      window.localStorage.removeItem("educore-admin-name");
      window.localStorage.removeItem("educore-school-id");
      window.localStorage.removeItem("educore-school-name");
      router.replace("/signin");
      throw new Error("Session expired. Please sign in again.");
    }
    const result: unknown = await readJson<unknown>(response);
    if (!response.ok) throw new Error(responseMessage(result, "The request could not be completed."));
    return result as T;
  }, [router]);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [libraryData, studentData] = await Promise.all([
        request<LibraryData>("/library"),
        request<Student[]>("/students"),
      ]);
      setData(libraryData);
      setStudents(studentData);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Unable to load library data.");
    } finally {
      setLoading(false);
    }
  }, [request]);

  useEffect(() => {
    if (!window.localStorage.getItem("educore-admin-token")) {
      router.replace("/signin");
      return;
    }
    setReady(true);
    void loadData();
  }, [loadData, router]);

  const today = localDateValue();
  const activeStudents = useMemo(() => students.filter((student) => student.status === "Active")
    .sort((left, right) => left.name.localeCompare(right.name)), [students]);
  const overdueLoans = useMemo(() => data.loans.filter((loan) => !loan.returnedAt && loan.dueDate < today), [data.loans, today]);
  const metrics = {
    titles: data.books.length,
    copies: data.books.reduce((total, book) => total + book.totalCopies, 0),
    issued: data.books.reduce((total, book) => total + book.issuedCopies, 0),
    overdue: overdueLoans.length,
  };
  const filteredBooks = useMemo(() => data.books.filter((book) => {
    const searchable = `${book.title} ${book.author} ${book.isbn} ${book.category} ${book.publisher} ${book.shelfLocation}`.toLowerCase();
    return searchable.includes(search.trim().toLowerCase())
      && (categoryFilter === "all" || book.category === categoryFilter)
      && (stockFilter === "all" || (stockFilter === "available" ? book.availableCopies > 0 : book.availableCopies === 0));
  }).sort((left, right) => left.title.localeCompare(right.title)), [data.books, search, categoryFilter, stockFilter]);
  const filteredLoans = useMemo(() => data.loans.filter((loan) => {
    const searchable = `${loan.bookTitle} ${loan.studentName} ${loan.admissionNo} ${loan.course} ${loan.division} ${loan.id}`.toLowerCase();
    const overdue = !loan.returnedAt && loan.dueDate < today;
    const statusMatches = loanFilter === "all"
      || (loanFilter === "returned" ? Boolean(loan.returnedAt) : loanFilter === "overdue" ? overdue : !loan.returnedAt);
    return searchable.includes(search.trim().toLowerCase()) && statusMatches;
  }).sort((left, right) => right.issuedAt.localeCompare(left.issuedAt)), [data.loans, search, loanFilter, today]);

  function startCreateBook() {
    setEditingBookId("");
    setBookForm(emptyBook);
    setModalError("");
    setError("");
    setNotice("");
    setBookModal(true);
  }

  function startEditBook(book: Book) {
    setEditingBookId(book.id);
    setBookForm({
      title: book.title,
      author: book.author,
      isbn: book.isbn,
      category: book.category,
      publisher: book.publisher,
      publishedYear: book.publishedYear,
      shelfLocation: book.shelfLocation,
      totalCopies: book.totalCopies,
    });
    setModalError("");
    setBookModal(true);
  }

  function startIssueBook(bookId = "") {
    setIssueForm({ bookId, studentId: "", dueDate: dueDateDefault() });
    setModalError("");
    setError("");
    setNotice("");
    setIssueModal(true);
  }

  async function saveBook(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setModalError("");
    const path = `/library/books${editingBookId ? `/${encodeURIComponent(editingBookId)}` : ""}`;
    try {
      await request(path, { method: editingBookId ? "PATCH" : "POST", body: JSON.stringify(bookForm) });
      setBookModal(false);
      setNotice(editingBookId ? "Book details updated." : "Book added to the library.");
      await loadData();
    } catch (saveError) {
      setModalError(saveError instanceof Error ? saveError.message : "Could not save this book.");
    } finally {
      setSaving(false);
    }
  }

  async function issueBook(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setModalError("");
    try {
      await request("/library/loans", { method: "POST", body: JSON.stringify(issueForm) });
      setIssueModal(false);
      setActiveTab("circulation");
      setLoanFilter("all");
      setNotice("Book checked out successfully.");
      await loadData();
    } catch (issueError) {
      setModalError(issueError instanceof Error ? issueError.message : "Could not check out this book.");
    } finally {
      setSaving(false);
    }
  }

  async function deleteBook() {
    if (!deleteTarget) return;
    setSaving(true);
    setError("");
    try {
      await request(`/library/books/${encodeURIComponent(deleteTarget.id)}`, { method: "DELETE" });
      setDeleteTarget(null);
      setNotice("Book removed from the catalog.");
      await loadData();
    } catch (deleteError) {
      setError(deleteError instanceof Error ? deleteError.message : "Could not remove this book.");
      setDeleteTarget(null);
    } finally {
      setSaving(false);
    }
  }

  async function returnBook() {
    if (!returnTarget) return;
    setSaving(true);
    setError("");
    try {
      await request(`/library/loans/${encodeURIComponent(returnTarget.id)}/return`, { method: "PATCH" });
      setReturnTarget(null);
      setNotice("Book marked as returned.");
      await loadData();
    } catch (returnError) {
      setError(returnError instanceof Error ? returnError.message : "Could not return this book.");
      setReturnTarget(null);
    } finally {
      setSaving(false);
    }
  }

  function exportRows() {
    const rows = activeTab === "catalog"
      ? [
        ["Book ID", "Title", "Author", "ISBN", "Category", "Publisher", "Publication year", "Shelf", "Total copies", "Issued", "Available"],
        ...filteredBooks.map((book) => [book.id, book.title, book.author, book.isbn, book.category, book.publisher, book.publishedYear, book.shelfLocation, book.totalCopies, book.issuedCopies, book.availableCopies]),
      ]
      : [
        ["Loan ID", "Book", "Student", "Admission number", "Class", "Issue date", "Due date", "Return date", "Status"],
        ...filteredLoans.map((loan) => [
          loan.id,
          loan.bookTitle,
          loan.studentName,
          loan.admissionNo,
          [loan.course, loan.division].filter(Boolean).join(" "),
          formatDate(loan.issuedAt),
          formatDate(loan.dueDate),
          loan.returnedAt ? formatDate(loan.returnedAt) : "",
          loan.returnedAt ? "Returned" : loan.dueDate < today ? "Overdue" : "Issued",
        ]),
      ];
    const csv = `\uFEFF${rows.map((row) => row.map(csvCell).join(",")).join("\r\n")}`;
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `library-${activeTab === "catalog" ? "catalog" : "circulation"}-${today}.csv`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  if (!ready) return null;

  const availableBooks = data.books.filter((book) => book.availableCopies > 0);

  return (
    <main className={styles.page}>
      <header className={styles.header}>
        <button className={styles.backButton} onClick={() => router.push("/dashboard")} aria-label="Back to dashboard"><ArrowLeft size={18} /></button>
        <div className={styles.brandIcon}><Library size={20} /></div>
        <div className={styles.heading}><span>School ERP · Student services</span><h1>Library</h1><p>Manage your book collection and student borrowing.</p></div>
        <button className={styles.setupLink} onClick={() => router.push("/dashboard/students")}><UsersRound size={15} /> Students <ArrowUpRight size={13} /></button>
      </header>

      {error && <div className={styles.errorBanner} role="alert">{error}<button onClick={() => { void loadData(); }}>Retry</button></div>}
      {notice && <div className={styles.noticeBanner} role="status"><Check size={15} />{notice}<button onClick={() => setNotice("")} aria-label="Dismiss message">×</button></div>}

      <section className={styles.stats} aria-label="Library summary">
        <article className={styles.statCard}><div className={`${styles.statIcon} ${styles.blue}`}><BookOpen size={19} /></div><div><span>Book titles</span><strong>{metrics.titles}</strong><small>Unique catalog entries</small></div></article>
        <article className={styles.statCard}><div className={`${styles.statIcon} ${styles.violet}`}><Library size={19} /></div><div><span>Total copies</span><strong>{metrics.copies}</strong><small>Across all book titles</small></div></article>
        <article className={styles.statCard}><div className={`${styles.statIcon} ${styles.orange}`}><UsersRound size={19} /></div><div><span>Books issued</span><strong>{metrics.issued}</strong><small>Currently with students</small></div></article>
        <article className={styles.statCard}><div className={`${styles.statIcon} ${styles.red}`}><Clock3 size={19} /></div><div><span>Overdue</span><strong>{metrics.overdue}</strong><small>Past the due date</small></div></article>
      </section>

      <section className={styles.workspace}>
        <div className={styles.workspaceHeader}>
          <div className={styles.tabs} role="tablist" aria-label="Library management">
            <button role="tab" aria-selected={activeTab === "catalog"} className={activeTab === "catalog" ? styles.activeTab : ""} onClick={() => { setActiveTab("catalog"); setSearch(""); }}>Book catalog <span>{data.books.length}</span></button>
            <button role="tab" aria-selected={activeTab === "circulation"} className={activeTab === "circulation" ? styles.activeTab : ""} onClick={() => { setActiveTab("circulation"); setSearch(""); }}>Circulation <span>{data.loans.filter((loan) => !loan.returnedAt).length}</span></button>
          </div>
          <div className={styles.headerActions}>
            <button className={styles.secondaryButton} onClick={exportRows} disabled={activeTab === "catalog" ? filteredBooks.length === 0 : filteredLoans.length === 0}><Download size={15} /> Export CSV</button>
            {activeTab === "catalog" ? (
              <>
                <button className={styles.secondaryButton} onClick={() => startIssueBook()} disabled={!availableBooks.length || !activeStudents.length}><Plus size={15} /> Issue book</button>
                <button className={styles.primaryButton} onClick={startCreateBook}><Plus size={15} /> Add book</button>
              </>
            ) : (
              <button className={styles.primaryButton} onClick={() => startIssueBook()} disabled={!availableBooks.length || !activeStudents.length}><Plus size={15} /> Issue book</button>
            )}
          </div>
        </div>

        <div className={styles.filters}>
          <label className={styles.search}><Search size={16} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder={activeTab === "catalog" ? "Search by title, author, ISBN…" : "Search by book, student, admission number…"} aria-label="Search library" /></label>
          {activeTab === "catalog" ? (
            <>
              <label><span>Category</span><select value={categoryFilter} onChange={(event) => setCategoryFilter(event.target.value)}><option value="all">All categories</option>{[...new Set([...categories, ...data.books.map((book) => book.category)])].map((category) => <option key={category}>{category}</option>)}</select></label>
              <label><span>Availability</span><select value={stockFilter} onChange={(event) => setStockFilter(event.target.value)}><option value="all">All books</option><option value="available">Available</option><option value="unavailable">Fully issued</option></select></label>
            </>
          ) : (
            <label><span>Loan status</span><select value={loanFilter} onChange={(event) => setLoanFilter(event.target.value)}><option value="all">All loans</option><option value="active">Currently issued</option><option value="overdue">Overdue</option><option value="returned">Returned</option></select></label>
          )}
        </div>

        {loading ? <div className={styles.emptyState}>Loading library records…</div> : activeTab === "catalog" ? (
          filteredBooks.length ? (
            <div className={styles.tableWrap}>
              <table>
                <thead><tr><th>Book details</th><th>Category / ISBN</th><th>Shelf</th><th>Copies</th><th>Availability</th><th>Actions</th></tr></thead>
                <tbody>{filteredBooks.map((book) => (
                  <tr key={book.id}>
                    <td><div className={styles.bookCell}><div className={styles.bookCover}><BookOpen size={18} /></div><div><strong>{book.title}</strong><small>{book.author}{book.publishedYear ? ` · ${book.publishedYear}` : ""}</small><small>{book.id}</small></div></div></td>
                    <td><strong>{book.category}</strong><small>{book.isbn || "No ISBN"}</small></td>
                    <td><span className={styles.shelf}><MapPin size={12} />{book.shelfLocation || "Not set"}</span><small>{book.publisher || "Publisher not set"}</small></td>
                    <td><strong>{book.totalCopies}</strong><small>{book.issuedCopies} issued</small></td>
                    <td><span className={`${styles.stockBadge} ${book.availableCopies > 0 ? styles.inStock : styles.outOfStock}`}>{book.availableCopies > 0 ? `${book.availableCopies} available` : "All issued"}</span></td>
                    <td><div className={styles.rowActions}><button onClick={() => startIssueBook(book.id)} disabled={book.availableCopies < 1 || !activeStudents.length} aria-label={`Issue ${book.title}`}><Plus size={14} /> Issue</button><button onClick={() => startEditBook(book)} aria-label={`Edit ${book.title}`}><Pencil size={14} /> Edit</button><button className={styles.deleteButton} onClick={() => setDeleteTarget(book)} aria-label={`Delete ${book.title}`}><Trash2 size={14} /></button></div></td>
                  </tr>
                ))}</tbody>
              </table>
              <div className={styles.tableFooter}>Showing {filteredBooks.length} title{filteredBooks.length === 1 ? "" : "s"} · {filteredBooks.reduce((total, book) => total + book.availableCopies, 0)} copies available</div>
            </div>
          ) : (
            <div className={styles.emptyState}>
              <div className={styles.emptyIcon}><BookOpen size={22} /></div><h3>{data.books.length ? "No books match these filters" : "Your catalog is empty"}</h3>
              <p>{data.books.length ? "Try another search or category." : "Add books to start tracking copies, availability, and student checkouts."}</p>
              {!data.books.length && <button className={styles.primaryButton} onClick={startCreateBook}><Plus size={15} /> Add first book</button>}
            </div>
          )
        ) : filteredLoans.length ? (
          <div className={styles.tableWrap}>
            <table>
              <thead><tr><th>Book</th><th>Borrower</th><th>Issued</th><th>Due date</th><th>Status</th><th>Action</th></tr></thead>
              <tbody>{filteredLoans.map((loan) => {
                const overdue = !loan.returnedAt && loan.dueDate < today;
                return (
                  <tr key={loan.id}>
                    <td><strong>{loan.bookTitle}</strong><small>{loan.id}</small></td>
                    <td><div className={styles.borrower}><UserRound size={15} /><div><strong>{loan.studentName}</strong><small>{loan.admissionNo}{loan.course ? ` · ${loan.course}${loan.division ? `-${loan.division}` : ""}` : ""}</small></div></div></td>
                    <td><strong>{formatDate(loan.issuedAt)}</strong></td>
                    <td><strong className={overdue ? styles.overdueText : ""}>{formatDate(loan.dueDate)}</strong><small>{overdue ? "Return overdue" : loan.returnedAt ? `Returned ${formatDate(loan.returnedAt)}` : "On loan"}</small></td>
                    <td><span className={`${styles.statusBadge} ${loan.returnedAt ? styles.returned : overdue ? styles.overdue : styles.issued}`}>{loan.returnedAt ? "Returned" : overdue ? "Overdue" : "Issued"}</span></td>
                    <td>{!loan.returnedAt ? <button className={styles.returnButton} onClick={() => setReturnTarget(loan)}><Check size={14} /> Mark returned</button> : <span className={styles.returnComplete}><Check size={14} /> Complete</span>}</td>
                  </tr>
                );
              })}</tbody>
            </table>
            <div className={styles.tableFooter}>Showing {filteredLoans.length} circulation record{filteredLoans.length === 1 ? "" : "s"}</div>
          </div>
        ) : (
          <div className={styles.emptyState}>
            <div className={styles.emptyIcon}><UsersRound size={22} /></div><h3>{data.loans.length ? "No loans match these filters" : "No circulation records yet"}</h3>
            <p>{data.loans.length ? "Try another search or loan status." : "When a book is issued to a student, the checkout and return history will appear here."}</p>
            {!data.loans.length && <button className={styles.primaryButton} onClick={() => startIssueBook()} disabled={!availableBooks.length || !activeStudents.length}><Plus size={15} /> Issue a book</button>}
          </div>
        )}
      </section>

      {bookModal && (
        <div className={styles.backdrop} role="presentation" onMouseDown={() => { if (!saving) setBookModal(false); }}>
          <form className={styles.modal} onSubmit={saveBook} onMouseDown={(event) => event.stopPropagation()}>
            <div className={styles.modalHeader}><div><span>LIBRARY CATALOG</span><h2>{editingBookId ? "Edit book details" : "Add a book"}</h2><p>Enter the book information and the number of copies owned.</p></div><button type="button" className={styles.closeButton} onClick={() => setBookModal(false)} aria-label="Close">×</button></div>
            <div className={styles.formGrid}>
              <label className={styles.fullWidth}>Book title<input required maxLength={180} value={bookForm.title} onChange={(event) => setBookForm({ ...bookForm, title: event.target.value })} placeholder="e.g. Introduction to Biology" /></label>
              <label>Author<input required maxLength={120} value={bookForm.author} onChange={(event) => setBookForm({ ...bookForm, author: event.target.value })} placeholder="Author name" /></label>
              <label>Category<select required value={bookForm.category} onChange={(event) => setBookForm({ ...bookForm, category: event.target.value })}>{[...new Set([...categories, bookForm.category])].map((category) => <option key={category}>{category}</option>)}</select></label>
              <label>ISBN <span className={styles.optional}>(optional)</span><input maxLength={40} value={bookForm.isbn} onChange={(event) => setBookForm({ ...bookForm, isbn: event.target.value })} placeholder="ISBN-13" /></label>
              <label>Publisher <span className={styles.optional}>(optional)</span><input maxLength={120} value={bookForm.publisher} onChange={(event) => setBookForm({ ...bookForm, publisher: event.target.value })} /></label>
              <label>Publication year <span className={styles.optional}>(optional)</span><input inputMode="numeric" pattern="[0-9]{4}" maxLength={4} value={bookForm.publishedYear} onChange={(event) => setBookForm({ ...bookForm, publishedYear: event.target.value })} placeholder="e.g. 2024" /></label>
              <label>Shelf location <span className={styles.optional}>(optional)</span><input maxLength={80} value={bookForm.shelfLocation} onChange={(event) => setBookForm({ ...bookForm, shelfLocation: event.target.value })} placeholder="e.g. A-12" /></label>
              <label>Total copies<input type="number" min={1} max={100000} step={1} required value={bookForm.totalCopies} onChange={(event) => setBookForm({ ...bookForm, totalCopies: Number(event.target.value) })} /></label>
            </div>
            {modalError && <div className={styles.modalError} role="alert">{modalError}</div>}
            <div className={styles.modalActions}><button type="button" className={styles.secondaryButton} onClick={() => setBookModal(false)} disabled={saving}>Cancel</button><button type="submit" className={styles.primaryButton} disabled={saving}>{saving ? "Saving…" : editingBookId ? "Save changes" : "Add to catalog"}</button></div>
          </form>
        </div>
      )}

      {issueModal && (
        <div className={styles.backdrop} role="presentation" onMouseDown={() => { if (!saving) setIssueModal(false); }}>
          <form className={styles.modal} onSubmit={issueBook} onMouseDown={(event) => event.stopPropagation()}>
            <div className={styles.modalHeader}><div><span>BOOK CIRCULATION</span><h2>Issue a book</h2><p>Check out one available copy to an active student.</p></div><button type="button" className={styles.closeButton} onClick={() => setIssueModal(false)} aria-label="Close">×</button></div>
            <div className={styles.formGrid}>
              <label className={styles.fullWidth}>Book<select required value={issueForm.bookId} onChange={(event) => setIssueForm({ ...issueForm, bookId: event.target.value })}><option value="">Select an available book</option>{availableBooks.map((book) => <option key={book.id} value={book.id}>{book.title} · {book.availableCopies} available</option>)}</select></label>
              <label className={styles.fullWidth}>Student<select required value={issueForm.studentId} onChange={(event) => setIssueForm({ ...issueForm, studentId: event.target.value })}><option value="">Select active student</option>{activeStudents.map((student) => <option key={student.id} value={student.id}>{student.name} · {student.admissionNo}{student.course ? ` · ${student.course}${student.division ? `-${student.division}` : ""}` : ""}</option>)}</select></label>
              <label>Due date<input type="date" required min={today} value={issueForm.dueDate} onChange={(event) => setIssueForm({ ...issueForm, dueDate: event.target.value })} /></label>
            </div>
            {(!availableBooks.length || !activeStudents.length) && <div className={styles.modalHint}>{!availableBooks.length ? "No book copies are currently available." : "Add an active student before checking out a book."}</div>}
            {modalError && <div className={styles.modalError} role="alert">{modalError}</div>}
            <div className={styles.modalActions}><button type="button" className={styles.secondaryButton} onClick={() => setIssueModal(false)} disabled={saving}>Cancel</button><button type="submit" className={styles.primaryButton} disabled={saving || !availableBooks.length || !activeStudents.length}>{saving ? "Issuing…" : "Confirm checkout"}</button></div>
          </form>
        </div>
      )}

      {deleteTarget && (
        <div className={styles.backdrop} role="presentation" onMouseDown={() => { if (!saving) setDeleteTarget(null); }}>
          <section className={styles.confirmModal} role="dialog" aria-modal="true" aria-labelledby="delete-book-title" onMouseDown={(event) => event.stopPropagation()}>
            <div className={styles.deleteIconWrap}><Trash2 size={18} /></div><h2 id="delete-book-title">Remove this book?</h2><p><strong>{deleteTarget.title}</strong> by {deleteTarget.author} will be removed from the catalog. Historical loans remain available in circulation history.</p>
            <div className={styles.modalActions}><button className={styles.secondaryButton} onClick={() => setDeleteTarget(null)} disabled={saving}>Keep book</button><button className={styles.deleteConfirm} onClick={() => { void deleteBook(); }} disabled={saving}>{saving ? "Removing…" : "Remove book"}</button></div>
          </section>
        </div>
      )}

      {returnTarget && (
        <div className={styles.backdrop} role="presentation" onMouseDown={() => { if (!saving) setReturnTarget(null); }}>
          <section className={styles.confirmModal} role="dialog" aria-modal="true" aria-labelledby="return-book-title" onMouseDown={(event) => event.stopPropagation()}>
            <div className={styles.returnIconWrap}><Check size={18} /></div><h2 id="return-book-title">Mark book as returned?</h2><p><strong>{returnTarget.bookTitle}</strong> issued to {returnTarget.studentName}. This will make one copy available in the catalog.</p>
            <div className={styles.modalActions}><button className={styles.secondaryButton} onClick={() => setReturnTarget(null)} disabled={saving}>Cancel</button><button className={styles.primaryButton} onClick={() => { void returnBook(); }} disabled={saving}>{saving ? "Updating…" : "Confirm return"}</button></div>
          </section>
        </div>
      )}
    </main>
  );
}
