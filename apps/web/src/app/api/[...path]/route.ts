import type { NextRequest } from "next/server";
import { downstreamHeaders, upstreamHeaders, upstreamUrl } from "@/lib/api/forwarding";

/**
 * Reenvía /api/* a la API de Restaurant OS. El navegador solo habla con la web: la cookie de
 * sesión sigue siendo HttpOnly y no hace falta abrir la API a otros orígenes (CORS).
 * Se usa un Route Handler (y no `rewrites`) porque así se puede indicar la IP del navegador.
 */
const API_URL = process.env.API_URL ?? "http://localhost:3001";

type Context = { params: Promise<{ path: string[] }> };

async function forward(request: NextRequest, { params }: Context): Promise<Response> {
  const { path } = await params;
  const target = upstreamUrl(API_URL, path, request.nextUrl.search);
  if (!target) {
    return Response.json({ statusCode: 404, message: "Ruta no encontrada" }, { status: 404 });
  }
  const hasBody = request.method !== "GET" && request.method !== "HEAD";
  try {
    const upstream = await fetch(target, {
      method: request.method,
      headers: upstreamHeaders(request.headers),
      body: hasBody ? await request.arrayBuffer() : undefined,
      redirect: "manual",
      cache: "no-store",
    });
    return new Response(upstream.body, { status: upstream.status, headers: downstreamHeaders(upstream.headers) });
  } catch {
    return Response.json(
      { statusCode: 502, code: "API_UNAVAILABLE", message: "No se pudo conectar con el servidor. Intenta de nuevo." },
      { status: 502 },
    );
  }
}

export const GET = forward;
export const POST = forward;
export const PUT = forward;
export const PATCH = forward;
export const DELETE = forward;
