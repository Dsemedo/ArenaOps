import { NextRequest } from "next/server";
import bcrypt from "bcryptjs";
import { serialize } from "cookie";
import { prisma } from "@/lib/db";
import {
  USER_COOKIE,
  createUserSessionToken,
  homePathForUser,
  sessionCookieOptions,
} from "@/lib/auth";
import { safeRedirectPath } from "@/lib/redirect";

function redirectTo(path: string) {
  return new Response(null, {
    status: 303,
    headers: { Location: path },
  });
}

function redirectWithError(path: string, code: "missing" | "invalid") {
  const url = new URL(path, "http://local.invalid");
  url.searchParams.set("erro", code);
  return redirectTo(`${url.pathname}${url.search}`);
}

export async function POST(req: NextRequest) {
  const form = await req.formData();
  const email = String(form.get("email") || "")
    .trim()
    .toLowerCase();
  const password = String(form.get("password") || "");
  const safeRedirect = safeRedirectPath(form.get("redirectTo"));

  if (!email || !password) {
    return redirectWithError("/entrar", "missing");
  }

  const user = await prisma.user.findUnique({ where: { email } });
  if (!user) {
    return redirectWithError("/entrar", "invalid");
  }

  const ok = await bcrypt.compare(password, user.passwordHash);
  if (!ok) {
    return redirectWithError("/entrar", "invalid");
  }

  const dest = safeRedirect ?? (await homePathForUser(user));

  const token = createUserSessionToken(user.id);
  const cookieOpts = sessionCookieOptions();
  const setCookie = serialize(USER_COOKIE, token, {
    httpOnly: cookieOpts.httpOnly,
    sameSite: cookieOpts.sameSite,
    path: cookieOpts.path,
    secure: cookieOpts.secure,
    maxAge: cookieOpts.maxAge,
  });

  return new Response(null, {
    status: 303,
    headers: {
      Location: dest,
      "Set-Cookie": setCookie,
    },
  });
}
