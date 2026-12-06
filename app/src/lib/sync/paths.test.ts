import { describe, expect, it } from "vitest";
import { BASE_FOLDER_MISSING_MESSAGE, resolveFtpRoot } from "./paths";

describe("resolveFtpRoot", () => {
  it("treats an empty root as the FTP login home", () => {
    expect(resolveFtpRoot("")).toEqual({ kind: "home" });
    expect(resolveFtpRoot("  /  ")).toEqual({ kind: "home" });
  });

  it("keeps paths without a leading slash relative to the login home", () => {
    expect(resolveFtpRoot("_novelroot")).toEqual({
      kind: "relative",
      path: "_novelroot",
    });
    expect(resolveFtpRoot("_novelroot/mi-proyecto/")).toEqual({
      kind: "relative",
      path: "_novelroot/mi-proyecto",
    });
    expect(resolveFtpRoot("./_novelroot//mi-proyecto")).toEqual({
      kind: "relative",
      path: "_novelroot/mi-proyecto",
    });
    expect(resolveFtpRoot("public_html\\_novelroot\\mi-proyecto")).toEqual({
      kind: "relative",
      path: "public_html/_novelroot/mi-proyecto",
    });
    expect(resolveFtpRoot("../_novelroot")).toEqual({
      kind: "relative",
      path: "../_novelroot",
    });
  });

  it("keeps a leading slash absolute from the server root", () => {
    expect(resolveFtpRoot("/_novelroot")).toEqual({
      kind: "absolute",
      path: "/_novelroot",
    });
    expect(resolveFtpRoot("/public_html/_novelroot/mi-proyecto/")).toEqual({
      kind: "absolute",
      path: "/public_html/_novelroot/mi-proyecto",
    });
    expect(resolveFtpRoot("/public_html/../_novelroot")).toEqual({
      kind: "absolute",
      path: "/_novelroot",
    });
  });

  it("keeps the clear missing-base message", () => {
    expect(BASE_FOLDER_MISSING_MESSAGE).toBe(
      "La carpeta base no existe en el servidor. Revisá la ruta.",
    );
  });
});
