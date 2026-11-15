import { describe, expect, it } from "vitest";
import { safeReturnPath } from "./return-path";

describe("safeReturnPath", () => {
  it("acepta rutas de esta web", () => {
    expect(safeReturnPath("/invitacion/abc")).toBe("/invitacion/abc");
  });

  it("descarta otros dominios y valores vacíos", () => {
    expect(safeReturnPath("https://malo.cl")).toBeNull();
    expect(safeReturnPath("//malo.cl")).toBeNull();
    expect(safeReturnPath("/\\malo.cl")).toBeNull();
    expect(safeReturnPath("")).toBeNull();
    expect(safeReturnPath(null)).toBeNull();
  });
});
