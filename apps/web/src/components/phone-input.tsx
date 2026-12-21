"use client";

import { useState } from "react";
import styles from "./phone-input.module.css";

/** Calling codes offered in phone fields. India is first because it is the default. */
export const countryCodes = [
  { code: "+91", country: "India" },
  { code: "+971", country: "UAE" },
  { code: "+966", country: "Saudi Arabia" },
  { code: "+974", country: "Qatar" },
  { code: "+965", country: "Kuwait" },
  { code: "+968", country: "Oman" },
  { code: "+973", country: "Bahrain" },
  { code: "+1", country: "USA / Canada" },
  { code: "+44", country: "UK" },
  { code: "+61", country: "Australia" },
  { code: "+64", country: "New Zealand" },
  { code: "+65", country: "Singapore" },
  { code: "+60", country: "Malaysia" },
  { code: "+94", country: "Sri Lanka" },
  { code: "+977", country: "Nepal" },
  { code: "+880", country: "Bangladesh" },
  { code: "+92", country: "Pakistan" },
  { code: "+49", country: "Germany" },
  { code: "+33", country: "France" },
  { code: "+39", country: "Italy" },
  { code: "+353", country: "Ireland" },
  { code: "+27", country: "South Africa" },
  { code: "+254", country: "Kenya" },
  { code: "+234", country: "Nigeria" },
] as const;

export const DEFAULT_COUNTRY_CODE = "+91";

// Longest codes first, so "+971" is not read as "+97" + "1...".
const codesByLength = [...countryCodes].map((item) => item.code).sort((a, b) => b.length - a.length);

/** Splits a stored phone such as "+91 94470 10000" into its calling code and the rest of the number. */
export function splitPhone(value: string) {
  const trimmed = value.trim();
  if (trimmed.startsWith("+")) {
    const compact = trimmed.replace(/[\s()-]/g, "");
    const code = codesByLength.find((item) => compact.startsWith(item));
    if (code) {
      // Drop the code's digits from the original text, keeping the user's own spacing in the rest.
      let digitsToSkip = code.length - 1;
      let index = 1;
      while (digitsToSkip > 0 && index < trimmed.length) {
        if (/\d/.test(trimmed[index])) digitsToSkip -= 1;
        index += 1;
      }
      return { code, number: trimmed.slice(index).trim() };
    }
    // An unknown code: keep the whole value as the number so nothing is lost.
    return { code: "", number: trimmed };
  }
  return { code: DEFAULT_COUNTRY_CODE, number: trimmed };
}

type PhoneInputProps = {
  label: string;
  value: string;
  onChange: (value: string) => void;
  required?: boolean;
  disabled?: boolean;
  placeholder?: string;
  /** Class for the outer <label>, e.g. a wide grid cell. */
  className?: string;
};

/** A country-code picker and a number box that together store one value, e.g. "+91 9447010000". */
export default function PhoneInput({ label, value: rawValue, onChange, required, disabled, placeholder = "Mobile number", className }: PhoneInputProps) {
  const value = rawValue ?? "";
  const parsed = splitPhone(value);
  // While the number is empty nothing is stored, so remember the picked code here.
  const [pickedCode, setPickedCode] = useState(parsed.code);
  const code = value.trim() ? parsed.code : pickedCode;
  const number = parsed.number;
  const emit = (nextCode: string, nextNumber: string) => {
    setPickedCode(nextCode);
    // With a known code only digits and separators are kept; "Other" keeps the user's own "+code".
    const cleaned = nextNumber.replace(nextCode ? /[^\d\s()-]/g : /[^\d\s()+-]/g, "");
    onChange(cleaned.trim() ? `${nextCode ? `${nextCode} ` : ""}${cleaned}` : "");
  };
  return (
    <label className={className}>
      {label}
      <span className={styles.phoneField}>
        <select aria-label={`${label} country code`} disabled={disabled} value={code} onChange={(event) => emit(event.target.value, number)}>
          {code === "" && <option value="">Other</option>}
          {countryCodes.map((item) => <option key={item.code} value={item.code}>{item.code} {item.country}</option>)}
        </select>
        <input
          type="tel"
          inputMode="tel"
          aria-label={label}
          required={required}
          disabled={disabled}
          maxLength={code ? 20 : 30}
          value={number}
          placeholder={placeholder}
          onChange={(event) => emit(code, event.target.value)}
        />
      </span>
    </label>
  );
}
