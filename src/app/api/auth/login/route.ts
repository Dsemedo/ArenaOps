import { NextRequest } from "next/server";
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/db";
import {
  createSessionToken,
  getSessionCookieName,
  sessionCookieOptions,
} from "@/lib/auth";
import { slugify } from "@/lib/validators";
import { serialize } from "cookie";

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

function redirectWithSession(path: string, venueId: string, slug: string) {
  const token = createSessionToken(venueId, slug);
  const cookieOpts = sessionCookieOptions();
  const setCookie = serialize(getSessionCookieName(slug), token, {
    httpOnly: cookieOpts.httpOnly,
    sameSite: cookieOpts.sameSite,
    path: cookieOpts.path,
    secure: cookieOpts.secure,
    maxAge: cookieOpts.maxAge,
  });
  return new Response(null, {
    status: 303,
    headers: {
      Location: path,
      "Set-Cookie": setCookie,
    },
  });
}

export async function POST(req: NextRequest) {
  const form = await req.formData();
  const mode = String(form.get("mode") || "owner");
  const password = String(form.get("password") || "");
  const nameOrSlug = String(form.get("nameOrSlug") || form.get("arena") || "").trim();
  const slugField = String(form.get("slug") || "").trim();
  const redirectToParam = String(form.get("redirectTo") || "");

  const failPath =
    mode === "arena" && slugField ? `/a/${slugField}/admin/login` : "/entrar";

  if (!password) {
    return redirectWithError(failPath, "Informe a senha.");
  }

  let venue = null;

  if (mode === "arena") {
    const s = slugField || nameOrSlug;
    if (!s) return redirectWithError("/entrar", "Arena não informada.");
    venue = await prisma.venue.findUnique({ where: { slug: s } });
  } else {
    if (nameOrSlug.length < 2) {
      return redirectWithError("/entrar", "Informe a arena e a senha.");
    }
    const asSlug = slugify(nameOrSlug);
    venue = await prisma.venue.findFirst({
      where: {
        OR: [
          { slug: asSlug },
          { slug: nameOrSlug.toLowerCase() },
          { name: { equals: nameOrSlug } },
        ],
      },
    });
    // case-insensitive name fallback for SQLite
    if (!venue) {
      const all = await prisma.venue.findMany();
      venue =
        all.find(
          (v) =>
            v.name.toLowerCase() === nameOrSlug.toLowerCase() ||
            slugify(v.name) === asSlug,
        ) || null;
    }
  }

  if (!venue) {
    return redirectWithError(failPath, "Arena não encontrada. Confira o nome ou código.");
  }

  const ok = await bcrypt.compare(password, venue.passwordHash);
  if (!ok) {
    return redirectWithError(
      mode === "arena" ? `/a/${venue.slug}/admin/login` : "/entrar",
      "Senha incorreta.",
    );
  }

  const dest =
    redirectToParam.startsWith("/") && !redirectToParam.startsWith("//")
      ? redirectToParam
      : `/a/${venue.slug}/admin`;

  return redirectWithSession(dest, venue.id, venue.slug);
}
