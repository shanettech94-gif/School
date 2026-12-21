"use client";

import { readJson } from "@/lib/api";
import PhoneInput from "@/components/phone-input";
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Bus,
  Check,
  ChevronDown,
  Download,
  FileDown,
  MapPin,
  Pencil,
  Plus,
  Search,
  Trash2,
  UserRound,
  UsersRound,
} from "lucide-react";
import { jsPDF } from "jspdf";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { getDocumentDesigns, type SchoolDocumentDesigns } from "../document-designs";
import styles from "./transport.module.css";

type Vehicle = {
  id: string;
  vehicleNumber: string;
  vehicleType: string;
  capacity: number;
  driverName: string;
  driverPhone: string;
  attendantName: string;
  status: "Active" | "Maintenance";
  assignedStudents: number;
};

type Route = {
  id: string;
  name: string;
  stops: string[];
  vehicleId: string;
  vehicleNumber: string;
  monthlyFee: number;
  status: "Active" | "Inactive";
  assignedStudents: number;
};

type Assignment = {
  id: string;
  routeId: string;
  studentId: string;
  studentName: string;
  admissionNo: string;
  course: string;
  division: string;
  routeName: string;
  vehicleNumber: string;
  pickupStop: string;
  dropStop: string;
  returnPickupStop?: string;
  returnDropStop?: string;
  monthlyFee: number;
  validFrom?: string;
  validTo?: string;
  assignedAt: string;
  endedAt: string | null;
};

type Student = {
  id: string;
  name: string;
  admissionNo: string;
  course: string;
  division: string;
  status: string;
};

type Fee = {
  studentId: string;
  category: string;
  amount: number;
  balance: number;
  status: "Paid" | "Partial" | "Unpaid";
  validFrom?: string;
  validTo?: string;
};

type TravelPassSchoolProfile = {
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

type TransportData = {
  vehicles: Vehicle[];
  routes: Route[];
  assignments: Assignment[];
};

type VehicleForm = Omit<Vehicle, "id" | "assignedStudents">;
type RouteForm = Omit<Route, "id" | "vehicleNumber" | "assignedStudents">;
type Tab = "vehicles" | "routes" | "assignments";

const emptyData: TransportData = { vehicles: [], routes: [], assignments: [] };
const emptyVehicle: VehicleForm = {
  vehicleNumber: "",
  vehicleType: "Bus",
  capacity: 40,
  driverName: "",
  driverPhone: "",
  attendantName: "",
  status: "Active",
};
const emptyRoute: RouteForm = { name: "", stops: [], vehicleId: "", monthlyFee: 0, status: "Active" };
const vehicleTypes = ["Bus", "Minibus", "Van", "Car", "Other"];
const moneyFormat = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2 });

function responseMessage(value: unknown, fallback: string) {
  if (value && typeof value === "object" && "message" in value) {
    const message = (value as { message?: unknown }).message;
    if (typeof message === "string") return message;
    if (Array.isArray(message) && message.every((item) => typeof item === "string")) return message.join(", ");
  }
  return fallback;
}

function formatDate(value: string) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
}

function currentDateValue() {
  return new Date().toISOString().slice(0, 10);
}

function csvCell(value: string | number) {
  let text = String(value);
  if (/^[\s]*[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

function loadTravelPassLogo(dataUrl: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new window.Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("Could not load the school logo for the travel pass."));
    image.src = dataUrl;
  });
}

function pdfRgb(hex: string): [number, number, number] {
  const normalized = hex.replace("#", "");
  return [
    parseInt(normalized.slice(0, 2), 16),
    parseInt(normalized.slice(2, 4), 16),
    parseInt(normalized.slice(4, 6), 16),
  ];
}

