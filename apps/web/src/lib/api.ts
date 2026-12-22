/**
 * Reads a JSON response body without throwing when the server sent something else
 * (an HTML error page, an empty body, a proxy error). Returns `{}` in that case, so
 * callers fall back to their own "Could not …" message instead of "Unexpected token <".
 */
export async function readJson<T = Record<string, unknown>>(response: Response): Promise<T> {
  const text = await response.text();
  if (!text) return {} as T;
  try {
    return JSON.parse(text) as T;
  } catch {
    return {} as T;
  }
}

/** The error message from a NestJS error body (`message` may be a string or a list). */
export function apiErrorMessage(body: unknown, fallback: string) {
  if (!body || typeof body !== "object") return fallback;
  const message = (body as { message?: unknown }).message;
  if (Array.isArray(message)) return message.filter((item) => typeof item === "string").join(", ") || fallback;
  return typeof message === "string" && message.trim() ? message : fallback;
}

/** Every key the dashboard keeps in localStorage for the signed-in administrator. */
export const ADMIN_SESSION_KEYS = [
  "educore-admin-token",
  "educore-admin-email",
  "educore-admin-name",
  "educore-school-id",
  "educore-school-name",
] as const;

/** Every key the attendance page keeps in sessionStorage for the signed-in class teacher. */
export const TEACHER_SESSION_KEYS = [
  "educore-teacher-token",
  "educore-teacher-id",
  "educore-teacher-name",
  "educore-teacher-code",
  "educore-teacher-class",
  "educore-teacher-division",
] as const;

export function clearAdminSession() {
  for (const key of ADMIN_SESSION_KEYS) window.localStorage.removeItem(key);
}

export function clearTeacherSession() {
  for (const key of TEACHER_SESSION_KEYS) window.sessionStorage.removeItem(key);
}

/**
 * Where the API is served. Set NEXT_PUBLIC_API_URL (for example in apps/web/.env.local) when the API is not on
 * this machine's port 3008.
 */
export const API_BASE = (process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3008").replace(/\/+$/, "");
