"use client";

import { ArrowDownToLine, ArrowLeft, ArrowUpRight, CircleDollarSign, Clock3, CreditCard, FileText, Plus, Printer, Search, WalletCards } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { clearAdminSession, readJson } from "@/lib/api";
import { jsPDF } from "jspdf";
import { getDocumentDesigns, type DocumentDesign, type SchoolDocumentDesigns } from "../document-designs";
import styles from "./fees.module.css";

type Student = {
  id: string;
  name: string;
  admissionNo: string;
  course: string;
  division: string;
  status: "Active" | "Pending";
};

type FeePayment = {
  id: string;
  amount: number;
  paidAt: string;
  method: string;
  reference: string;
};

type Fee = {
  id: string;
  studentId: string;
  category: string;
  description: string;
  academicYear: string;
  term: string;
  amount: number;
  paidAmount: number;
  balance: number;
  status: "Paid" | "Partial" | "Unpaid";
  dueDate: string;
  validFrom?: string;
  validTo?: string;
  payments: FeePayment[];
  createdAt: string;
  student: Pick<Student, "id" | "name" | "admissionNo" | "course" | "division"> | null;
};

type SchoolPdfProfile = {
  institutionName?: string;
  email?: string;
  phone?: string;
  addressLine1?: string;
  addressLine2?: string;
  country?: string;
  state?: string;
  city?: string;
  postalCode?: string;
  website?: string;
  logoDataUrl?: string;
  documentDesigns?: Partial<SchoolDocumentDesigns>;
};

type FeeForm = {
  studentId: string;
  category: string;
  description: string;
  academicYear: string;
  term: string;
  amount: string;
  dueDate: string;
  validFrom: string;
  validTo: string;
};

type PaymentForm = {
  amount: string;
  paidAt: string;
  method: string;
  reference: string;
};

const feeCategories = ["Tuition", "Admission", "Transport", "Examination", "Library", "Other"];
const paymentMethods = ["Cash", "Bank transfer", "Card", "Online", "Cheque"];
const terms = ["Annual", "Term 1", "Term 2", "Term 3", "Monthly", "One-time"];

function localDateValue() {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function currentAcademicYear() {
  const date = new Date();
  const startYear = date.getMonth() >= 3 ? date.getFullYear() : date.getFullYear() - 1;
  return `${startYear}-${String(startYear + 1).slice(-2)}`;
}

function formatCurrency(value: number) {
  return new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2 }).format(value);
}

function formatDate(value: string) {
  if (!value) return "—";
  const [year, month, day] = value.slice(0, 10).split("-").map(Number);
  if (!year || !month || !day) return "—";
  return new Date(year, month - 1, day).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
}

function emptyFeeForm(): FeeForm {
  return {
    studentId: "",
    category: "Tuition",
    description: "",
    academicYear: currentAcademicYear(),
    term: "Term 1",
    amount: "",
    dueDate: localDateValue(),
    validFrom: "",
    validTo: "",
  };
}

function errorMessage(result: unknown, fallback: string) {
  if (result && typeof result === "object" && "message" in result) {
    const message = (result as { message?: unknown }).message;
    if (typeof message === "string") return message;
    if (Array.isArray(message) && message.every((item) => typeof item === "string")) return message.join(", ");
  }
  return fallback;
}

function drawPdfWrappedText(
  context: CanvasRenderingContext2D,
  value: string,
  x: number,
  y: number,
  maxWidth: number,
  lineHeight: number,
  font: string,
  color: string,
) {
  context.font = font;
  context.fillStyle = color;
  const words = (value || "—").split(/\s+/);
  let line = "";
  let currentY = y;
  for (const word of words) {
    let remaining = word;
    while (context.measureText(remaining).width > maxWidth) {
      if (line) {
        context.fillText(line, x, currentY);
        currentY += lineHeight;
        line = "";
      }
      let splitAt = 1;
      while (splitAt < remaining.length && context.measureText(remaining.slice(0, splitAt + 1)).width <= maxWidth) {
        splitAt += 1;
      }
      context.fillText(remaining.slice(0, splitAt), x, currentY);
      currentY += lineHeight;
      remaining = remaining.slice(splitAt);
    }
    const candidate = line ? `${line} ${remaining}` : remaining;
    if (line && context.measureText(candidate).width > maxWidth) {
      context.fillText(line, x, currentY);
      currentY += lineHeight;
      line = remaining;
    } else {
      line = candidate;
    }
  }
  if (line) {
    context.fillText(line, x, currentY);
    currentY += lineHeight;
  }
  return currentY;
}

function loadPdfImage(dataUrl: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new window.Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("Could not load the school logo for the PDF."));
    image.src = dataUrl;
  });
}

function drawPdfLogo(context: CanvasRenderingContext2D, image: HTMLImageElement) {
  const maxWidth = 138;
  const maxHeight = 64;
  const scale = Math.min(maxWidth / image.naturalWidth, maxHeight / image.naturalHeight);
  const width = image.naturalWidth * scale;
  const height = image.naturalHeight * scale;
  context.fillStyle = "#ffffff";
  context.fillRect(106, 76, 150, 76);
  context.drawImage(image, 112 + (maxWidth - width) / 2, 82 + (maxHeight - height) / 2, width, height);
}

