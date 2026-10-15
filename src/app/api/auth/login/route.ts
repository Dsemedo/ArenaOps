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
import {
  clearLoginAttempts,
  clientIp,
  loginThrottleKeys,
  registerLoginAttempt,
} from "@/lib/login-throttle";
import { safeRedirectPath } from "@/lib/redirect";

/** Hash de uma senha aleatória descartada, com o mesmo custo (10) das senhas reais. */
const DUMMY_PASSWORD_HASH = "$2a$10$NwyWde178fwfpEPquR5r/ekjTWDXCi0zAu5DSNbHcnThUmOzrHTqS";

function redirectTo(path: string) {
  return new Response(null, {
    status: 303,
    headers: { Location: path },
  });
}

function redirectWithError(path: string, code: "missing" | "invalid" | "throttled") {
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
  if (email.length > 254) {
    return redirectWithError("/entrar", "invalid");
  }

  const keys = loginThrottleKeys(email, clientIp(req.headers));
  const attempt = await registerLoginAttempt(keys);
  if (attempt.throttled) {
    return redirectWithError("/entrar", "throttled");
  }

  const user = await prisma.user.findUnique({ where: { email } });
  const ok = await bcrypt.compare(password, user?.passwordHash ?? DUMMY_PASSWORD_HASH);
  if (!user || !ok) {
    return redirectWithError("/entrar", "invalid");
  }

  await clearLoginAttempts(keys, attempt.ids);

  const dest = safeRedirect ?? (await homePathForUser(user));

  const token = createUserSessionToken(user.id, user.sessionVersion);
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
