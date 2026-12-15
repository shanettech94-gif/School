export const documentTypes = [
  { key: "idCard", label: "Student ID card", title: "STUDENT ID CARD", subtitle: "OFFICIAL STUDENT IDENTIFICATION", footer: "School identification card" },
  { key: "travelPass", label: "Travel pass", title: "STUDENT TRAVEL PASS", subtitle: "KEEP THIS PASS WITH THE STUDENT", footer: "Present this pass to transport staff when requested." },
  { key: "invoice", label: "Fee invoice", title: "FEE INVOICE", subtitle: "Payment due as shown below", footer: "Please retain this invoice for your records." },
  { key: "receipt", label: "Payment receipt", title: "PAYMENT RECEIPT", subtitle: "Payment confirmation", footer: "Thank you for your payment." },
] as const;

export type DocumentType = (typeof documentTypes)[number]["key"];
export type DocumentTemplate = "classic" | "modern" | "minimal";
export type DocumentFont = "Arial" | "Georgia" | "Verdana" | "Courier New";

export type DocumentDesign = {
  template: DocumentTemplate;
  primaryColor: string;
  accentColor: string;
  fontFamily: DocumentFont;
  title: string;
  subtitle: string;
  footer: string;
  showLogo: boolean;
  showSchoolContact: boolean;
};

export type SchoolDocumentDesigns = Record<DocumentType, DocumentDesign>;

export const documentTemplates: Array<{ id: DocumentTemplate; label: string; description: string }> = [
  { id: "classic", label: "Classic", description: "Bold color header and traditional details" },
  { id: "modern", label: "Modern", description: "Color blocks with a clean contemporary feel" },
  { id: "minimal", label: "Minimal", description: "Light layout with restrained accent color" },
];

export const documentFonts: DocumentFont[] = ["Arial", "Georgia", "Verdana", "Courier New"];

export const defaultDocumentDesigns: SchoolDocumentDesigns = {
  idCard: {
    template: "classic",
    primaryColor: "#09255f",
    accentColor: "#91b7ff",
    fontFamily: "Arial",
    title: "STUDENT IDENTITY CARD",
    subtitle: "LEARN  ·  GROW  ·  ACHIEVE",
    footer: "Official student identification",
    showLogo: true,
    showSchoolContact: true,
  },
  travelPass: {
    template: "modern",
    primaryColor: "#304db9",
    accentColor: "#80d7c6",
    fontFamily: "Arial",
    title: "STUDENT TRAVEL PASS",
    subtitle: "KEEP THIS PASS WITH THE STUDENT",
    footer: "Present this pass to transport staff when requested.",
    showLogo: true,
    showSchoolContact: true,
  },
  invoice: {
    template: "classic",
    primaryColor: "#172b4d",
    accentColor: "#526bd0",
    fontFamily: "Arial",
    title: "FEE INVOICE",
    subtitle: "Payment due as shown below",
    footer: "Please retain this invoice for your records.",
    showLogo: true,
    showSchoolContact: true,
  },
  receipt: {
    template: "minimal",
    primaryColor: "#155b4c",
    accentColor: "#66cfaa",
    fontFamily: "Arial",
    title: "PAYMENT RECEIPT",
    subtitle: "Payment confirmation",
    footer: "Thank you for your payment.",
    showLogo: true,
    showSchoolContact: true,
  },
};

export function getDocumentDesigns(saved?: Partial<SchoolDocumentDesigns> | null): SchoolDocumentDesigns {
  return {
    idCard: { ...defaultDocumentDesigns.idCard, ...(saved?.idCard ?? {}) },
    travelPass: { ...defaultDocumentDesigns.travelPass, ...(saved?.travelPass ?? {}) },
    invoice: { ...defaultDocumentDesigns.invoice, ...(saved?.invoice ?? {}) },
    receipt: { ...defaultDocumentDesigns.receipt, ...(saved?.receipt ?? {}) },
  };
}