async function createFeePdf(
  reference: string,
  issueDate: string,
  schoolProfile: SchoolPdfProfile | undefined,
  design: DocumentDesign,
) {
  const canvas = document.createElement("canvas");
  canvas.width = 1240;
  canvas.height = 1754;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Could not prepare the PDF document.");
  const logo = design.showLogo && schoolProfile?.logoDataUrl
    ? await loadPdfImage(schoolProfile.logoDataUrl)
    : null;
  const fontFamily = design.fontFamily === "Courier New" ? '"Courier New"' : design.fontFamily;
  const headerFill = design.template === "minimal" ? "#ffffff" : design.primaryColor;
  const headerText = design.template === "minimal" ? design.primaryColor : "#ffffff";
  const secondaryHeaderText = design.template === "minimal" ? "#52617a" : "#e0e7f5";
  const schoolAddress = [
    schoolProfile?.addressLine1,
    schoolProfile?.addressLine2,
    schoolProfile?.city,
    schoolProfile?.state,
    schoolProfile?.postalCode,
    schoolProfile?.country,
  ].filter(Boolean).join(", ");
  const schoolContactLines = design.showSchoolContact
    ? [
      schoolAddress,
      [schoolProfile?.phone, schoolProfile?.email].filter(Boolean).join(" · "),
      schoolProfile?.website,
    ].filter((line): line is string => Boolean(line))
    : [];
  const drawHeader = (target: CanvasRenderingContext2D, heading: string, headerReference: string, date: string) => {
    target.fillStyle = "#eef2f8";
    target.fillRect(0, 0, canvas.width, canvas.height);
    target.fillStyle = "#ffffff";
    target.fillRect(60, 60, 1120, 1634);
    target.fillStyle = headerFill;
    target.fillRect(60, 60, 1120, 280);
    if (design.template === "minimal") {
      target.fillStyle = design.accentColor;
      target.fillRect(60, 60, 1120, 12);
      target.strokeStyle = design.primaryColor;
      target.lineWidth = 3;
      target.strokeRect(60, 60, 1120, 1634);
    } else if (design.template === "modern") {
      target.fillStyle = design.accentColor;
      target.beginPath();
      target.moveTo(60, 315);
      target.lineTo(1180, 250);
      target.lineTo(1180, 340);
      target.lineTo(60, 340);
      target.closePath();
      target.fill();
    } else {
      target.fillStyle = design.accentColor;
      target.fillRect(60, 326, 1120, 14);
    }
    if (logo) drawPdfLogo(target, logo);
    const schoolX = logo ? 272 : 112;
    target.fillStyle = headerText;
    target.font = `700 20px ${fontFamily}, sans-serif`;
    target.fillText(schoolProfile?.institutionName || "SCHOOL FINANCE", schoolX, 122, 600);
    if (schoolContactLines.length) {
      target.fillStyle = secondaryHeaderText;
      target.font = `13px ${fontFamily}, sans-serif`;
      schoolContactLines.forEach((line, index) => target.fillText(line, schoolX, 154 + index * 18, 850));
    }
    target.fillStyle = headerText;
    target.font = `700 46px ${fontFamily}, sans-serif`;
    target.fillText(heading, 112, 222, 960);
    target.fillStyle = secondaryHeaderText;
    target.font = `20px ${fontFamily}, sans-serif`;
    target.fillText(design.subtitle, 112, 251, 960);
    target.fillText(headerReference, 112, 282, 800);
    target.textAlign = "right";
    target.fillText(`Issued ${formatDate(date)}`, 1128, 122);
    target.textAlign = "left";
  };
  drawHeader(context, design.title, reference, issueDate);

  let cursorY = 405;
  const drawSection = (label: string) => {
    context.fillStyle = "#52617a";
    context.font = `700 18px ${fontFamily}, sans-serif`;
    context.fillText(label.toUpperCase(), 112, cursorY);
    cursorY += 15;
    context.strokeStyle = "#e5eaf2";
    context.lineWidth = 2;
    context.beginPath();
    context.moveTo(112, cursorY);
    context.lineTo(1128, cursorY);
    context.stroke();
    cursorY += 35;
  };
  const drawDetail = (label: string, value: string) => {
    context.fillStyle = "#7a879a";
    context.font = `18px ${fontFamily}, sans-serif`;
    context.fillText(label, 125, cursorY);
    const valueEnd = drawPdfWrappedText(context, value, 445, cursorY, 650, 28, `600 19px ${fontFamily}, sans-serif`, "#263654");
    cursorY = Math.max(cursorY + 28, valueEnd) + 10;
  };
  const drawSummary = (rows: Array<[string, string]>) => {
    const height = rows.length * 68 + 30;
    context.fillStyle = "#f4f7fc";
    context.fillRect(112, cursorY, 1016, height);
    rows.forEach(([label, amount], index) => {
      const rowY = cursorY + 42 + index * 68;
      const isLast = index === rows.length - 1;
      context.fillStyle = isLast ? design.primaryColor : "#66758b";
      context.font = `${isLast ? "700" : "500"} ${isLast ? 22 : 18}px ${fontFamily}, sans-serif`;
      context.fillText(label, 140, rowY);
      context.textAlign = "right";
      context.fillStyle = isLast ? design.primaryColor : "#263654";
      context.font = `${isLast ? "700" : "600"} ${isLast ? 24 : 19}px ${fontFamily}, sans-serif`;
      context.fillText(amount, 1098, rowY);
      context.textAlign = "left";
    });
    cursorY += height + 24;
  };
  const drawPaymentHistory = (payments: FeePayment[], currentPaymentId?: string) => {
    if (payments.length === 0) return;
    const rowsPerPage = 8;
    const pageCount = Math.ceil(payments.length / rowsPerPage);
    for (let pageIndex = 0; pageIndex < pageCount; pageIndex += 1) {
      const historyCanvas = document.createElement("canvas");
      historyCanvas.width = 1240;
      historyCanvas.height = 1754;
      const historyContext = historyCanvas.getContext("2d");
      if (!historyContext) throw new Error("Could not prepare the PDF payment history.");
      drawHeader(
        historyContext,
        `PAYMENT HISTORY ${pageCount > 1 ? `${pageIndex + 1}/${pageCount}` : ""}`,
        reference,
        issueDate,
      );
      historyContext.fillStyle = "#52617a";
      historyContext.font = `700 18px ${fontFamily}, sans-serif`;
      historyContext.fillText("PAYMENT TRANSACTIONS", 112, 405);

      const tableTop = 445;
      historyContext.fillStyle = design.template === "minimal" ? "#f8fafc" : "#f4f7fc";
      historyContext.fillRect(112, tableTop, 1016, 54);
      const columns = [
        { label: "DATE", x: 128, width: 140 },
        { label: "AMOUNT", x: 282, width: 160 },
        { label: "METHOD", x: 456, width: 180 },
        { label: "REFERENCE", x: 648, width: 270 },
        { label: "RECEIPT ID", x: 930, width: 180 },
      ];
      historyContext.fillStyle = "#6b7689";
      historyContext.font = `700 15px ${fontFamily}, sans-serif`;
      columns.forEach((column) => historyContext.fillText(column.label, column.x, tableTop + 34));

      payments.slice(pageIndex * rowsPerPage, (pageIndex + 1) * rowsPerPage).forEach((payment, rowIndex) => {
        const rowTop = tableTop + 54 + rowIndex * 126;
        if (rowIndex % 2 === 0) {
          historyContext.fillStyle = "#fafbfe";
          historyContext.fillRect(112, rowTop, 1016, 126);
        }
        historyContext.strokeStyle = "#e5eaf2";
        historyContext.beginPath();
        historyContext.moveTo(112, rowTop + 126);
        historyContext.lineTo(1128, rowTop + 126);
        historyContext.stroke();
        const textY = rowTop + 42;
        drawPdfWrappedText(historyContext, formatDate(payment.paidAt), columns[0].x, textY, columns[0].width, 25, `17px ${fontFamily}, sans-serif`, "#52617a");
        drawPdfWrappedText(historyContext, formatCurrency(payment.amount), columns[1].x, textY, columns[1].width, 25, `600 17px ${fontFamily}, sans-serif`, "#263654");
        drawPdfWrappedText(historyContext, payment.method, columns[2].x, textY, columns[2].width, 25, `17px ${fontFamily}, sans-serif`, "#52617a");
        drawPdfWrappedText(historyContext, payment.reference || "Not provided", columns[3].x, textY, columns[3].width, 25, `16px ${fontFamily}, sans-serif`, "#52617a");
        const isCurrentPayment = payment.id === currentPaymentId;
        drawPdfWrappedText(historyContext, payment.id, columns[4].x, textY, columns[4].width, 22, `600 14px ${fontFamily}, sans-serif`, "#263654");
        drawPdfWrappedText(
          historyContext,
          isCurrentPayment ? "This receipt" : currentPaymentId ? "Previous payment" : "Recorded",
          columns[4].x,
          textY + 50,
          columns[4].width,
          20,
          `600 13px ${fontFamily}, sans-serif`,
          isCurrentPayment ? design.primaryColor : "#52617a",
        );
      });

      historyContext.strokeStyle = design.accentColor;
      historyContext.beginPath();
      historyContext.moveTo(112, 1600);
      historyContext.lineTo(1128, 1600);
      historyContext.stroke();
      historyContext.fillStyle = "#7a879a";
      historyContext.font = `15px ${fontFamily}, sans-serif`;
      historyContext.fillText(design.footer, 112, 1640, 1016);
      canvases.push(historyCanvas);
    }
  };
  let pdfDocument: jsPDF | null = null;
  const buildDocument = () => {
    if (pdfDocument) return pdfDocument;
    context.strokeStyle = design.accentColor;
    context.beginPath();
    context.moveTo(112, 1600);
    context.lineTo(1128, 1600);
    context.stroke();
    context.fillStyle = "#7a879a";
    context.font = `15px ${fontFamily}, sans-serif`;
    context.fillText(design.footer, 112, 1640, 1016);
    const pdf = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4", compress: true });
    canvases.forEach((page, index) => {
      if (index > 0) pdf.addPage("a4", "portrait");
      pdf.addImage(page.toDataURL("image/png"), "PNG", 0, 0, 210, 297);
    });
    pdfDocument = pdf;
    return pdf;
  };
  const save = (filename: string) => buildDocument().save(filename);
  const print = () => {
    const pdf = buildDocument();
    pdf.autoPrint();
    const url = URL.createObjectURL(pdf.output("blob"));
    const printWindow = window.open(url, "_blank");
    if (!printWindow) {
      URL.revokeObjectURL(url);
      throw new Error("Allow pop-ups from this app to print the PDF.");
    }
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
  };

  const canvases = [canvas];
  return { drawSection, drawDetail, drawSummary, drawPaymentHistory, save, print };
}

