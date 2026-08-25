import { NextRequest, NextResponse } from "next/server";

const USER_COOKIE = "arenaops_user";

/** Routes that require a session cookie. Fine-grained auth still runs in pages/actions. */
function isProtectedPath(pathname: string): boolean {
  if (pathname === "/minhas-arenas" || pathname.startsWith("/minhas-arenas/")) return true;
  if (pathname === "/sistema" || pathname.startsWith("/sistema/")) return true;
  if (/^\/a\/[^/]+\/admin(\/|$)/.test(pathname)) return true;
  return false;
}

export function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;
  if (!isProtectedPath(pathname)) {
    return NextResponse.next();
  }

  const token = req.cookies.get(USER_COOKIE)?.value;
  if (token) {
    return NextResponse.next();
  }

  const login = new URL("/entrar", req.url);
  login.searchParams.set("redirectTo", `${pathname}${req.nextUrl.search}`);
  return NextResponse.redirect(login);
}

export const config = {
  matcher: ["/minhas-arenas/:path*", "/sistema/:path*", "/a/:slug/admin", "/a/:slug/admin/:path*"],
};