async function downloadTravelPass(assignment: Assignment, schoolProfile?: TravelPassSchoolProfile) {
  if (!assignment.validFrom || !assignment.validTo) {
    throw new Error("Transportation validity dates are unavailable for this assignment.");
  }

  const design = getDocumentDesigns(schoolProfile?.documentDesigns).travelPass;
  const logoDataUrl = design.showLogo ? schoolProfile?.logoDataUrl : undefined;
  const pdf = new jsPDF({ orientation: "portrait", unit: "mm", format: "a6", compress: true });
  const pageWidth = pdf.internal.pageSize.getWidth();
  const pageHeight = pdf.internal.pageSize.getHeight();
  const headerHeight = design.showSchoolContact ? 44 : 31;
  const primaryColor = pdfRgb(design.primaryColor);
  const accentColor = pdfRgb(design.accentColor);
  const white: [number, number, number] = [255, 255, 255];
  const headerTextColor: [number, number, number] = design.template === "minimal" ? primaryColor : white;
  const headerFillColor: [number, number, number] = design.template === "minimal" ? white : primaryColor;
  const pdfFont = design.fontFamily === "Georgia" ? "times" : design.fontFamily === "Courier New" ? "courier" : "helvetica";
  const setFont = (style: "normal" | "bold") => pdf.setFont(pdfFont, style);
  let titleX = 10;
  pdf.setFillColor(...headerFillColor);
  pdf.rect(0, 0, pageWidth, headerHeight, "F");
  if (design.template === "minimal") {
    pdf.setFillColor(...accentColor);
    pdf.rect(0, 0, pageWidth, 3, "F");
    pdf.setDrawColor(...primaryColor);
    pdf.setLineWidth(0.7);
    pdf.rect(1, 1, pageWidth - 2, pageHeight - 2);
  } else if (design.template === "modern") {
    pdf.setFillColor(...accentColor);
    pdf.triangle(0, headerHeight - 7, pageWidth, headerHeight - 15, pageWidth, headerHeight, "F");
  } else {
    pdf.setFillColor(...accentColor);
    pdf.rect(0, headerHeight - 2, pageWidth, 2, "F");
  }
  if (logoDataUrl) {
    const image = await loadTravelPassLogo(logoDataUrl);
    const scale = Math.min(20 / image.naturalWidth, 22 / image.naturalHeight);
    const imageWidth = image.naturalWidth * scale;
    const imageHeight = image.naturalHeight * scale;
    const format = logoDataUrl.startsWith("data:image/jpeg;") ? "JPEG" : "PNG";
    pdf.setFillColor(255, 255, 255);
    pdf.rect(9, 4, 22, 22, "F");
    pdf.addImage(logoDataUrl, format, 10 + (20 - imageWidth) / 2, 4 + (22 - imageHeight) / 2, imageWidth, imageHeight);
    titleX = 34;
  }
  pdf.setTextColor(...headerTextColor);
  setFont("bold");
  pdf.setFontSize(12);
  pdf.text(design.title, titleX, 11, { maxWidth: pageWidth - titleX - 5 });
  setFont("normal");
  pdf.setFontSize(7);
  pdf.text(design.subtitle, titleX, 18, { maxWidth: pageWidth - titleX - 5 });
  pdf.text(`PASS ID: ${assignment.id}`, titleX, 27);
  if (design.showSchoolContact) {
    const contactDetails = [
      schoolProfile?.institutionName,
      [
        schoolProfile?.addressLine1,
        schoolProfile?.addressLine2,
        schoolProfile?.city,
        schoolProfile?.state,
        schoolProfile?.postalCode,
        schoolProfile?.country,
      ].filter(Boolean).join(", "),
      [schoolProfile?.phone, schoolProfile?.email, schoolProfile?.website].filter(Boolean).join(" · "),
    ].filter(Boolean).join(" · ");
    pdf.setTextColor(...headerTextColor);
    setFont("normal");
    pdf.setFontSize(5);
    const contactX = logoDataUrl ? 34 : 10;
    pdf.text(pdf.splitTextToSize(contactDetails || "School contact details unavailable", pageWidth - contactX - 5), contactX, 34);
  }

  let y = headerHeight + 7;
  const addDetail = (label: string, value: string) => {
    pdf.setTextColor(93, 107, 130);
    setFont("bold");
    pdf.setFontSize(6);
    pdf.text(label.toUpperCase(), 10, y);
    y += 2.5;
    pdf.setTextColor(35, 51, 79);
    setFont("normal");
    pdf.setFontSize(8);
    const lines = pdf.splitTextToSize(value || "Not recorded", pageWidth - 20);
    pdf.text(lines, 10, y);
    y += Math.max(7, lines.length * 3 + 2.5);
  };

  addDetail("Student name", assignment.studentName);
  addDetail("Class / division", [assignment.course, assignment.division].filter(Boolean).join(" / ") || "Not recorded");
  addDetail("House to school · Pickup point", assignment.pickupStop);
  addDetail("House to school · Drop point", assignment.dropStop);
  addDetail("School to house · Pickup point", assignment.returnPickupStop ?? assignment.dropStop);
  addDetail("School to house · Drop point", assignment.returnDropStop ?? assignment.pickupStop);

  const dateColumnWidth = (pageWidth - 24) / 2;
  pdf.setTextColor(93, 107, 130);
  setFont("bold");
  pdf.setFontSize(6.5);
  pdf.text("VALID FROM", 10, y);
  pdf.text("VALID TO", 14 + dateColumnWidth, y);
  pdf.setTextColor(35, 51, 79);
  setFont("normal");
  pdf.setFontSize(9);
  pdf.text(formatDate(assignment.validFrom), 10, y + 4);
  pdf.text(formatDate(assignment.validTo), 14 + dateColumnWidth, y + 4);

  const footerY = pageHeight - 8;
  pdf.setDrawColor(...accentColor);
  pdf.line(10, footerY - 5, pageWidth - 10, footerY - 5);
  pdf.setTextColor(...primaryColor);
  setFont("normal");
  pdf.setFontSize(6);
  pdf.text(design.footer, 10, footerY, { maxWidth: pageWidth - 20 });

  const safeStudentName = assignment.studentName.replace(/[^a-z0-9._-]+/gi, "-") || "student";
  pdf.save(`travel-pass-${safeStudentName}-${assignment.id}.pdf`);
}

