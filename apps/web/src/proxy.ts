import { NextResponse, type NextRequest } from "next/server";

/** Cookie de sesión que fija la API (@nestjs/authentication). */
const SESSION_COOKIE = "__Host-sid";

/**
 * Revisión rápida, sin consultar la API: sin cookie de sesión, el panel redirige a /ingresar.
 * La verificación real (sesión válida, segundo factor, permisos) la hace la API en cada petición.
 */
export function proxy(request: NextRequest) {
  if (!request.cookies.has(SESSION_COOKIE)) {
    return NextResponse.redirect(new URL("/ingresar", request.url));
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/panel/:path*"],
};
