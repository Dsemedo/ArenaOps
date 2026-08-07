import { NextRequest } from "next/server";
import bcrypt from "bcryptjs";
import { serialize } from "cookie";
import { prisma } from "@/lib/db";
import {
  USER_COOKIE,
  createUserSessionToken,
  sessionCookieOptions,
} from "@/lib/auth";

function redirectTo(path: string) {
  return new Response(null, {
    status: 303,
    headers: { Location: path },
  });
}

function redirectWithError(path: string, message: string) {
  const url = new URL(path, "http://local.invalid");
  url.searchParams.set("erro", message);
  return redirectTo(`${url.pathname}${url.search}`);
}

export async function POST(req: NextRequest) {
  const form = await req.formData();
  const email = String(form.get("email") || "")
    .trim()
    .toLowerCase();
  const password = String(form.get("password") || "");
  const redirectToParam = String(form.get("redirectTo") || "");

  if (!email || !password) {
    return redirectWithError("/entrar", "Informe e-mail e senha.");
  }

  const user = await prisma.user.findUnique({ where: { email } });
  if (!user) {
    return redirectWithError("/entrar", "E-mail ou senha incorretos.");
  }

  const ok = await bcrypt.compare(password, user.passwordHash);
  if (!ok) {
    return redirectWithError("/entrar", "E-mail ou senha incorretos.");
  }

  const memberships = await prisma.venueMember.findMany({
    where: { userId: user.id },
    include: { venue: { select: { slug: true } } },
    orderBy: { createdAt: "asc" },
  });

  let dest = "/minhas-arenas";
  if (redirectToParam.startsWith("/") && !redirectToParam.startsWith("//")) {
    dest = redirectToParam;
  } else if (user.isSystemAdmin) {
    dest = "/sistema";
  } else if (memberships.length === 1) {
    dest = `/a/${memberships[0].venue.slug}/admin`;
  } else if (memberships.length === 0) {
    dest = "/minhas-arenas";
  }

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
