import { describe, expect, it } from "vitest";
import { codeBody, formatSecret, recoveryCodesFile } from "./mfa";

describe("formatSecret", () => {
  it("agrupa de a 4 y quita el relleno", () => {
    expect(formatSecret("JBSWY3DPEHPK3PXP==")).toBe("JBSW Y3DP EHPK 3PXP");
  });
});

describe("codeBody", () => {
  it("6 dígitos (con espacios) es un código de la app; lo demás, de recuperación", () => {
    expect(codeBody("123 456")).toEqual({ code: "123456" });
    expect(codeBody(" ab12-cd34 ")).toEqual({ recoveryCode: "ab12-cd34" });
  });
});

describe("recoveryCodesFile", () => {
  it("incluye la cuenta y un código por línea", () => {
    const text = recoveryCodesFile(["aaaa-bbbb", "cccc-dddd"], "ana@local.cl", new Date("2026-11-15T12:00:00Z"));
    expect(text).toContain("Cuenta: ana@local.cl");
    expect(text.split("\n")).toEqual(expect.arrayContaining(["aaaa-bbbb", "cccc-dddd"]));
  });
});
