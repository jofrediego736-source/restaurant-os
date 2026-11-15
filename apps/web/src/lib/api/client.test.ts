import { describe, expect, it } from "vitest";
import { errorMessage } from "./client";

describe("errorMessage", () => {
  it("usa el mensaje en español de la API", () => {
    expect(errorMessage(409, { statusCode: 409, code: "CATEGORY_NAME_TAKEN", message: "Ya existe una categoría con ese nombre" })).toBe(
      "Ya existe una categoría con ese nombre",
    );
  });

  it("une los mensajes de validación", () => {
    expect(errorMessage(400, { message: ["El email no es válido", { message: "La contraseña es obligatoria" }] })).toBe(
      "El email no es válido. La contraseña es obligatoria",
    );
  });

  it("explica los límites de intentos y los errores sin mensaje", () => {
    expect(errorMessage(429, { message: "ThrottlerException: Too Many Requests" })).toContain("Demasiados intentos");
    expect(errorMessage(401, null)).toContain("sesión");
    expect(errorMessage(500, "<html>")).toContain("error inesperado");
  });
});
