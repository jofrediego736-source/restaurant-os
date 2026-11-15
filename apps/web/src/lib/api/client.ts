/**
 * Cliente de la API para los componentes del navegador. Llama a /api/* (el reenvío de la web)
 * y convierte las respuestas de error en un ApiError con el mensaje en español de la API.
 */

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    /** Código estable de la API (p. ej. INVALID_MFA_CODE), si lo trae. */
    readonly code?: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

type RequestOptions = {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  body?: unknown;
  headers?: Record<string, string>;
  signal?: AbortSignal;
};

export async function api<T>(path: string, { method = "GET", body, headers, signal }: RequestOptions = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api${path}`, {
      method,
      headers: { ...(body !== undefined && { "Content-Type": "application/json" }), ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
      credentials: "same-origin",
      cache: "no-store",
      signal,
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") {
      throw error;
    }
    throw new ApiError(0, "Sin conexión. Revisa tu internet e intenta de nuevo.", "NETWORK_ERROR");
  }
  if (response.status === 204) {
    return undefined as T;
  }
  const data: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    throw new ApiError(response.status, errorMessage(response.status, data), errorCode(data));
  }
  return data as T;
}

/** Mensaje para mostrar: el de la API (ya viene en español) o uno genérico según el estado. */
export function errorMessage(status: number, data: unknown): string {
  if (status === 429) {
    return "Demasiados intentos. Espera unos minutos e inténtalo de nuevo.";
  }
  const message = isRecord(data) ? data.message : undefined;
  if (typeof message === "string" && message.trim() !== "") {
    return message;
  }
  // Errores de validación: una lista de mensajes (o de objetos con mensaje).
  if (Array.isArray(message)) {
    const texts = message
      .map((item: unknown) => (typeof item === "string" ? item : isRecord(item) ? item.message : undefined))
      .filter((text): text is string => typeof text === "string");
    if (texts.length > 0) {
      return texts.join(". ");
    }
  }
  if (status === 401) {
    return "Tu sesión expiró. Vuelve a iniciar sesión.";
  }
  if (status === 403) {
    return "No tienes permiso para realizar esta acción.";
  }
  return "Ocurrió un error inesperado. Intenta de nuevo.";
}

function errorCode(data: unknown): string | undefined {
  if (!isRecord(data)) {
    return undefined;
  }
  const code = data.code ?? data.errorCode;
  return typeof code === "string" ? code : undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}
