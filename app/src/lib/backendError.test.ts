import { describe, expect, it } from "vitest";
import { en } from "../i18n/en";
import { es } from "../i18n/es";
import { zhCN } from "../i18n/zh-CN";
import { MediaError } from "../../../core/src/media.ts";
import {
  BackendError,
  formatBackendError,
  isBackendError,
  normalizeBackendError,
} from "./backendError";

describe("backend errors", () => {
  it("normalizes the structured JSON string envelope", () => {
    const reason = JSON.stringify({
      code: "readFailed",
      message: "No se pudo leer legacy.md: permiso denegado",
      details: { path: "legacy.md", cause: "permiso denegado" },
    });
    const error = normalizeBackendError(reason);
    expect(error).toBeInstanceOf(BackendError);
    expect(isBackendError(error, "readFailed")).toBe(true);
    expect((error as BackendError).details).toEqual({
      path: "legacy.md",
      cause: "permiso denegado",
    });
  });

  it("normalizes coded core errors without changing their legacy message", () => {
    const error = normalizeBackendError(new MediaError("mediaIndexInvalid", "Media: índice inválido."));
    expect(isBackendError(error, "mediaIndexInvalid")).toBe(true);
    expect(formatBackendError(error, en)).toBe("The Media index is not valid.");
  });

  it("keeps legacy plain-text errors readable", () => {
    expect(normalizeBackendError("Explorer unavailable").message).toBe("Explorer unavailable");
    expect(formatBackendError("Explorer unavailable", en)).toBe("Explorer unavailable");
  });

  it("translates by stable code and preserves path and cause", () => {
    const error = new BackendError("readFailed", "legado", {
      path: "script/e1_4.md",
      cause: "Access denied",
    });
    expect(formatBackendError(error, en)).toBe(
      "Could not read the file. Path: script/e1_4.md Cause: Access denied",
    );
    expect(formatBackendError(error, es)).toBe(
      "No se pudo leer el archivo. Ruta: script/e1_4.md Causa: Access denied",
    );
    expect(formatBackendError(error, zhCN)).toBe(
      "无法读取文件。 路径：script/e1_4.md 原因：Access denied",
    );
  });

  it("distinguishes missing files from other read failures", () => {
    const missing = new BackendError("notFound", "No existe");
    const denied = new BackendError("readFailed", "Permiso denegado");
    expect(isBackendError(missing, "notFound")).toBe(true);
    expect(isBackendError(denied, "notFound")).toBe(false);
  });

  it("falls back to the legacy message for an unknown code", () => {
    expect(formatBackendError(new BackendError("futureCode", "Future error"), en)).toBe("Future error");
  });

  it("never renders an empty message or [object Object]", () => {
    expect(formatBackendError({}, en)).toBe("An unexpected error occurred.");
    expect(formatBackendError("", en)).toBe("An unexpected error occurred.");
    expect(formatBackendError(new BackendError("futureCode", ""), en)).toBe(
      "An unexpected error occurred.",
    );
    expect(formatBackendError(new BackendError("toString", "Legacy"), en)).toBe("Legacy");
  });
});
