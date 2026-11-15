/**
 * Ruta a la que volver después de ingresar (`?volver=/invitacion/…`). Solo rutas de esta misma
 * web: "//otro.sitio" o "/\\otro.sitio" serían redirecciones a otro dominio y se descartan.
 */
export function safeReturnPath(value: string | null | undefined): string | null {
  if (!value || !value.startsWith("/") || value.startsWith("//") || value.startsWith("/\\")) {
    return null;
  }
  return value;
}
