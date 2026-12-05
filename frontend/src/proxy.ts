import { NextResponse, type NextRequest } from "next/server";
import {
  PORTAL_ALLOWED_ROLES,
  canAccessRoles,
  getDefaultHomeForUser,
  getPortalFromPathname,
  sanitizeNextPath,
  type PortalRole,
} from "@/lib/auth/roles";

function safeDecodeCookie(raw: string | undefined): string {
  if (!raw) {
    return "";
  }
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

function parseRolesFromCookie(roleCookie: string): PortalRole[] {
  return roleCookie
    .split(",")
    .map((r) => r.trim())
    .filter((r): r is PortalRole => r === "admin" || r === "teacher" || r === "student");
}

export function proxy(request: NextRequest) {
  if (process.env.NEXT_PUBLIC_API_MODE === "mock") {
    return NextResponse.next();
  }

  const refreshCookie = request.cookies.get("refresh_token")?.value;
  const roleCookie = safeDecodeCookie(request.cookies.get("web_ielts_role")?.value);
  const roles = parseRolesFromCookie(roleCookie);
  const hasAuthCookie = Boolean(refreshCookie || roles.length > 0);

  const { pathname, search } = request.nextUrl;
  const portal = getPortalFromPathname(pathname);
  const isChangePassword =
    pathname === "/change-password" || pathname.startsWith("/change-password/");

  if (portal !== null || isChangePassword) {
    if (!hasAuthCookie) {
      return NextResponse.redirect(
        new URL(`/login?next=${encodeURIComponent(pathname + search)}`, request.url),
      );
    }

    if (portal !== null && roles.length > 0) {
      if (!canAccessRoles(roles, PORTAL_ALLOWED_ROLES[portal])) {
        return NextResponse.redirect(new URL("/unauthorized", request.url));
      }
    }

    return NextResponse.next();
  }

  if (pathname === "/login" || pathname.startsWith("/login/")) {
    if (roles.length > 0 && Boolean(refreshCookie || roleCookie)) {
      const nextParam = request.nextUrl.searchParams.get("next");
      const destination = sanitizeNextPath(nextParam, roles) ?? getDefaultHomeForUser(roles);
      return NextResponse.redirect(new URL(destination, request.url));
    }
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    "/student/:path*",
    "/teacher/:path*",
    "/admin/:path*",
    "/change-password",
    "/login",
  ],
};
