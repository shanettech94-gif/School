import QRCode from "qrcode";

/**
 * A scannable QR code as one SVG path (one 1×1 square per dark module), drawn in a
 * `size`×`size` grid. Draw it inside a white square with a quiet zone of 2 modules.
 */
export function qrPath(text: string) {
  const { modules } = QRCode.create(text, { errorCorrectionLevel: "M" });
  const size = modules.size;
  let path = "";
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (modules.data[y * size + x]) path += `M${x} ${y}h1v1h-1z`;
    }
  }
  return { size, path };
}

/** What a student's ID card QR code holds: enough to look the student up, nothing private. */
export function studentQrText(student: { id: string; admissionNo: string; schoolId?: string }) {
  return `NEXALYS-STUDENT|${student.schoolId ?? ""}|${student.id}|${student.admissionNo}`;
}
