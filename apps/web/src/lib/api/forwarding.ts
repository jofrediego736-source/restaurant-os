/**
 * Reglas del reenvío de peticiones del navegador a la API (src/app/api/[...path]/route.ts).
 *
 * Se envía a la API solo lo que necesita: nunca se copian todas las cabeceras del navegador.
 * La IP del navegador va en X-Forwarded-For: la API la usa (con TRUST_PROXY) para el límite de
 * intentos y la auditoría. Sin ella, todo el personal compartiría la IP del servidor web.
 */

/** Cabeceras del navegador que la API necesita. */
const REQUEST_HEADERS = ["accept", "content-type", "cookie", "idempotency-key", "origin", "user-agent"] as const;

/** Cabeceras de la respuesta de la API que el navegador debe recibir (además de Set-Cookie). */
const RESPONSE_HEADERS = ["content-type", "cache-control", "retry-after"] as const;

/** Arma la URL de la API a partir de la ruta pedida (/api/orgs/1/branches → /orgs/1/branches). */
export function upstreamUrl(apiUrl: string, segments: readonly string[], search: string): string | null {
  // Segmentos vacíos, "." o ".." podrían salir de la ruta de la API: se rechazan.
  if (segments.length === 0 || segments.some((segment) => segment === "" || segment === "." || segment === "..")) {
    return null;
  }
  const path = segments.map((segment) => encodeURIComponent(segment)).join("/");
  return `${apiUrl.replace(/\/+$/, "")}/${path}${search}`;
}

/** Cabeceras para la API: las necesarias del navegador más la IP de origen. */
export function upstreamHeaders(incoming: Headers): Headers {
  const headers = new Headers();
  for (const name of REQUEST_HEADERS) {
    const value = incoming.get(name);
    if (value !== null) {
      headers.set(name, value);
    }
  }
  // Next.js completa X-Forwarded-For con la IP del navegador (o conserva la de un balanceador).
  const forwardedFor = incoming.get("x-forwarded-for");
  if (forwardedFor) {
    headers.set("x-forwarded-for", forwardedFor);
  }
  return headers;
}

/** Cabeceras de la respuesta para el navegador, incluidas todas las cookies que fije la API. */
export function downstreamHeaders(upstream: Headers): Headers {
  const headers = new Headers();
  for (const name of RESPONSE_HEADERS) {
    const value = upstream.get(name);
    if (value !== null) {
      headers.set(name, value);
    }
  }
  for (const [name, value] of upstream) {
    if (name.startsWith("x-ratelimit-")) {
      headers.set(name, value);
    }
  }
  // Varias cookies llegan como cabeceras Set-Cookie separadas: se reenvía cada una.
  for (const cookie of upstream.getSetCookie()) {
    headers.append("set-cookie", cookie);
  }
  return headers;
}
