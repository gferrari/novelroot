import type { Dictionary } from "../i18n/es";

export type BackendErrorDetails = {
  path?: string;
  cause?: string;
};

/** Locale-independent error crossing the Tauri boundary. */
export class BackendError extends Error {
  readonly code: string;
  readonly details: BackendErrorDetails;

  constructor(code: string, message: string, details: BackendErrorDetails = {}) {
    super(message);
    this.name = "BackendError";
    this.code = code;
    this.details = details;
  }
}

function isBackendPayload(value: unknown): value is {
  code: string;
  message: string;
  details?: BackendErrorDetails;
} {
  if (typeof value !== "object" || value === null) return false;
  const candidate = value as { code?: unknown; message?: unknown; details?: unknown };
  if (typeof candidate.code !== "string" || typeof candidate.message !== "string") return false;
  if (candidate.details === undefined) return true;
  if (typeof candidate.details !== "object" || candidate.details === null) return false;
  const details = candidate.details as BackendErrorDetails;
  return (
    (details.path === undefined || typeof details.path === "string") &&
    (details.cause === undefined || typeof details.cause === "string")
  );
}

/** Accepts legacy strings and the structured JSON envelope without changing IPC types. */
export function normalizeBackendError(reason: unknown): Error {
  if (reason instanceof BackendError) return reason;
  if (typeof reason === "string") {
    try {
      const parsed: unknown = JSON.parse(reason);
      if (isBackendPayload(parsed)) {
        return new BackendError(parsed.code, parsed.message, parsed.details);
      }
    } catch {
      // Legacy plain-text error.
    }
    return reason.trim()
      ? new Error(reason)
      : new BackendError("unknown", "Unknown backend error");
  }
  if (isBackendPayload(reason)) return new BackendError(reason.code, reason.message, reason.details);
  if (reason instanceof Error) {
    return reason.message.trim()
      ? reason
      : new BackendError("unknown", "Unknown backend error");
  }
  if (typeof reason === "object" && reason !== null) {
    return new BackendError("unknown", "Unknown backend error");
  }
  const message = String(reason);
  return message.trim() ? new Error(message) : new BackendError("unknown", "Unknown backend error");
}

export function isBackendError(reason: unknown, code: string): boolean {
  return reason instanceof BackendError && reason.code === code;
}

export function formatBackendError(reason: unknown, t: Dictionary): string {
  const error = normalizeBackendError(reason);
  if (!(error instanceof BackendError)) return error.message;
  const messages = t.errors.backend;
  const translated = messages[error.code as keyof typeof messages];
  const localized =
    typeof translated === "string" && translated.trim()
      ? translated
      : error.message.trim() || messages.unknown;
  const parts = [localized];
  if (error.details.path) parts.push(t.errors.path(error.details.path));
  if (error.details.cause) parts.push(t.errors.cause(error.details.cause));
  return parts.filter(Boolean).join(" ");
}
