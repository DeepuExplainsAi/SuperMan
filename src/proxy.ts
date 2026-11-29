// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Organic Intelligence, Inc.
/**
 * Request gate for the app (`/app/**`). Next.js 16 calls this file "proxy" (it replaced "middleware").
 *
 * - Local mode only accepts loopback requests; there is no sign-in, so `/app/**` is open to this computer's user.
 * - `/api/**`: refuse cookie-authenticated state-changing requests from another site (CSRF, `csrf.ts`).
 */
import { isLocalMode } from "@/lib/local/paths";
import { isLoopbackRequest } from "@/lib/session/bypass";
import { NextResponse, type NextRequest } from "next/server";
import { DOC_PAGES } from "@/app/docs/_lib/manifest";
import { resolveShareToken } from "@/lib/db/shares";
import { SESSION_COOKIE } from "@/lib/session/cookie";
import { csrfRefusal } from "@/lib/session/csrf";

/** Every docs URL that is a real page. */
const DOC_PATHS = new Set(DOC_PAGES.map((page) => (page.slug ? `/docs/${page.slug}` : "/docs")));

const notFound = (request: NextRequest) => NextResponse.rewrite(new URL("/_not-found", request.url), { status: 404 });

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  if (isLocalMode() && !isLoopbackRequest(request.headers)) return NextResponse.json({ error: "Loopback requests only" }, { status: 403 });
  // Cross-site request forgery: a state-changing request that carries the session cookie must come from this site.
  if (pathname.startsWith("/api/")) {
    const refused = csrfRefusal({ method: request.method, headers: request.headers, hasSessionCookie: isLocalMode() || request.cookies.has(SESSION_COOKIE), selfOrigin: request.nextUrl.origin });
    return refused ? NextResponse.json({ error: refused, code: "cross_site" }, { status: 403 }) : NextResponse.next();
  }
  // A share page streams too, so an unknown or revoked link is answered here with a real 404. A database
  // hiccup lets the request through: the page then shows its own "not found" (status 200) rather than failing.
  const share = /^\/share\/([^/]+)\/?$/.exec(pathname);
  if (share) {
    const found = await resolveShareToken(decodeURIComponent(share[1])).then(Boolean, () => true);
    return found ? NextResponse.next() : notFound(request);
  }
  // Docs pages stream from a prerendered shell, so a page cannot change its status once it has started. An unknown
  // docs URL is answered here instead: the not-found page with a real 404 status.
  if (pathname === "/docs" || pathname.startsWith("/docs/")) {
    const path = pathname.replace(/\/+$/, "") || "/docs";
    return DOC_PATHS.has(path) ? NextResponse.next() : notFound(request);
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/app/:path*", "/docs/:path*", "/share/:token", "/api/:path*"],
};
