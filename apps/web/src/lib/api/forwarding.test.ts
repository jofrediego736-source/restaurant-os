import { describe, expect, it } from "vitest";
import { downstreamHeaders, upstreamHeaders, upstreamUrl } from "./forwarding";

describe("upstreamUrl", () => {
  it("quita el prefijo /api y conserva la consulta", () => {
    expect(upstreamUrl("http://localhost:3001", ["orgs", "abc", "branches"], "?limit=2")).toBe(
      "http://localhost:3001/orgs/abc/branches?limit=2",
    );
    expect(upstreamUrl("http://localhost:3001/", ["auth", "me"], "")).toBe("http://localhost:3001/auth/me");
  });

  it("rechaza rutas que podrían salirse de la API", () => {
    expect(upstreamUrl("http://api", [], "")).toBeNull();
    expect(upstreamUrl("http://api", ["..", "admin"], "")).toBeNull();
    expect(upstreamUrl("http://api", ["auth", ""], "")).toBeNull();
  });

  it("codifica cada segmento", () => {
    expect(upstreamUrl("http://api", ["invitations", "a/b c"], "")).toBe("http://api/invitations/a%2Fb%20c");
  });
});

describe("upstreamHeaders", () => {
  it("envía solo las cabeceras necesarias y la IP del navegador", () => {
    const incoming = new Headers({
      cookie: "__Host-sid=abc",
      "content-type": "application/json",
      "idempotency-key": "k-12345678",
      origin: "http://localhost:3000",
      authorization: "Bearer no-debe-pasar",
      "x-forwarded-for": "203.0.113.7",
      host: "localhost:3000",
    });
    const headers = upstreamHeaders(incoming);
    expect(headers.get("cookie")).toBe("__Host-sid=abc");
    expect(headers.get("idempotency-key")).toBe("k-12345678");
    expect(headers.get("x-forwarded-for")).toBe("203.0.113.7");
    expect(headers.get("authorization")).toBeNull();
    expect(headers.get("host")).toBeNull();
  });
});

describe("downstreamHeaders", () => {
  it("reenvía cada cookie por separado y los límites de intentos", () => {
    const upstream = new Headers();
    upstream.append("set-cookie", "__Host-sid=nuevo; Path=/; HttpOnly; Secure; SameSite=Lax");
    upstream.append("set-cookie", "otra=1; Path=/");
    upstream.set("content-type", "application/json");
    upstream.set("x-ratelimit-remaining", "4");
    upstream.set("x-powered-by", "no-debe-pasar");
    const headers = downstreamHeaders(upstream);
    expect(headers.getSetCookie()).toHaveLength(2);
    expect(headers.get("content-type")).toBe("application/json");
    expect(headers.get("x-ratelimit-remaining")).toBe("4");
    expect(headers.get("x-powered-by")).toBeNull();
  });
});
