import { APP_NAME } from "./brand";

/** Clave de la app autenticadora en grupos de 4 ("JBSW Y3DP …"), más fácil de copiar a mano. */
export function formatSecret(secret: string): string {
  return secret.replace(/=+$/, "").match(/.{1,4}/g)?.join(" ") ?? "";
}

/** Código ingresado: sin espacios ni guiones (las apps muestran "123 456"). */
export function normalizeCode(value: string): string {
  return value.replace(/[\s-]/g, "");
}

/** Si parece un código de la app (6 dígitos) o, si no, uno de recuperación. */
export function codeBody(value: string): { code: string } | { recoveryCode: string } {
  const normalized = normalizeCode(value);
  return /^\d{6}$/.test(normalized) ? { code: normalized } : { recoveryCode: value.trim() };
}

/** Contenido del archivo de códigos de recuperación para descargar. */
export function recoveryCodesFile(codes: readonly string[], email: string, createdAt: Date): string {
  return [
    `${APP_NAME}: códigos de recuperación`,
    `Cuenta: ${email}`,
    `Generados: ${createdAt.toISOString().slice(0, 10)}`,
    "",
    "Cada código sirve una sola vez. Guárdalos en un lugar seguro.",
    "",
    ...codes,
    "",
  ].join("\n");
}