async function createInvoicePdf(fee: Fee, schoolProfile?: SchoolPdfProfile) {
  const design = getDocumentDesigns(schoolProfile?.documentDesigns).invoice;
  const pdf = await createFeePdf(`Invoice ${fee.id}`, fee.createdAt, schoolProfile, design);
  pdf.drawSection("Bill to");
  pdf.drawDetail("Student", fee.student?.name ?? "Student record unavailable");
  pdf.drawDetail("Admission number", fee.student?.admissionNo ?? "—");
  pdf.drawDetail("Class / division", [fee.student?.course, fee.student?.division].filter(Boolean).join(" / ") || "—");
  pdf.drawDetail("Student record", fee.studentId);
  pdf.drawSection("Invoice details");
  pdf.drawDetail("Fee category", fee.category);
  pdf.drawDetail("Description", fee.description);
  pdf.drawDetail("Academic year / term", `${fee.academicYear} / ${fee.term}`);
  if (fee.category === "Transport" && fee.validFrom && fee.validTo) {
    pdf.drawDetail("Transportation validity", `${formatDate(fee.validFrom)} to ${formatDate(fee.validTo)}`);
  }
  pdf.drawDetail("Due date", formatDate(fee.dueDate));
  pdf.drawSummary([
    ["Invoice total", formatCurrency(fee.amount)],
    ["Payments received", formatCurrency(fee.paidAmount)],
    ["Balance due", formatCurrency(fee.balance)],
  ]);
  pdf.drawPaymentHistory(fee.payments);
  return pdf;
}

async function downloadInvoicePdf(fee: Fee, schoolProfile?: SchoolPdfProfile) {
  (await createInvoicePdf(fee, schoolProfile)).save(`invoice-${fee.id}.pdf`);
}

async function printInvoicePdf(fee: Fee, schoolProfile?: SchoolPdfProfile) {
  (await createInvoicePdf(fee, schoolProfile)).print();
}

async function createPaymentReceiptPdf(fee: Fee, payment: FeePayment, schoolProfile?: SchoolPdfProfile) {
  const design = getDocumentDesigns(schoolProfile?.documentDesigns).receipt;
  const pdf = await createFeePdf(`Receipt ${payment.id}`, payment.paidAt, schoolProfile, design);
  const paymentIndex = fee.payments.findIndex((entry) => entry.id === payment.id);
  const paidToDate = fee.payments
    .slice(0, paymentIndex === -1 ? fee.payments.length : paymentIndex + 1)
    .reduce((total, entry) => total + entry.amount, 0);
  pdf.drawSection("Payment received from");
  pdf.drawDetail("Student", fee.student?.name ?? "Student record unavailable");
  pdf.drawDetail("Admission number", fee.student?.admissionNo ?? "—");
  pdf.drawDetail("Class / division", [fee.student?.course, fee.student?.division].filter(Boolean).join(" / ") || "—");
  pdf.drawSection("Payment details");
  pdf.drawDetail("Invoice number", fee.id);
  pdf.drawDetail("Payment method", payment.method);
  pdf.drawDetail("Transaction reference", payment.reference || "Not provided");
  if (fee.category === "Transport" && fee.validFrom && fee.validTo) {
    pdf.drawDetail("Transportation validity", `${formatDate(fee.validFrom)} to ${formatDate(fee.validTo)}`);
  }
  pdf.drawSummary([
    ["Amount received", formatCurrency(payment.amount)],
    ["Invoice total", formatCurrency(fee.amount)],
    ["Total paid to date", formatCurrency(paidToDate)],
    ["Balance after payment", formatCurrency(Math.max(0, fee.amount - paidToDate))],
  ]);
  pdf.drawPaymentHistory(fee.payments, payment.id);
  return pdf;
}

async function downloadPaymentReceiptPdf(fee: Fee, payment: FeePayment, schoolProfile?: SchoolPdfProfile) {
  (await createPaymentReceiptPdf(fee, payment, schoolProfile)).save(`receipt-${payment.id}.pdf`);
}

async function printPaymentReceiptPdf(fee: Fee, payment: FeePayment, schoolProfile?: SchoolPdfProfile) {
  (await createPaymentReceiptPdf(fee, payment, schoolProfile)).print();
}

const LEDGER_PAGE_SIZE = 25;
const HISTORY_PAGE_SIZE = 10;