export default function TransportPage() {
  const router = useRouter();
  const [ready, setReady] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [data, setData] = useState<TransportData>(emptyData);
  const [students, setStudents] = useState<Student[]>([]);
  const [fees, setFees] = useState<Fee[]>([]);
  const [error, setError] = useState("");
  const [modalError, setModalError] = useState("");
  const [notice, setNotice] = useState("");
  const [tab, setTab] = useState<Tab>("routes");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [reportVehicleId, setReportVehicleId] = useState("");
  const [vehicleModal, setVehicleModal] = useState(false);
  const [routeModal, setRouteModal] = useState(false);
  const [assignmentModal, setAssignmentModal] = useState(false);
  const [vehicleForm, setVehicleForm] = useState<VehicleForm>(emptyVehicle);
  const [routeForm, setRouteForm] = useState<RouteForm>(emptyRoute);
  const [assignmentForm, setAssignmentForm] = useState({
    routeId: "",
    studentId: "",
    pickupStop: "",
    dropStop: "",
    returnPickupStop: "",
    returnDropStop: "",
  });
  const [editingVehicleId, setEditingVehicleId] = useState("");
  const [editingRouteId, setEditingRouteId] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<{ kind: "vehicle"; item: Vehicle } | { kind: "route"; item: Route } | null>(null);
  const [endTarget, setEndTarget] = useState<Assignment | null>(null);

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

  const loadSchoolProfile = useCallback(async () => {
    const schoolId = window.localStorage.getItem("educore-school-id");
    if (!schoolId) return undefined;
    return request<TravelPassSchoolProfile>(`/schools/${encodeURIComponent(schoolId)}`);
  }, [request]);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [transportData, studentData, feeData] = await Promise.all([
        request<TransportData>("/transport"),
        request<Student[]>("/students"),
        request<Fee[]>("/fees"),
      ]);
      setData(transportData);
      setStudents(studentData);
      setFees(feeData);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Unable to load transportation data.");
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

  const activeStudents = useMemo(() => students.filter((student) => student.status === "Active")
    .sort((left, right) => left.name.localeCompare(right.name)), [students]);
  const activeAssignments = data.assignments.filter((assignment) => !assignment.endedAt);
  const unassignedStudents = activeStudents.filter((student) => !activeAssignments.some((assignment) => assignment.studentId === student.id));
  const today = currentDateValue();
  function getValidTransportFee(studentId: string) {
    return fees
      .filter((fee) => fee.studentId === studentId
        && fee.category === "Transport"
        && fee.status === "Paid"
        && fee.balance === 0
        && Boolean(fee.validFrom && fee.validTo)
        && (fee.validFrom ?? "") <= today
        && (fee.validTo ?? "") >= today)
      .sort((left, right) => (right.validTo ?? "").localeCompare(left.validTo ?? ""))[0];
  }
  const eligibleStudents = unassignedStudents.filter((student) => Boolean(getValidTransportFee(student.id)));
  const activeRoutes = data.routes.filter((route) => route.status === "Active");
  const totalSeats = data.vehicles.filter((vehicle) => vehicle.status === "Active").reduce((total, vehicle) => total + vehicle.capacity, 0);
  const assignedStudents = data.vehicles.filter((vehicle) => vehicle.status === "Active").reduce((total, vehicle) => total + vehicle.assignedStudents, 0);
  const availableSeats = Math.max(0, totalSeats - assignedStudents);
  const assignableRoutes = activeRoutes.filter((route) => {
    const vehicle = data.vehicles.find((item) => item.id === route.vehicleId);
    return vehicle?.status === "Active" && vehicle.assignedStudents < vehicle.capacity;
  });
  const reportVehicle = data.vehicles.find((vehicle) => vehicle.id === reportVehicleId);
  const reportStudents = activeAssignments
    .filter((assignment) => data.routes.find((route) => route.id === assignment.routeId)?.vehicleId === reportVehicleId)
    .sort((left, right) => left.routeName.localeCompare(right.routeName)
      || left.pickupStop.localeCompare(right.pickupStop)
      || left.studentName.localeCompare(right.studentName));
  const assignmentRoute = data.routes.find((route) => route.id === assignmentForm.routeId);
  const assignmentStudentFee = assignmentForm.studentId ? getValidTransportFee(assignmentForm.studentId) : undefined;
  const pickupIndex = assignmentRoute?.stops.findIndex((stop) => stop === assignmentForm.pickupStop) ?? -1;
  const dropStops = assignmentRoute?.stops.slice(pickupIndex + 1) ?? [];
  const returnPickupIndex = assignmentRoute?.stops.findIndex((stop) => stop === assignmentForm.returnPickupStop) ?? -1;
  const returnPickupStops = assignmentRoute?.stops.slice(1).reverse() ?? [];
  const returnDropStops = returnPickupIndex > 0
    ? assignmentRoute?.stops.slice(0, returnPickupIndex).reverse() ?? []
    : [];
  const routesUsingVehicle = (vehicleId: string) => data.routes.filter((route) => route.vehicleId === vehicleId);

  const filteredVehicles = useMemo(() => data.vehicles.filter((vehicle) => {
    const searchable = `${vehicle.vehicleNumber} ${vehicle.vehicleType} ${vehicle.driverName} ${vehicle.driverPhone} ${vehicle.attendantName}`.toLowerCase();
    return searchable.includes(search.trim().toLowerCase())
      && (statusFilter === "all" || vehicle.status.toLowerCase() === statusFilter);
  }).sort((left, right) => left.vehicleNumber.localeCompare(right.vehicleNumber)), [data.vehicles, search, statusFilter]);
  const filteredRoutes = useMemo(() => data.routes.filter((route) => {
    const searchable = `${route.name} ${route.stops.join(" ")} ${route.vehicleNumber}`.toLowerCase();
    return searchable.includes(search.trim().toLowerCase())
      && (statusFilter === "all" || route.status.toLowerCase() === statusFilter);
  }).sort((left, right) => left.name.localeCompare(right.name)), [data.routes, search, statusFilter]);
  const filteredAssignments = useMemo(() => data.assignments.filter((assignment) => {
    const searchable = `${assignment.id} ${assignment.studentName} ${assignment.admissionNo} ${assignment.routeName} ${assignment.vehicleNumber} ${assignment.pickupStop} ${assignment.dropStop} ${assignment.returnPickupStop ?? ""} ${assignment.returnDropStop ?? ""}`.toLowerCase();
    const matchesStatus = statusFilter === "all" || (statusFilter === "active" ? !assignment.endedAt : Boolean(assignment.endedAt));
    return searchable.includes(search.trim().toLowerCase()) && matchesStatus;
  }).sort((left, right) => right.assignedAt.localeCompare(left.assignedAt)), [data.assignments, search, statusFilter]);

  function selectTab(nextTab: Tab) {
    setTab(nextTab);
    setSearch("");
    setStatusFilter("all");
  }

  function startCreateVehicle() {
    setEditingVehicleId("");
    setVehicleForm(emptyVehicle);
    setModalError("");
    setError("");
    setNotice("");
    setVehicleModal(true);
  }

  function startEditVehicle(vehicle: Vehicle) {
    setEditingVehicleId(vehicle.id);
    setVehicleForm({
      vehicleNumber: vehicle.vehicleNumber,
      vehicleType: vehicle.vehicleType,
      capacity: vehicle.capacity,
      driverName: vehicle.driverName,
      driverPhone: vehicle.driverPhone,
      attendantName: vehicle.attendantName,
      status: vehicle.status,
    });
    setModalError("");
    setVehicleModal(true);
  }

  function startCreateRoute() {
    setEditingRouteId("");
    setRouteForm(emptyRoute);
    setModalError("");
    setError("");
    setNotice("");
    setRouteModal(true);
  }

  function startEditRoute(route: Route) {
    setEditingRouteId(route.id);
    setRouteForm({
      name: route.name,
      stops: route.stops,
      vehicleId: route.vehicleId,
      monthlyFee: route.monthlyFee,
      status: route.status,
    });
    setModalError("");
    setRouteModal(true);
  }

  function startAssignment(routeId = "") {
    setAssignmentForm({ routeId, studentId: "", pickupStop: "", dropStop: "", returnPickupStop: "", returnDropStop: "" });
    setModalError("");
    setError("");
    setNotice("");
    setAssignmentModal(true);
  }

  async function saveVehicle(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setModalError("");
    const path = `/transport/vehicles${editingVehicleId ? `/${encodeURIComponent(editingVehicleId)}` : ""}`;
    try {
      await request(path, { method: editingVehicleId ? "PATCH" : "POST", body: JSON.stringify(vehicleForm) });
      setVehicleModal(false);
      setNotice(editingVehicleId ? "Vehicle details updated." : "Vehicle added to the fleet.");
      await loadData();
    } catch (saveError) {
      setModalError(saveError instanceof Error ? saveError.message : "Could not save this vehicle.");
    } finally {
      setSaving(false);
    }
  }

  async function saveRoute(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setModalError("");
    const payload = {
      ...routeForm,
      stops: routeForm.stops.map((stop) => stop.trim()).filter(Boolean),
      vehicleId: routeForm.vehicleId,
    };
    const path = `/transport/routes${editingRouteId ? `/${encodeURIComponent(editingRouteId)}` : ""}`;
    try {
      await request(path, { method: editingRouteId ? "PATCH" : "POST", body: JSON.stringify(payload) });
      setRouteModal(false);
      setNotice(editingRouteId ? "Route details updated." : "Route created.");
      await loadData();
    } catch (saveError) {
      setModalError(saveError instanceof Error ? saveError.message : "Could not save this route.");
    } finally {
      setSaving(false);
    }
  }

  async function createAssignment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setModalError("");
    try {
      const assignment = await request<Assignment>("/transport/assignments", { method: "POST", body: JSON.stringify(assignmentForm) });
      setAssignmentModal(false);
      setTab("assignments");
      setStatusFilter("all");
      try {
        await downloadTravelPass(assignment, await loadSchoolProfile());
        setNotice("Student assigned to transport. The travel pass has been downloaded.");
      } catch (passError) {
        setError(passError instanceof Error
          ? `Student assigned, but the travel pass could not be created: ${passError.message}`
          : "Student assigned, but the travel pass could not be created.");
      }

      await loadData();
    } catch (assignmentError) {
      setModalError(assignmentError instanceof Error ? assignmentError.message : "Could not assign transportation.");
    } finally {
      setSaving(false);
    }
  }

  async function handleTravelPassDownload(assignment: Assignment) {
    setError("");
    try {
      await downloadTravelPass(assignment, await loadSchoolProfile());
    } catch (passError) {
      setError(passError instanceof Error ? passError.message : "Could not download the student travel pass.");
    }
  }

  async function deleteItem() {
    if (!deleteTarget) return;
    setSaving(true);
    setError("");
    const endpoint = deleteTarget.kind === "vehicle"
      ? `/transport/vehicles/${encodeURIComponent(deleteTarget.item.id)}`
      : `/transport/routes/${encodeURIComponent(deleteTarget.item.id)}`;
    try {
      await request(endpoint, { method: "DELETE" });
      setDeleteTarget(null);
      setNotice(deleteTarget.kind === "vehicle" ? "Vehicle removed from the fleet." : "Route removed.");
      await loadData();
    } catch (deleteError) {
      setError(deleteError instanceof Error ? deleteError.message : "Could not remove this record.");
      setDeleteTarget(null);
    } finally {
      setSaving(false);
    }
  }

  async function endAssignment() {
    if (!endTarget) return;
    setSaving(true);
    setError("");
    try {
      await request(`/transport/assignments/${encodeURIComponent(endTarget.id)}/end`, { method: "PATCH" });
      setEndTarget(null);
      setNotice("Student transport assignment ended.");
      await loadData();
    } catch (endError) {
      setError(endError instanceof Error ? endError.message : "Could not end this assignment.");
      setEndTarget(null);
    } finally {
      setSaving(false);
    }
  }

  function exportRows() {
    const rows: Array<Array<string | number>> = tab === "vehicles"
      ? [
        ["Vehicle number", "Type", "Capacity", "Assigned students", "Driver", "Driver phone", "Attendant", "Status"],
        ...filteredVehicles.map((vehicle) => [vehicle.vehicleNumber, vehicle.vehicleType, vehicle.capacity, vehicle.assignedStudents, vehicle.driverName, vehicle.driverPhone, vehicle.attendantName, vehicle.status]),
      ]
      : tab === "routes"
        ? [
          ["Route", "Stops in order", "Vehicle", "Students assigned", "Monthly fee", "Status"],
          ...filteredRoutes.map((route) => [route.name, route.stops.join(" → "), route.vehicleNumber || "Unassigned", route.assignedStudents, route.monthlyFee, route.status]),
        ]
        : [
          ["Assignment ID", "Student", "Admission number", "Class", "Route", "Vehicle", "House-to-school pickup", "House-to-school drop-off", "School-to-house pickup", "School-to-house drop-off", "Monthly fee", "Assigned", "Status"],
          ...filteredAssignments.map((assignment) => [
            assignment.id,
            assignment.studentName,
            assignment.admissionNo,
            `${assignment.course} ${assignment.division}`.trim(),
            assignment.routeName,
            assignment.vehicleNumber,
            assignment.pickupStop,
            assignment.dropStop,
            assignment.returnPickupStop ?? assignment.dropStop,
            assignment.returnDropStop ?? assignment.pickupStop,
            assignment.monthlyFee,
            formatDate(assignment.assignedAt),
            assignment.endedAt ? `Ended ${formatDate(assignment.endedAt)}` : "Active",
          ]),
        ];
    const csv = `\uFEFF${rows.map((row) => row.map(csvCell).join(",")).join("\r\n")}`;
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `transport-${tab}-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function downloadVehicleRoster() {
    if (!reportVehicle || reportStudents.length === 0) return;
    const rows: Array<Array<string | number>> = [
      ["Vehicle", "Vehicle type", "Seat capacity", "Driver", "Route", "Student name", "Admission number", "Class / division", "House-to-school pickup", "House-to-school drop-off", "School-to-house pickup", "School-to-house drop-off", "Monthly fee (INR)", "Assigned on"],
      ...reportStudents.map((assignment) => [
        reportVehicle.vehicleNumber,
        reportVehicle.vehicleType,
        reportVehicle.capacity,
        reportVehicle.driverName,
        assignment.routeName,
        assignment.studentName,
        assignment.admissionNo,
        [assignment.course, assignment.division].filter(Boolean).join(" · "),
        assignment.pickupStop,
        assignment.dropStop,
        assignment.returnPickupStop ?? assignment.dropStop,
        assignment.returnDropStop ?? assignment.pickupStop,
        assignment.monthlyFee.toFixed(2),
        formatDate(assignment.assignedAt),
      ]),
    ];
    const csv = `\uFEFF${rows.map((row) => row.map(csvCell).join(",")).join("\r\n")}`;
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    const safeVehicleNumber = reportVehicle.vehicleNumber.replace(/[^\w.-]+/g, "-");
    link.href = url;
    link.download = `transport-students-${safeVehicleNumber}-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  if (!ready) return null;

  const activeCount = (tab === "vehicles" ? filteredVehicles.length : tab === "routes" ? filteredRoutes.length : filteredAssignments.length);
  const exportDisabled = activeCount === 0;
  const assignableVehicleOptions = data.vehicles.filter((vehicle) => vehicle.status === "Active"
    || vehicle.id === routeForm.vehicleId);

  return (
    <main className={styles.page}>
      <header className={styles.header}>
        <button className={styles.backButton} onClick={() => router.push("/dashboard")} aria-label="Back to dashboard"><ArrowLeft size={18} /></button>
        <div className={styles.brandIcon}><Bus size={20} /></div>
        <div className={styles.heading}><span>School ERP · Student services</span><h1>Transportation</h1><p>Manage routes, fleet, and student transport assignments.</p></div>
        <button className={styles.setupLink} onClick={() => router.push("/dashboard/students")}><UsersRound size={15} /> Students <ArrowUpRight size={13} /></button>
      </header>

      {error && <div className={styles.errorBanner} role="alert">{error}<button onClick={() => { void loadData(); }}>Retry</button></div>}
      {notice && <div className={styles.noticeBanner} role="status"><Check size={15} />{notice}<button onClick={() => setNotice("")} aria-label="Dismiss message">×</button></div>}

      <section className={styles.stats} aria-label="Transportation overview">
        <article className={styles.statCard}><div className={`${styles.statIcon} ${styles.blue}`}><Bus size={19} /></div><div><span>Fleet vehicles</span><strong>{data.vehicles.length}</strong><small>{data.vehicles.filter((vehicle) => vehicle.status === "Active").length} active</small></div></article>
        <article className={styles.statCard}><div className={`${styles.statIcon} ${styles.violet}`}><MapPin size={19} /></div><div><span>Active routes</span><strong>{activeRoutes.length}</strong><small>{data.routes.length} routes in total</small></div></article>
        <article className={styles.statCard}><div className={`${styles.statIcon} ${styles.green}`}><UsersRound size={19} /></div><div><span>Students assigned</span><strong>{activeAssignments.length}</strong><small>Active transport users</small></div></article>
        <article className={styles.statCard}><div className={`${styles.statIcon} ${styles.orange}`}><ArrowRight size={19} /></div><div><span>Seats available</span><strong>{availableSeats}</strong><small>{assignedStudents} of {totalSeats} active seats used</small></div></article>
      </section>

      {(data.vehicles.length === 0 || data.routes.length === 0 || activeStudents.length === 0) && !loading && (
        <section className={styles.setupNotice}>
          <Bus size={18} />
          <div><strong>Transportation setup</strong><span>{data.vehicles.length === 0 ? "Add a vehicle to your fleet." : data.routes.length === 0 ? "Create a route and order its stops." : "Add active students to make assignments."}</span></div>
          {data.vehicles.length === 0 && <button onClick={() => { selectTab("vehicles"); startCreateVehicle(); }}>Add vehicle <ArrowUpRight size={13} /></button>}
          {data.vehicles.length > 0 && data.routes.length === 0 && <button onClick={() => { selectTab("routes"); startCreateRoute(); }}>Create route <ArrowUpRight size={13} /></button>}
          {activeStudents.length === 0 && <button onClick={() => router.push("/dashboard/students")}>Manage students <ArrowUpRight size={13} /></button>}
        </section>
      )}

      <section className={styles.workspace}>
        <div className={styles.workspaceHeader}>
          <div className={styles.tabs} role="tablist" aria-label="Transportation management">
            <button role="tab" aria-selected={tab === "routes"} className={tab === "routes" ? styles.activeTab : ""} onClick={() => selectTab("routes")}><MapPin size={14} /> Routes <span>{data.routes.length}</span></button>
            <button role="tab" aria-selected={tab === "vehicles"} className={tab === "vehicles" ? styles.activeTab : ""} onClick={() => selectTab("vehicles")}><Bus size={14} /> Fleet <span>{data.vehicles.length}</span></button>
            <button role="tab" aria-selected={tab === "assignments"} className={tab === "assignments" ? styles.activeTab : ""} onClick={() => selectTab("assignments")}><UsersRound size={14} /> Assignments <span>{activeAssignments.length}</span></button>
          </div>
          <div className={styles.headerActions}>
            <button className={styles.secondaryButton} onClick={exportRows} disabled={exportDisabled}><Download size={15} /> Export CSV</button>
            {tab === "routes" && <button className={styles.primaryButton} onClick={startCreateRoute}><Plus size={15} /> Add route</button>}
            {tab === "vehicles" && <button className={styles.primaryButton} onClick={startCreateVehicle}><Plus size={15} /> Add vehicle</button>}
            {tab === "assignments" && <button className={styles.primaryButton} onClick={() => startAssignment()} disabled={!assignableRoutes.length || !unassignedStudents.length}><Plus size={15} /> Assign student</button>}
          </div>
        </div>

        {tab === "assignments" && (
          <div className={styles.vehicleReportBar}>
            <div className={styles.vehicleReportIntro}><strong>Download student list by vehicle</strong><span>Choose a vehicle to export its currently assigned students and stop details.</span></div>
            <label><span>Vehicle</span><select value={reportVehicleId} onChange={(event) => setReportVehicleId(event.target.value)}><option value="">Select a vehicle</option>{data.vehicles.map((vehicle) => <option value={vehicle.id} key={vehicle.id}>{vehicle.vehicleNumber} · {vehicle.vehicleType}</option>)}</select></label>
            {reportVehicle && <span className={styles.rosterCount}>{reportStudents.length} student{reportStudents.length === 1 ? "" : "s"} · {reportVehicle.assignedStudents}/{reportVehicle.capacity} seats</span>}
            <button className={styles.rosterDownload} onClick={downloadVehicleRoster} disabled={!reportVehicle || reportStudents.length === 0}><Download size={15} /> Download list</button>
          </div>
        )}

        <div className={styles.filters}>
          <label className={styles.search}><Search size={16} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder={tab === "routes" ? "Search routes, stops, vehicles…" : tab === "vehicles" ? "Search registration, driver…" : "Search student, route, admission number…"} aria-label="Search transportation" /></label>
          <label className={styles.statusFilter}><span>Status</span><select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}>
            <option value="all">All statuses</option>
            {tab === "vehicles" ? <><option value="active">Active</option><option value="maintenance">Maintenance</option></> : tab === "routes" ? <><option value="active">Active</option><option value="inactive">Inactive</option></> : <><option value="active">Currently assigned</option><option value="ended">Ended</option></>}
          </select><ChevronDown size={13} /></label>
        </div>

        {loading ? <div className={styles.emptyState}>Loading transportation records…</div> : tab === "vehicles" ? (
          filteredVehicles.length ? (
            <div className={styles.tableWrap}>
              <table>
                <thead><tr><th>Vehicle</th><th>Driver / attendant</th><th>Capacity</th><th>Routes</th><th>Status</th><th>Actions</th></tr></thead>
                <tbody>{filteredVehicles.map((vehicle) => {
                  const linkedRoutes = routesUsingVehicle(vehicle.id);
                  return <tr key={vehicle.id}>
                    <td><div className={styles.vehicleCell}><div className={styles.vehicleIcon}><Bus size={18} /></div><div><strong>{vehicle.vehicleNumber}</strong><small>{vehicle.vehicleType} · {vehicle.id}</small></div></div></td>
                    <td><strong>{vehicle.driverName}</strong><small>{vehicle.driverPhone}</small>{vehicle.attendantName && <small>Attendant: {vehicle.attendantName}</small>}</td>
                    <td><div className={styles.capacityCell}><strong>{vehicle.assignedStudents} / {vehicle.capacity}</strong><div className={styles.capacityTrack}><i style={{ width: `${Math.min(100, vehicle.assignedStudents / vehicle.capacity * 100)}%` }} /></div><small>{Math.max(0, vehicle.capacity - vehicle.assignedStudents)} seats free</small></div></td>
                    <td><span className={styles.routeCount}>{linkedRoutes.length} route{linkedRoutes.length === 1 ? "" : "s"}</span><small>{linkedRoutes.map((route) => route.name).join(", ") || "Not assigned"}</small></td>
                    <td><span className={`${styles.statusBadge} ${vehicle.status === "Active" ? styles.activeStatus : styles.maintenance}`}>{vehicle.status}</span></td>
                    <td><div className={styles.rowActions}><button onClick={() => startEditVehicle(vehicle)} aria-label={`Edit ${vehicle.vehicleNumber}`}><Pencil size={14} /> Edit</button><button className={styles.deleteButton} onClick={() => setDeleteTarget({ kind: "vehicle", item: vehicle })} disabled={linkedRoutes.length > 0} title={linkedRoutes.length ? "Remove this vehicle from its routes first" : "Delete vehicle"} aria-label={`Delete ${vehicle.vehicleNumber}`}><Trash2 size={14} /></button></div></td>
                  </tr>;
                })}</tbody>
              </table>
              <div className={styles.tableFooter}>Showing {filteredVehicles.length} vehicle{filteredVehicles.length === 1 ? "" : "s"} · {totalSeats} seats across active fleet</div>
            </div>
          ) : <div className={styles.emptyState}><div className={styles.emptyIcon}><Bus size={22} /></div><h3>{data.vehicles.length ? "No vehicles match these filters" : "Fleet not set up yet"}</h3><p>{data.vehicles.length ? "Try a different search or status." : "Add a vehicle and driver details before assigning routes."}</p>{!data.vehicles.length && <button className={styles.primaryButton} onClick={startCreateVehicle}><Plus size={15} /> Add vehicle</button>}</div>
        ) : tab === "routes" ? (
          filteredRoutes.length ? (
            <div className={styles.tableWrap}>
              <table>
                <thead><tr><th>Route &amp; stops</th><th>Assigned vehicle</th><th>Students / seats</th><th>Monthly fee</th><th>Status</th><th>Actions</th></tr></thead>
                <tbody>{filteredRoutes.map((route) => {
                  const vehicle = data.vehicles.find((item) => item.id === route.vehicleId);
                  const capacity = vehicle?.capacity ?? 0;
                  return <tr key={route.id}>
                    <td><div className={styles.routeCell}><strong>{route.name}</strong><div className={styles.stopSequence}>{route.stops.map((stop, index) => <span key={`${route.id}-${index}`}><i>{index + 1}</i>{stop}{index < route.stops.length - 1 && <ArrowRight size={12} />}</span>)}</div><small>{route.id}</small></div></td>
                    <td>{vehicle ? <><strong>{vehicle.vehicleNumber}</strong><small>{vehicle.vehicleType} · {vehicle.driverName}</small></> : <span className={styles.unassigned}>Vehicle not assigned</span>}</td>
                    <td><strong>{route.assignedStudents} students on route</strong><small>{vehicle ? `${vehicle.assignedStudents} / ${capacity} seats used on vehicle` : "Assign a vehicle"}</small></td>
                    <td><strong>{moneyFormat.format(route.monthlyFee)}</strong><small>per student / month</small></td>
                    <td><span className={`${styles.statusBadge} ${route.status === "Active" ? styles.activeStatus : styles.inactive}`}>{route.status}</span></td>
                    <td><div className={styles.rowActions}><button onClick={() => startAssignment(route.id)} disabled={route.status !== "Active" || vehicle?.status !== "Active" || !vehicle || vehicle.assignedStudents >= vehicle.capacity || !unassignedStudents.length} aria-label={`Assign student to ${route.name}`}><Plus size={14} /> Assign</button><button onClick={() => startEditRoute(route)} aria-label={`Edit ${route.name}`}><Pencil size={14} /></button><button className={styles.deleteButton} onClick={() => setDeleteTarget({ kind: "route", item: route })} disabled={route.assignedStudents > 0} title={route.assignedStudents ? "End active student assignments first" : "Delete route"} aria-label={`Delete ${route.name}`}><Trash2 size={14} /></button></div></td>
                  </tr>;
                })}</tbody>
              </table>
              <div className={styles.tableFooter}>Showing {filteredRoutes.length} route{filteredRoutes.length === 1 ? "" : "s"} · Stops are ordered house-to-school; the return trip uses the reverse order</div>
            </div>
          ) : <div className={styles.emptyState}><div className={styles.emptyIcon}><MapPin size={22} /></div><h3>{data.routes.length ? "No routes match these filters" : "No transport routes yet"}</h3><p>{data.routes.length ? "Try another search or status." : "Create a route with its ordered stops, vehicle, and monthly charge."}</p>{!data.routes.length && <button className={styles.primaryButton} onClick={startCreateRoute}><Plus size={15} /> Create first route</button>}</div>
        ) : (
          filteredAssignments.length ? (
            <div className={styles.tableWrap}>
              <table>
                <thead><tr><th>Student</th><th>Route / vehicle</th><th>Two-way pickup &amp; drop-off</th><th>Monthly fee</th><th>Assigned</th><th>Status / action</th></tr></thead>
                <tbody>{filteredAssignments.map((assignment) => (
                  <tr key={assignment.id}>
                    <td><div className={styles.studentCell}><div className={styles.studentIcon}><UserRound size={16} /></div><div><strong>{assignment.studentName}</strong><small>{assignment.admissionNo}{assignment.course ? ` · ${assignment.course}${assignment.division ? `-${assignment.division}` : ""}` : ""}</small><small>{assignment.id}</small></div></div></td>
                    <td><strong>{assignment.routeName}</strong><small>{assignment.vehicleNumber}</small></td>
                    <td><div className={styles.assignmentDirections}>
                      <div><strong>House → school</strong><small>Pickup: {assignment.pickupStop} → Drop: {assignment.dropStop}</small></div>
                      <div><strong>School → house</strong><small>Pickup: {assignment.returnPickupStop ?? assignment.dropStop} → Drop: {assignment.returnDropStop ?? assignment.pickupStop}</small></div>
                    </div></td>
                    <td><strong>{moneyFormat.format(assignment.monthlyFee)}</strong><small>per month</small></td>
                    <td><strong>{formatDate(assignment.assignedAt)}</strong>{assignment.endedAt && <small>Ended {formatDate(assignment.endedAt)}</small>}</td>
                    <td><div className={styles.assignmentActions}>
                      {!assignment.endedAt && assignment.validFrom && assignment.validTo && <button className={styles.passButton} onClick={() => { void handleTravelPassDownload(assignment); }} aria-label={`Download travel pass for ${assignment.studentName}`}><FileDown size={14} /> Travel pass</button>}
                      {assignment.endedAt ? <span className={`${styles.statusBadge} ${styles.inactive}`}>Ended</span> : <button className={styles.endButton} onClick={() => setEndTarget(assignment)}><Check size={14} /> End assignment</button>}
                    </div></td>
                  </tr>
                ))}</tbody>
              </table>
              <div className={styles.tableFooter}>Showing {filteredAssignments.length} assignment record{filteredAssignments.length === 1 ? "" : "s"} · {activeAssignments.length} currently active</div>
            </div>
          ) : <div className={styles.emptyState}><div className={styles.emptyIcon}><UsersRound size={22} /></div><h3>{data.assignments.length ? "No assignments match these filters" : "No student assignments yet"}</h3><p>{data.assignments.length ? "Try another search or status." : "Assign an active student with a fully paid, currently valid transport fee to a route."}</p>{!data.assignments.length && <button className={styles.primaryButton} onClick={() => startAssignment()} disabled={!assignableRoutes.length || !unassignedStudents.length}><Plus size={15} /> Assign first student</button>}</div>
        )}
      </section>

      {vehicleModal && (
        <div className={styles.backdrop} role="presentation" onMouseDown={() => { if (!saving) setVehicleModal(false); }}>
          <form className={styles.modal} onSubmit={saveVehicle} onMouseDown={(event) => event.stopPropagation()}>
            <div className={styles.modalHeader}><div><span>TRANSPORT FLEET</span><h2>{editingVehicleId ? "Edit vehicle" : "Add a vehicle"}</h2><p>Register vehicle and driver details for route planning.</p></div><button type="button" className={styles.closeButton} onClick={() => setVehicleModal(false)} aria-label="Close">×</button></div>
            <div className={styles.formGrid}>
              <label>Vehicle registration<input required maxLength={24} value={vehicleForm.vehicleNumber} onChange={(event) => setVehicleForm({ ...vehicleForm, vehicleNumber: event.target.value.toUpperCase() })} placeholder="e.g. KA 01 AB 1234" /></label>
              <label>Vehicle type<select value={vehicleForm.vehicleType} onChange={(event) => setVehicleForm({ ...vehicleForm, vehicleType: event.target.value })}>{vehicleTypes.map((type) => <option key={type}>{type}</option>)}</select></label>
              <label>Seating capacity<input type="number" min={1} max={1000} step={1} required value={vehicleForm.capacity} onChange={(event) => setVehicleForm({ ...vehicleForm, capacity: Number(event.target.value) })} /></label>
              <label>Vehicle status<select value={vehicleForm.status} onChange={(event) => setVehicleForm({ ...vehicleForm, status: event.target.value as VehicleForm["status"] })}><option>Active</option><option>Maintenance</option></select></label>
              <label>Driver name<input required maxLength={120} value={vehicleForm.driverName} onChange={(event) => setVehicleForm({ ...vehicleForm, driverName: event.target.value })} /></label>
              <PhoneInput label="Driver phone" required value={vehicleForm.driverPhone} onChange={(driverPhone) => setVehicleForm((current) => ({ ...current, driverPhone }))} placeholder="98765 43210" />
              <label className={styles.fullWidth}>Attendant name <span className={styles.optional}>(optional)</span><input maxLength={120} value={vehicleForm.attendantName} onChange={(event) => setVehicleForm({ ...vehicleForm, attendantName: event.target.value })} /></label>
            </div>
            {modalError && <div className={styles.modalError} role="alert">{modalError}</div>}
            <div className={styles.modalActions}><button type="button" className={styles.secondaryButton} onClick={() => setVehicleModal(false)} disabled={saving}>Cancel</button><button type="submit" className={styles.primaryButton} disabled={saving}>{saving ? "Saving…" : editingVehicleId ? "Save changes" : "Add vehicle"}</button></div>
          </form>
        </div>
      )}

      {routeModal && (
        <div className={styles.backdrop} role="presentation" onMouseDown={() => { if (!saving) setRouteModal(false); }}>
          <form className={styles.modal} onSubmit={saveRoute} onMouseDown={(event) => event.stopPropagation()}>
            <div className={styles.modalHeader}><div><span>ROUTE PLANNING</span><h2>{editingRouteId ? "Edit transport route" : "Create transport route"}</h2><p>Add the route stops in house-to-school order; the return trip follows them in reverse.</p></div><button type="button" className={styles.closeButton} onClick={() => setRouteModal(false)} aria-label="Close">×</button></div>
            <div className={styles.formGrid}>
              <label className={styles.fullWidth}>Route name<input required maxLength={100} value={routeForm.name} onChange={(event) => setRouteForm({ ...routeForm, name: event.target.value })} placeholder="e.g. North Campus Route" /></label>
              <label className={`${styles.fullWidth} ${styles.stopInput}`}>House-to-school ordered stops<textarea required rows={5} value={routeForm.stops.join("\n")} onChange={(event) => setRouteForm({ ...routeForm, stops: event.target.value.split(/\r?\n/) })} placeholder={"Enter one stop per line, in house-to-school order\nNorth Campus\nCentral Park\nSchool Gate"} /><small>Enter 2–40 unique stops, one per line. Return trips follow this stop order in reverse.</small></label>
              <label>Assigned vehicle<select value={routeForm.vehicleId} onChange={(event) => setRouteForm({ ...routeForm, vehicleId: event.target.value })}><option value="">Not assigned yet</option>{assignableVehicleOptions.map((vehicle) => <option value={vehicle.id} key={vehicle.id}>{vehicle.vehicleNumber} · {vehicle.vehicleType} · {vehicle.capacity} seats{vehicle.status === "Maintenance" ? " · Maintenance" : ""}</option>)}</select></label>
              <label>Monthly fee per student<input type="number" min={0} max={10000000} step="0.01" required value={routeForm.monthlyFee} onChange={(event) => setRouteForm({ ...routeForm, monthlyFee: Number(event.target.value) })} /></label>
              <label className={styles.fullWidth}>Route status<select value={routeForm.status} onChange={(event) => setRouteForm({ ...routeForm, status: event.target.value as RouteForm["status"] })}><option>Active</option><option>Inactive</option></select></label>
            </div>
            {modalError && <div className={styles.modalError} role="alert">{modalError}</div>}
            <div className={styles.modalActions}><button type="button" className={styles.secondaryButton} onClick={() => setRouteModal(false)} disabled={saving}>Cancel</button><button type="submit" className={styles.primaryButton} disabled={saving}>{saving ? "Saving…" : editingRouteId ? "Save route" : "Create route"}</button></div>
          </form>
        </div>
      )}

      {assignmentModal && (
        <div className={styles.backdrop} role="presentation" onMouseDown={() => { if (!saving) setAssignmentModal(false); }}>
          <form className={styles.modal} onSubmit={createAssignment} onMouseDown={(event) => event.stopPropagation()}>
            <div className={styles.modalHeader}><div><span>STUDENT TRANSPORT</span><h2>Assign a student</h2><p>Choose separate pickup and drop-off points for both travel directions.</p></div><button type="button" className={styles.closeButton} onClick={() => setAssignmentModal(false)} aria-label="Close">×</button></div>
            <div className={styles.formGrid}>
              <label className={styles.fullWidth}>Route<select required value={assignmentForm.routeId} onChange={(event) => setAssignmentForm({ ...assignmentForm, routeId: event.target.value, pickupStop: "", dropStop: "", returnPickupStop: "", returnDropStop: "" })}><option value="">Select an available route</option>{assignableRoutes.map((route) => {
                const vehicle = data.vehicles.find((item) => item.id === route.vehicleId);
                return <option value={route.id} key={route.id}>{route.name} · {vehicle?.vehicleNumber} · {Math.max(0, (vehicle?.capacity ?? 0) - (vehicle?.assignedStudents ?? 0))} seats left</option>;
              })}</select></label>
              <label className={styles.fullWidth}>Student<select required value={assignmentForm.studentId} onChange={(event) => setAssignmentForm({ ...assignmentForm, studentId: event.target.value })}><option value="">Select student with valid paid fee</option>{eligibleStudents.map((student) => {
                const fee = getValidTransportFee(student.id);
                return <option value={student.id} key={student.id}>{student.name} · {student.admissionNo}{student.course ? ` · ${student.course}${student.division ? `-${student.division}` : ""}` : ""} · valid through {fee?.validTo ? formatDate(fee.validTo) : ""}</option>;
              })}</select></label>
              <label>House → school · Pickup point<select required value={assignmentForm.pickupStop} disabled={!assignmentRoute} onChange={(event) => setAssignmentForm({ ...assignmentForm, pickupStop: event.target.value, dropStop: "" })}><option value="">Select house pickup point</option>{assignmentRoute?.stops.slice(0, -1).map((stop, index) => <option value={stop} key={`${stop}-${index}`}>{index + 1}. {stop}</option>)}</select></label>
              <label>House → school · Drop point<select required value={assignmentForm.dropStop} disabled={!assignmentForm.pickupStop} onChange={(event) => setAssignmentForm({ ...assignmentForm, dropStop: event.target.value })}><option value="">Select school drop point</option>{dropStops.map((stop, index) => <option value={stop} key={`${stop}-${index}`}>{pickupIndex + index + 2}. {stop}</option>)}</select></label>
              <label>School → house · Pickup point<select required value={assignmentForm.returnPickupStop} disabled={!assignmentRoute} onChange={(event) => setAssignmentForm({ ...assignmentForm, returnPickupStop: event.target.value, returnDropStop: "" })}><option value="">Select school pickup point</option>{returnPickupStops.map((stop) => <option value={stop} key={stop}>{(assignmentRoute?.stops.indexOf(stop) ?? -1) + 1}. {stop}</option>)}</select></label>
              <label>School → house · Drop point<select required value={assignmentForm.returnDropStop} disabled={!assignmentForm.returnPickupStop} onChange={(event) => setAssignmentForm({ ...assignmentForm, returnDropStop: event.target.value })}><option value="">Select house drop point</option>{returnDropStops.map((stop) => <option value={stop} key={stop}>{(assignmentRoute?.stops.indexOf(stop) ?? -1) + 1}. {stop}</option>)}</select></label>
            </div>
            {assignmentRoute && <div className={styles.assignmentSummary}><Bus size={15} /><span>{data.vehicles.find((vehicle) => vehicle.id === assignmentRoute.vehicleId)?.vehicleNumber} · {moneyFormat.format(assignmentRoute.monthlyFee)} per month</span><span>{assignmentRoute.assignedStudents} student{assignmentRoute.assignedStudents === 1 ? "" : "s"} assigned</span></div>}
            {assignmentStudentFee?.validFrom && assignmentStudentFee.validTo && <div className={styles.feeSummary}><Check size={14} /><span>Transport fee paid · valid {formatDate(assignmentStudentFee.validFrom)} to {formatDate(assignmentStudentFee.validTo)}</span></div>}
            {!assignableRoutes.length && <div className={styles.modalHint}>No active route with an available active vehicle is ready for assignments.</div>}
            {assignableRoutes.length > 0 && !eligibleStudents.length && <div className={styles.modalHint}><span>{unassignedStudents.length ? "No unassigned active student has a fully paid transport fee valid today. Create a Transport fee invoice with validity dates and record the full payment." : "All active students already have a transport assignment."}</span>{unassignedStudents.length > 0 && <button type="button" onClick={() => router.push("/dashboard/fees")}>Open Fees</button>}</div>}
            {modalError && <div className={styles.modalError} role="alert">{modalError}</div>}
            <div className={styles.modalActions}><button type="button" className={styles.secondaryButton} onClick={() => setAssignmentModal(false)} disabled={saving}>Cancel</button><button type="submit" className={styles.primaryButton} disabled={saving || !assignableRoutes.length || !eligibleStudents.length}>{saving ? "Assigning…" : "Assign student"}</button></div>
          </form>
        </div>
      )}

      {deleteTarget && (
        <div className={styles.backdrop} role="presentation" onMouseDown={() => { if (!saving) setDeleteTarget(null); }}>
          <section className={styles.confirmModal} role="dialog" aria-modal="true" aria-labelledby="delete-transport-title" onMouseDown={(event) => event.stopPropagation()}>
            <div className={styles.deleteIconWrap}><Trash2 size={18} /></div><h2 id="delete-transport-title">Delete {deleteTarget.kind === "vehicle" ? "vehicle" : "route"}?</h2>
            <p><strong>{deleteTarget.kind === "vehicle" ? deleteTarget.item.vehicleNumber : deleteTarget.item.name}</strong> will be removed. {deleteTarget.kind === "route" ? "Past assignment records remain in the history." : "Remove the vehicle from its routes first."}</p>
            <div className={styles.modalActions}><button className={styles.secondaryButton} onClick={() => setDeleteTarget(null)} disabled={saving}>Cancel</button><button className={styles.deleteConfirm} onClick={() => { void deleteItem(); }} disabled={saving}>{saving ? "Deleting…" : "Delete"}</button></div>
          </section>
        </div>
      )}

      {endTarget && (
        <div className={styles.backdrop} role="presentation" onMouseDown={() => { if (!saving) setEndTarget(null); }}>
          <section className={styles.confirmModal} role="dialog" aria-modal="true" aria-labelledby="end-transport-title" onMouseDown={(event) => event.stopPropagation()}>
            <div className={styles.endIconWrap}><Check size={18} /></div><h2 id="end-transport-title">End transport assignment?</h2>
            <p><strong>{endTarget.studentName}</strong> will no longer be assigned to {endTarget.routeName}. The record remains in assignment history.</p>
            <div className={styles.modalActions}><button className={styles.secondaryButton} onClick={() => setEndTarget(null)} disabled={saving}>Keep assignment</button><button className={styles.primaryButton} onClick={() => { void endAssignment(); }} disabled={saving}>{saving ? "Updating…" : "End assignment"}</button></div>
          </section>
        </div>
      )}
    </main>
  );
}