/** Previous / next buttons for a paged list. */
function Pager({ page, total, pageSize, onPage }: { page: number; total: number; pageSize: number; onPage: (page: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (pages <= 1) return null;
  return (
    <span className={styles.pager}>
      <button type="button" className={styles.historyButton} disabled={page <= 1} onClick={() => onPage(page - 1)}>Previous</button>
      <span>Page {page} of {pages}</span>
      <button type="button" className={styles.historyButton} disabled={page >= pages} onClick={() => onPage(page + 1)}>Next</button>
    </span>
  );
}

export default function FeesPage() {
  const router = useRouter();
  // The ledger shows one page of the chosen month at a time; filters and totals are worked out by the API.
  const [fees, setFees] = useState<Fee[]>([]);
  const [feeTotal, setFeeTotal] = useState(0);
  const [feePage, setFeePage] = useState(1);
  const [stats, setStats] = useState({ billed: 0, collected: 0, outstanding: 0, overdue: 0 });
  const [invoiceHistory, setInvoiceHistory] = useState<Fee[]>([]);
  const [receiptHistory, setReceiptHistory] = useState<Array<{ fee: Fee; payment: FeePayment }>>([]);
  const [historyTotals, setHistoryTotals] = useState({ invoices: 0, receipts: 0 });
  const [historyPage, setHistoryPage] = useState(1);
  const [historyLoading, setHistoryLoading] = useState(true);
  const [classOptions, setClassOptions] = useState<Array<{ value: string; label: string }>>([]);
  const [reloadKey, setReloadKey] = useState(0);
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [exporting, setExporting] = useState(false);
  // The invoice form's student picker searches as you type instead of loading every student.
  const [studentQuery, setStudentQuery] = useState("");
  const [studentOptions, setStudentOptions] = useState<Student[]>([]);
  const [studentSearching, setStudentSearching] = useState(false);
  const [pickedStudent, setPickedStudent] = useState<Student | null>(null);
  const [ready, setReady] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [search, setSearch] = useState("");
  const [month, setMonth] = useState(() => localDateValue().slice(0, 7));
  const [classFilter, setClassFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [feeModal, setFeeModal] = useState(false);
  const [feeForm, setFeeForm] = useState<FeeForm>(emptyFeeForm);
  const [paymentFee, setPaymentFee] = useState<Fee | null>(null);
  const [paymentForm, setPaymentForm] = useState<PaymentForm>({
    amount: "",
    paidAt: localDateValue(),
    method: "Cash",
    reference: "",
  });
  const [expandedFee, setExpandedFee] = useState<string | null>(null);
  const [recentInvoiceId, setRecentInvoiceId] = useState<string | null>(null);
  const [recentInvoiceMonth, setRecentInvoiceMonth] = useState("");
  const [historyTab, setHistoryTab] = useState<"invoices" | "receipts">("invoices");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  function getToken() {
    return window.localStorage.getItem("educore-admin-token");
  }

  const expireSession = useCallback(() => {
    clearAdminSession();
    router.replace("/signin");
  }, [router]);

  // The school profile (with its logo) is fetched once per visit, not for every PDF.
  const schoolProfileCache = useRef<SchoolPdfProfile | null>(null);
  const loadSchoolProfile = useCallback(async () => {
    const schoolId = window.localStorage.getItem("educore-school-id");
    if (!schoolId) return undefined;
    if (schoolProfileCache.current) return schoolProfileCache.current;
    const token = getToken();
    if (!token) {
      expireSession();
      throw new Error("Your session expired. Please sign in again.");
    }
    const response = await fetch(`http://localhost:3008/api/schools/${encodeURIComponent(schoolId)}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (response.status === 401) {
      expireSession();
      throw new Error("Your session expired. Please sign in again.");
    }
    const result: unknown = await readJson(response);
    if (!response.ok) throw new Error(errorMessage(result, "Could not load the school profile."));
    if (!result || typeof result !== "object") throw new Error("The school profile response was invalid.");
    schoolProfileCache.current = result as SchoolPdfProfile;
    return schoolProfileCache.current;
  }, [expireSession]);

  async function handleInvoicePdf(fee: Fee, action: "download" | "print" = "download") {
    setError("");
    try {
      const schoolProfile = await loadSchoolProfile();
      if (action === "print") await printInvoicePdf(fee, schoolProfile);
      else await downloadInvoicePdf(fee, schoolProfile);
      return true;
    } catch (pdfError) {
      setError(pdfError instanceof Error ? pdfError.message : `Could not ${action} the invoice PDF.`);
      return false;
    }
  }

  async function handleReceiptPdf(fee: Fee, payment: FeePayment, action: "download" | "print" = "download") {
    setError("");
    try {
      const schoolProfile = await loadSchoolProfile();
      if (action === "print") await printPaymentReceiptPdf(fee, payment, schoolProfile);
      else await downloadPaymentReceiptPdf(fee, payment, schoolProfile);
    } catch (pdfError) {
      setError(pdfError instanceof Error ? pdfError.message : `Could not ${action} the receipt PDF.`);
    }
  }

  /** GET from the API with the admin token; signs out on 401. */
  const apiGet = useCallback(async <T,>(path: string, fallback: string, signal?: AbortSignal): Promise<T> => {
    const token = getToken();
    if (!token) {
      expireSession();
      throw new Error("Your session expired. Please sign in again.");
    }
    const response = await fetch(`http://localhost:3008/api${path}`, { headers: { Authorization: `Bearer ${token}` }, signal });
    if (response.status === 401) {
      expireSession();
      throw new Error("Your session expired. Please sign in again.");
    }
    const result: unknown = await readJson(response);
    if (!response.ok) throw new Error(errorMessage(result, fallback));
    return result as T;
  }, [expireSession]);

  const filterParams = useCallback((page: number, pageSize: number) => {
    const params = new URLSearchParams({ month, page: String(page), pageSize: String(pageSize) });
    if (debouncedSearch.trim()) params.set("search", debouncedSearch.trim());
    if (classFilter !== "all") {
      const [className, division] = classFilter.split("::");
      params.set("className", className);
      params.set("division", division ?? "");
    }
    if (statusFilter !== "all") params.set("status", statusFilter);
    return params;
  }, [month, debouncedSearch, classFilter, statusFilter]);

  useEffect(() => {
    if (!getToken()) {
      router.replace("/signin");
      return;
    }
    setReady(true);
    apiGet<Array<{ name: string; divisions?: string[] }>>("/courses", "Could not load classes.")
      .then((courses) => setClassOptions(courses.flatMap((course) => (course.divisions?.length ? course.divisions : [""])
        .map((division) => ({ value: `${course.name}::${division}`, label: division ? `${course.name} · ${division}` : course.name })))))
      .catch((loadError: unknown) => setError(loadError instanceof Error ? loadError.message : "Could not load classes."));
  }, [apiGet, router]);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearch(search), 300);
    return () => window.clearTimeout(timer);
  }, [search]);

  // A new filter starts again from the first page.
  useEffect(() => setFeePage(1), [month, debouncedSearch, classFilter, statusFilter]);

  useEffect(() => {
    if (!ready) return;
    const controller = new AbortController();
    setLoading(true);
    apiGet<{ items: Fee[]; total: number }>(`/fees/page?${filterParams(feePage, LEDGER_PAGE_SIZE)}`, "Could not load fee records.", controller.signal)
      .then((result) => {
        setFees(result.items);
        setFeeTotal(result.total);
      })
      .catch((loadError: unknown) => {
        if (!controller.signal.aborted) setError(loadError instanceof Error ? loadError.message : "Could not load fee records.");
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [ready, apiGet, filterParams, feePage, reloadKey]);

  useEffect(() => {
    if (!ready) return;
    const controller = new AbortController();
    apiGet<typeof stats>(`/fees/summary?month=${month}&today=${localDateValue()}`, "Could not load fee totals.", controller.signal)
      .then(setStats)
      .catch((loadError: unknown) => {
        if (!controller.signal.aborted) setError(loadError instanceof Error ? loadError.message : "Could not load fee totals.");
      });
    return () => controller.abort();
  }, [ready, apiGet, month, reloadKey]);

  useEffect(() => setHistoryPage(1), [historyTab]);

  useEffect(() => {
    if (!ready) return;
    const controller = new AbortController();
    setHistoryLoading(true);
    const paging = (kind: "invoices" | "receipts") => `/fees/history?kind=${kind}&page=${historyTab === kind ? historyPage : 1}&pageSize=${historyTab === kind ? HISTORY_PAGE_SIZE : 1}`;
    Promise.all([
      apiGet<{ items: Fee[]; total: number }>(paging("invoices"), "Could not load invoice history.", controller.signal),
      apiGet<{ items: Array<{ fee: Fee; payment: FeePayment }>; total: number }>(paging("receipts"), "Could not load receipt history.", controller.signal),
    ])
      .then(([invoices, receipts]) => {
        if (historyTab === "invoices") setInvoiceHistory(invoices.items);
        else setReceiptHistory(receipts.items);
        setHistoryTotals({ invoices: invoices.total, receipts: receipts.total });
      })
      .catch((loadError: unknown) => {
        if (!controller.signal.aborted) setError(loadError instanceof Error ? loadError.message : "Could not load document history.");
      })
      .finally(() => {
        if (!controller.signal.aborted) setHistoryLoading(false);
      });
    return () => controller.abort();
  }, [ready, apiGet, historyTab, historyPage, reloadKey]);

  // Student picker: up to 20 matches for what was typed, loaded while the invoice form is open.
  useEffect(() => {
    if (!feeModal) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      setStudentSearching(true);
      const params = new URLSearchParams({ page: "1", pageSize: "20", search: studentQuery.trim() });
      apiGet<{ items: Student[] }>(`/students?${params}`, "Could not search students.", controller.signal)
        .then((result) => setStudentOptions(result.items))
        .catch((searchError: unknown) => {
          if (!controller.signal.aborted) setError(searchError instanceof Error ? searchError.message : "Could not search students.");
        })
        .finally(() => {
          if (!controller.signal.aborted) setStudentSearching(false);
        });
    }, 250);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [feeModal, studentQuery, apiGet]);

  /** An invoice by ID, for the "Download invoice PDF" button after creating one on another page or month. */
  async function findFee(id: string, dueMonth: string) {
    const params = new URLSearchParams({ month: dueMonth, page: "1", pageSize: "5", search: id });
    const result = await apiGet<{ items: Fee[] }>(`/fees/page?${params}`, "Could not load the invoice.");
    return result.items.find((fee) => fee.id === id);
  }

  async function submitFee(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const token = getToken();
    if (!token) {
      expireSession();
      return;
    }
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch("http://localhost:3008/api/fees", {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ ...feeForm, amount: Number(feeForm.amount) }),
      });
      const result: unknown = await readJson(response);
      if (response.status === 401) {
        expireSession();
        throw new Error("Your session expired. Please sign in again.");
      }
      if (!response.ok) throw new Error(errorMessage(result, "Could not create the fee invoice."));
      if (!result || typeof result !== "object" || !("id" in result) || typeof result.id !== "string") {
        throw new Error("The invoice was created, but its download details were not returned.");
      }
      setFeeModal(false);
      setFeeForm(emptyFeeForm());
      setMonth(feeForm.dueDate.slice(0, 7));
      setRecentInvoiceId(result.id);
      setRecentInvoiceMonth(feeForm.dueDate.slice(0, 7));
      setReloadKey((key) => key + 1);
      setNotice("Fee invoice created and linked to the student.");
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Could not create the fee invoice.");
    } finally {
      setSaving(false);
    }
  }

  function openPayment(fee: Fee) {
    setPaymentFee(fee);
    setRecentInvoiceId(null);
    setPaymentForm({ amount: fee.balance.toFixed(2), paidAt: localDateValue(), method: "Cash", reference: "" });
    setError("");
    setNotice("");
  }

  async function submitPayment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!paymentFee) return;
    const token = getToken();
    if (!token) {
      expireSession();
      return;
    }
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch(`http://localhost:3008/api/fees/${encodeURIComponent(paymentFee.id)}/payments`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ ...paymentForm, amount: Number(paymentForm.amount) }),
      });
      const result: unknown = await readJson(response);
      if (response.status === 401) {
        expireSession();
        throw new Error("Your session expired. Please sign in again.");
      }
      if (!response.ok) throw new Error(errorMessage(result, "Could not record the payment."));
      if (!result || typeof result !== "object" || !("payments" in result) || !Array.isArray(result.payments)) {
        throw new Error("The payment was saved, but receipt details could not be loaded.");
      }
      const savedPayments = result.payments as FeePayment[];
      const savedPayment = savedPayments[savedPayments.length - 1];
      if (!savedPayment || typeof savedPayment.id !== "string") {
        throw new Error("The payment was saved, but receipt details could not be loaded.");
      }
      const paidAmount = savedPayments.reduce((total, payment) => total + payment.amount, 0);
      const updatedFee: Fee = {
        ...paymentFee,
        payments: savedPayments,
        paidAmount,
        balance: Math.max(0, paymentFee.amount - paidAmount),
        status: paidAmount >= paymentFee.amount ? "Paid" : paidAmount > 0 ? "Partial" : "Unpaid",
      };
      setFees((current) => current.map((fee) => fee.id === updatedFee.id ? updatedFee : fee));
      setPaymentFee(null);
      setReloadKey((key) => key + 1);
      try {
        await downloadPaymentReceiptPdf(updatedFee, savedPayment, await loadSchoolProfile());
        setNotice("Payment recorded successfully. The PDF receipt has been downloaded.");
      } catch (pdfError) {
        setNotice("Payment recorded successfully.");
        setError(`Payment saved, but the receipt PDF could not be generated: ${pdfError instanceof Error ? pdfError.message : "PDF generation failed."}`);
      }
    } catch (paymentError) {
      setError(paymentError instanceof Error ? paymentError.message : "Could not record the payment.");
    } finally {
      setSaving(false);
    }
  }

  async function exportFees() {
    setExporting(true);
    setError("");
    let allFees: Fee[] = [];
    try {
      for (let page = 1; ; page += 1) {
        const result = await apiGet<{ items: Fee[]; total: number }>(`/fees/page?${filterParams(page, 100)}`, "Could not export the fee records.");
        allFees = allFees.concat(result.items);
        if (allFees.length >= result.total || result.items.length === 0) break;
      }
    } catch (exportError) {
      setError(exportError instanceof Error ? exportError.message : "Could not export the fee records.");
      return;
    } finally {
      setExporting(false);
    }
    const csvValue = (value: string | number) => {
      let text = String(value);
      if (/^[\s]*[=+\-@\t\r]/.test(text)) text = `'${text}`;
      return `"${text.replace(/"/g, '""')}"`;
    };
    const rows: Array<Array<string | number>> = [
      ["Invoice", "Student", "Admission number", "Class", "Fee category", "Description", "Academic year", "Term", "Due date", "Valid from", "Valid to", "Billed (INR)", "Paid (INR)", "Balance (INR)", "Status"],
      ...allFees.map((fee) => [
        fee.id,
        fee.student?.name ?? "Student record unavailable",
        fee.student?.admissionNo ?? "",
        [fee.student?.course, fee.student?.division].filter(Boolean).join(" · "),
        fee.category,
        fee.description,
        fee.academicYear,
        fee.term,
        fee.dueDate,
        fee.validFrom ?? "",
        fee.validTo ?? "",
        fee.amount.toFixed(2),
        fee.paidAmount.toFixed(2),
        fee.balance.toFixed(2),
        fee.status,
      ]),
    ];
    const csv = `\uFEFF${rows.map((row) => row.map(csvValue).join(",")).join("\r\n")}`;
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `fees-${month}.csv`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  if (!ready) return null;

  return (
    <main className={styles.page}>
      <header className={styles.header}>
        <button className={styles.backButton} onClick={() => router.push("/dashboard")} aria-label="Back to dashboard"><ArrowLeft size={18} /></button>
        <div className={styles.brandIcon}><WalletCards size={20} /></div>
        <div className={styles.heading}><span>School ERP · Finance</span><h1>Fees &amp; payments</h1><p>Manage student invoices, collections, and outstanding balances.</p></div>
        <button className={styles.primaryButton} onClick={() => { setError(""); setNotice(""); setRecentInvoiceId(null); setFeeForm(emptyFeeForm()); setStudentQuery(""); setPickedStudent(null); setFeeModal(true); }}><Plus size={16} /> Create fee</button>
      </header>

      <section className={styles.stats} aria-label="Fee summary">
        <article className={styles.statCard}><div className={`${styles.statIcon} ${styles.blue}`}><CircleDollarSign size={19} /></div><div><span>Billed this month</span><strong>{formatCurrency(stats.billed)}</strong><small>By invoice due date</small></div></article>
        <article className={styles.statCard}><div className={`${styles.statIcon} ${styles.green}`}><CreditCard size={19} /></div><div><span>Collected this month</span><strong>{formatCurrency(stats.collected)}</strong><small>Payments received</small></div></article>
        <article className={styles.statCard}><div className={`${styles.statIcon} ${styles.violet}`}><WalletCards size={19} /></div><div><span>Outstanding this month</span><strong>{formatCurrency(stats.outstanding)}</strong><small>Remaining balances</small></div></article>
        <article className={styles.statCard}><div className={`${styles.statIcon} ${styles.orange}`}><Clock3 size={19} /></div><div><span>Overdue invoices</span><strong>{stats.overdue}</strong><small>Past due with a balance</small></div></article>
      </section>

      <section className={styles.ledger}>
        <div className={styles.ledgerHeader}>
          <div><h2>Fee ledger</h2><p>Invoices and payment history, linked to each student record.</p></div>
          <button className={styles.secondaryButton} onClick={() => { void exportFees(); }} disabled={feeTotal === 0 || exporting}><ArrowDownToLine size={15} /> {exporting ? "Exporting…" : "Export CSV"}</button>
        </div>
        <div className={styles.filters}>
          <label className={styles.monthFilter}><span>Due month</span><input type="month" value={month} onChange={(event) => { if (event.target.value) setMonth(event.target.value); }} /></label>
          <label className={styles.search}><Search size={16} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search invoice or student" aria-label="Search fee invoices" /></label>
          <label className={styles.selectFilter}><span>Class</span><select value={classFilter} onChange={(event) => setClassFilter(event.target.value)}><option value="all">All classes</option>{classOptions.map((option) => <option value={option.value} key={option.value}>{option.label}</option>)}</select></label>
          <label className={styles.selectFilter}><span>Status</span><select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}><option value="all">All statuses</option><option value="unpaid">Unpaid</option><option value="partial">Partially paid</option><option value="paid">Paid</option></select></label>
        </div>

        {error && !feeModal && !paymentFee && <div className={styles.error} role="alert">{error}</div>}
        {notice && !feeModal && !paymentFee && (
          <div className={styles.success} role="status">
            <span>{notice}</span>
            {recentInvoiceId && (
              <button onClick={() => {
                void (async () => {
                  try {
                    const fee = fees.find((item) => item.id === recentInvoiceId) ?? await findFee(recentInvoiceId, recentInvoiceMonth);
                    if (fee && await handleInvoicePdf(fee)) setRecentInvoiceId(null);
                  } catch (pdfError) {
                    setError(pdfError instanceof Error ? pdfError.message : "Could not load the invoice.");
                  }
                })();
              }}><FileText size={14} /> Download invoice PDF</button>
            )}
          </div>
        )}

        {loading ? <div className={styles.emptyState}>Loading fee records…</div> : fees.length === 0 ? (
          <div className={styles.emptyState}>
            <div className={styles.emptyIcon}><WalletCards size={23} /></div>
            <h3>{historyTotals.invoices ? "No invoices match these filters" : "No fee invoices yet"}</h3>
            <p>{historyTotals.invoices ? "Try another month, class, status, or search term." : "Create a fee invoice to start tracking payments and balances."}</p>
            {!historyTotals.invoices && <button className={styles.primaryButton} onClick={() => { setFeeForm(emptyFeeForm()); setStudentQuery(""); setPickedStudent(null); setFeeModal(true); }}><Plus size={15} /> Create first invoice</button>}
          </div>
        ) : (
          <div className={styles.tableWrap}>
            <table>
              <thead><tr><th>Invoice / student</th><th>Fee details</th><th>Due date</th><th>Billed</th><th>Paid</th><th>Balance / status</th><th>Actions</th></tr></thead>
              <tbody>
                {fees.map((fee) => (
                  <tr key={fee.id}>
                    <td>
                      <strong>{fee.id}</strong>
                      {fee.student ? (
                        <a className={styles.studentLink} href={`/dashboard/students?search=${encodeURIComponent(fee.student.admissionNo)}`}>
                          {fee.student.name}<ArrowUpRight size={12} />
                        </a>
                      ) : <span className={styles.muted}>Student record unavailable</span>}
                      <small>{fee.student?.admissionNo ?? fee.studentId}</small>
                      {fee.student?.course && <small>{fee.student.course}{fee.student.division ? ` · ${fee.student.division}` : ""}</small>}
                    </td>
                    <td><strong>{fee.category}</strong><small>{fee.description}</small><small>{fee.academicYear} · {fee.term}</small>{fee.category === "Transport" && fee.validFrom && fee.validTo && <small>Valid {formatDate(fee.validFrom)} – {formatDate(fee.validTo)}</small>}</td>
                    <td>{formatDate(fee.dueDate)}{fee.category === "Transport" && fee.validFrom && fee.validTo && <small>Coverage period</small>}</td>
                    <td className={styles.amount}>{formatCurrency(fee.amount)}</td>
                    <td className={styles.amount}>{formatCurrency(fee.paidAmount)}</td>
                    <td><strong className={fee.balance > 0 ? styles.balance : styles.paidAmount}>{formatCurrency(fee.balance)}</strong><span className={`${styles.status} ${styles[fee.status.toLowerCase()]}`}>{fee.status === "Partial" ? "Partially paid" : fee.status}</span></td>
                    <td>
                      <div className={styles.rowActions}>
                        <button className={styles.historyButton} onClick={() => {
                          void handleInvoicePdf(fee);
                        }}><FileText size={14} /> Invoice PDF</button>
                        {fee.balance > 0 && <button className={styles.payButton} onClick={() => openPayment(fee)}><CreditCard size={14} /> Record payment</button>}
                        {fee.payments.length > 0 && <button className={styles.historyButton} onClick={() => setExpandedFee(expandedFee === fee.id ? null : fee.id)}>{expandedFee === fee.id ? "Hide history" : `History (${fee.payments.length})`}</button>}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {fees.filter((fee) => expandedFee === fee.id).map((fee) => (
              <div className={styles.paymentHistory} key={`${fee.id}-history`}>
                <strong>Payment history · {fee.id}</strong>
                <div>{fee.payments.map((payment) => (
                  <div className={styles.paymentRow} key={payment.id}>
                    <span>{formatDate(payment.paidAt)} · {payment.method}{payment.reference ? ` · Ref: ${payment.reference}` : ""}</span>
                    <strong>{formatCurrency(payment.amount)}</strong>
                    <button className={styles.historyButton} onClick={() => {
                      void handleReceiptPdf(fee, payment);
                    }}><ArrowDownToLine size={13} /> Receipt PDF</button>
                  </div>
                ))}</div>
              </div>
            ))}
            <div className={styles.tableFooter}>
              <span>Showing {(feePage - 1) * LEDGER_PAGE_SIZE + 1}–{(feePage - 1) * LEDGER_PAGE_SIZE + fees.length} of {feeTotal} invoice{feeTotal === 1 ? "" : "s"} due in {new Date(`${month}-01T00:00:00`).toLocaleDateString("en-IN", { month: "long", year: "numeric" })}</span>
              <Pager page={feePage} total={feeTotal} pageSize={LEDGER_PAGE_SIZE} onPage={setFeePage} />
            </div>
          </div>
        )}
      </section>

      <section className={styles.documentHistory}>
        <div className={styles.historyHeader}>
          <div><span>DOCUMENT ARCHIVE</span><h2>Invoice &amp; receipt history</h2><p>Every saved invoice and payment receipt, ready to download or print.</p></div>
          <div className={styles.historyTabs} role="tablist" aria-label="Document history">
            <button type="button" role="tab" aria-selected={historyTab === "invoices"} className={historyTab === "invoices" ? styles.selectedTab : ""} onClick={() => setHistoryTab("invoices")}><FileText size={15} /> Invoices <span>{historyTotals.invoices}</span></button>
            <button type="button" role="tab" aria-selected={historyTab === "receipts"} className={historyTab === "receipts" ? styles.selectedTab : ""} onClick={() => setHistoryTab("receipts")}><CreditCard size={15} /> Receipts <span>{historyTotals.receipts}</span></button>
          </div>
        </div>

        {historyLoading ? <div className={styles.emptyState}>Loading document history…</div> : historyTab === "invoices" ? (
          invoiceHistory.length === 0 ? (
            <div className={styles.emptyState}><div className={styles.emptyIcon}><FileText size={22} /></div><h3>No invoices created</h3><p>Invoices you create will be saved here with download and print options.</p></div>
          ) : (
            <div className={styles.historyTableWrap}>
              <table className={styles.historyTable}>
                <thead><tr><th>Invoice</th><th>Student</th><th>Issued / due</th><th>Invoice total</th><th>Balance</th><th>Status</th><th>Document</th></tr></thead>
                <tbody>{invoiceHistory.map((fee) => (
                  <tr key={fee.id}>
                    <td><strong>{fee.id}</strong><small>{fee.category} · {fee.academicYear} / {fee.term}</small></td>
                    <td>{fee.student ? <a className={styles.studentLink} href={`/dashboard/students?search=${encodeURIComponent(fee.student.admissionNo)}`}>{fee.student.name}<ArrowUpRight size={12} /></a> : <span className={styles.muted}>Student record unavailable</span>}<small>{fee.student?.admissionNo ?? fee.studentId}</small></td>
                    <td><span>Issued {formatDate(fee.createdAt)}</span><small>Due {formatDate(fee.dueDate)}</small>{fee.category === "Transport" && fee.validFrom && fee.validTo && <small>Valid {formatDate(fee.validFrom)} – {formatDate(fee.validTo)}</small>}</td>
                    <td className={styles.amount}>{formatCurrency(fee.amount)}</td>
                    <td className={fee.balance > 0 ? styles.balance : styles.paidAmount}>{formatCurrency(fee.balance)}</td>
                    <td><span className={`${styles.status} ${styles[fee.status.toLowerCase()]}`}>{fee.status === "Partial" ? "Partially paid" : fee.status}</span></td>
                    <td><div className={styles.documentActions}>
                      <button type="button" onClick={() => { void handleInvoicePdf(fee); }}><ArrowDownToLine size={14} /> Download</button>
                      <button type="button" onClick={() => { void handleInvoicePdf(fee, "print"); }}><Printer size={14} /> Print</button>
                    </div></td>
                  </tr>
                ))}</tbody>
              </table>
              <div className={styles.tableFooter}><span>{historyTotals.invoices} invoice{historyTotals.invoices === 1 ? "" : "s"}, newest first</span><Pager page={historyPage} total={historyTotals.invoices} pageSize={HISTORY_PAGE_SIZE} onPage={setHistoryPage} /></div>
            </div>
          )
        ) : receiptHistory.length === 0 ? (
          <div className={styles.emptyState}><div className={styles.emptyIcon}><CreditCard size={22} /></div><h3>No receipts created</h3><p>Receipts are generated and saved here whenever a payment is recorded.</p></div>
        ) : (
          <div className={styles.historyTableWrap}>
            <table className={styles.historyTable}>
              <thead><tr><th>Receipt</th><th>Student</th><th>Invoice</th><th>Payment date</th><th>Method / reference</th><th>Amount</th><th>Document</th></tr></thead>
              <tbody>{receiptHistory.map(({ fee, payment }) => (
                <tr key={payment.id}>
                  <td><strong>{payment.id}</strong></td>
                  <td>{fee.student ? <a className={styles.studentLink} href={`/dashboard/students?search=${encodeURIComponent(fee.student.admissionNo)}`}>{fee.student.name}<ArrowUpRight size={12} /></a> : <span className={styles.muted}>Student record unavailable</span>}<small>{fee.student?.admissionNo ?? fee.studentId}</small></td>
                  <td><strong>{fee.id}</strong><small>{fee.category}</small></td>
                  <td>{formatDate(payment.paidAt)}</td>
                  <td><span>{payment.method}</span><small>{payment.reference || "No reference"}</small></td>
                  <td className={styles.paidAmount}>{formatCurrency(payment.amount)}</td>
                  <td><div className={styles.documentActions}>
                    <button type="button" onClick={() => { void handleReceiptPdf(fee, payment); }}><ArrowDownToLine size={14} /> Download</button>
                    <button type="button" onClick={() => { void handleReceiptPdf(fee, payment, "print"); }}><Printer size={14} /> Print</button>
                  </div></td>
                </tr>
              ))}</tbody>
            </table>
            <div className={styles.tableFooter}><span>{historyTotals.receipts} receipt{historyTotals.receipts === 1 ? "" : "s"}, newest first</span><Pager page={historyPage} total={historyTotals.receipts} pageSize={HISTORY_PAGE_SIZE} onPage={setHistoryPage} /></div>
          </div>
        )}
      </section>

      {feeModal && (
        <div className={styles.modalBackdrop} role="presentation" onMouseDown={() => { if (!saving) setFeeModal(false); }}>
          <form className={styles.modal} onSubmit={submitFee} onMouseDown={(event) => event.stopPropagation()}>
            <div className={styles.modalHeader}><div><span>NEW INVOICE</span><h2>Create fee invoice</h2><p>Assign a fee to a student and set its due date.</p></div><button type="button" className={styles.closeButton} onClick={() => setFeeModal(false)} aria-label="Close">×</button></div>
            <div className={styles.formGrid}>
              <label className={styles.fullWidth}>Find student
                <input type="search" value={studentQuery} onChange={(event) => setStudentQuery(event.target.value)} placeholder="Type a name, admission number or class" maxLength={100} />
              </label>
              <label className={styles.fullWidth}>Student
                <select required value={feeForm.studentId} onChange={(event) => {
                  setPickedStudent(studentOptions.find((student) => student.id === event.target.value) ?? null);
                  setFeeForm({ ...feeForm, studentId: event.target.value });
                }}>
                  <option value="">{studentSearching ? "Searching…" : studentOptions.length ? `Select a student (${studentOptions.length} shown)` : "No students match"}</option>
                  {[...(pickedStudent && !studentOptions.some((student) => student.id === pickedStudent.id) ? [pickedStudent] : []), ...studentOptions]
                    .map((student) => <option value={student.id} key={student.id}>{student.name} · {student.admissionNo}{student.course ? ` · ${student.course}${student.division ? ` ${student.division}` : ""}` : ""}</option>)}
                </select>
              </label>
              <label>Fee category<select value={feeForm.category} onChange={(event) => setFeeForm({ ...feeForm, category: event.target.value, validFrom: event.target.value === "Transport" ? feeForm.validFrom : "", validTo: event.target.value === "Transport" ? feeForm.validTo : "" })}>{feeCategories.map((category) => <option key={category}>{category}</option>)}</select></label>
              <label>Academic year<input required maxLength={20} value={feeForm.academicYear} onChange={(event) => setFeeForm({ ...feeForm, academicYear: event.target.value })} placeholder="2026-27" /></label>
              <label className={styles.fullWidth}>Description<input required maxLength={160} value={feeForm.description} onChange={(event) => setFeeForm({ ...feeForm, description: event.target.value })} placeholder="e.g. Term 1 tuition fee" /></label>
              <label>Term / billing period<select value={feeForm.term} onChange={(event) => setFeeForm({ ...feeForm, term: event.target.value })}>{terms.map((term) => <option key={term}>{term}</option>)}</select></label>
              <label>Amount (INR)<input required type="number" min="0.01" max="100000000" step="0.01" value={feeForm.amount} onChange={(event) => setFeeForm({ ...feeForm, amount: event.target.value })} placeholder="0.00" /></label>
              {feeForm.category === "Transport" && <>
                <label>Valid from<input type="date" required value={feeForm.validFrom} max={feeForm.validTo || undefined} onChange={(event) => setFeeForm({ ...feeForm, validFrom: event.target.value })} /></label>
                <label>Valid to<input type="date" required value={feeForm.validTo} min={feeForm.validFrom || undefined} onChange={(event) => setFeeForm({ ...feeForm, validTo: event.target.value })} /></label>
                <p className={styles.validityNote}>The student can be assigned to transportation only while this fee is fully paid and its validity includes today.</p>
              </>}
              <label>Due date<input required type="date" value={feeForm.dueDate} onChange={(event) => setFeeForm({ ...feeForm, dueDate: event.target.value })} /></label>
            </div>
            {error && <div className={styles.error} role="alert">{error}</div>}
            <div className={styles.modalActions}><button type="button" className={styles.secondaryButton} onClick={() => setFeeModal(false)} disabled={saving}>Cancel</button><button type="submit" className={styles.primaryButton} disabled={saving || !feeForm.studentId}><Plus size={15} />{saving ? "Creating…" : "Create invoice"}</button></div>
          </form>
        </div>
      )}

      {paymentFee && (
        <div className={styles.modalBackdrop} role="presentation" onMouseDown={() => { if (!saving) setPaymentFee(null); }}>
          <form className={styles.modal} onSubmit={submitPayment} onMouseDown={(event) => event.stopPropagation()}>
            <div className={styles.modalHeader}><div><span>PAYMENT RECEIPT</span><h2>Record a payment</h2><p>{paymentFee.student?.name ?? paymentFee.studentId} · {paymentFee.id}</p></div><button type="button" className={styles.closeButton} onClick={() => setPaymentFee(null)} aria-label="Close">×</button></div>
            <div className={styles.balanceCallout}><span>Outstanding balance</span><strong>{formatCurrency(paymentFee.balance)}</strong></div>
            <div className={styles.formGrid}>
              <label>Payment amount (INR)<input required type="number" min="0.01" max={paymentFee.balance} step="0.01" value={paymentForm.amount} onChange={(event) => setPaymentForm({ ...paymentForm, amount: event.target.value })} /></label>
              <label>Payment date<input required type="date" max={localDateValue()} value={paymentForm.paidAt} onChange={(event) => setPaymentForm({ ...paymentForm, paidAt: event.target.value })} /></label>
              <label>Payment method<select value={paymentForm.method} onChange={(event) => setPaymentForm({ ...paymentForm, method: event.target.value })}>{paymentMethods.map((method) => <option key={method}>{method}</option>)}</select></label>
              <label>Reference number <span className={styles.optional}>(optional)</span><input maxLength={80} value={paymentForm.reference} onChange={(event) => setPaymentForm({ ...paymentForm, reference: event.target.value })} placeholder="Receipt, cheque, or transaction ID" /></label>
            </div>
            {error && <div className={styles.error} role="alert">{error}</div>}
            <div className={styles.modalActions}><button type="button" className={styles.secondaryButton} onClick={() => setPaymentFee(null)} disabled={saving}>Cancel</button><button type="submit" className={styles.primaryButton} disabled={saving}><CreditCard size={15} />{saving ? "Saving…" : "Save payment"}</button></div>
          </form>
        </div>
      )}
    </main>
  );
}
