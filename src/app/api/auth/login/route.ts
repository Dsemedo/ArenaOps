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

function jsonError(message: string, status: number) {
  return Response.json({ error: message }, { status });
}

export async function POST(req: NextRequest) {
  const contentType = req.headers.get("content-type") || "";
  let mode = "owner";
  let nameOrSlug = "";
  let slug = "";
  let password = "";
  let redirectTo = "";

  if (contentType.includes("application/json")) {
    const body = await req.json();
    mode = body.mode || "owner";
    nameOrSlug = String(body.nameOrSlug || body.slug || "");
    slug = String(body.slug || "");
    password = String(body.password || "");
    redirectTo = String(body.redirectTo || "");
  } else {
    const form = await req.formData();
    mode = String(form.get("mode") || "owner");
    nameOrSlug = String(form.get("nameOrSlug") || "");
    slug = String(form.get("slug") || "");
    password = String(form.get("password") || "");
    redirectTo = String(form.get("redirectTo") || "");
  }

  if (!password) {
    return jsonError("Informe a senha", 400);
  }

  let venue = null;

  if (mode === "arena") {
    const s = slug || nameOrSlug;
    if (!s) {
      return jsonError("Arena não informada", 400);
    }
    venue = await prisma.venue.findUnique({ where: { slug: s } });
  } else {
    const raw = nameOrSlug.trim();
    if (!raw) {
      return jsonError("Informe o nome ou slug", 400);
    }
    const asSlug = slugify(raw);
    const all = await prisma.venue.findMany();
    venue =
      all.find(
        (v) =>
          v.slug === asSlug ||
          v.slug === raw.toLowerCase() ||
          v.name.toLowerCase() === raw.toLowerCase() ||
          slugify(v.name) === asSlug,
      ) || null;
  }

  if (!venue) {
    return jsonError("Arena não encontrada", 401);
  }

  const ok = await bcrypt.compare(password, venue.passwordHash);
  if (!ok) {
    return jsonError("Senha incorreta", 401);
  }

  const token = createSessionToken(venue.id, venue.slug);
  const dest =
    redirectTo && redirectTo.startsWith("/") && !redirectTo.startsWith("//")
      ? redirectTo
      : `/a/${venue.slug}/admin`;

  const cookieOpts = sessionCookieOptions();
  const setCookie = serialize(getSessionCookieName(venue.slug), token, {
    httpOnly: cookieOpts.httpOnly,
    sameSite: cookieOpts.sameSite,
    path: cookieOpts.path,
    secure: cookieOpts.secure,
    maxAge: cookieOpts.maxAge,
  });

  // Relative Location only — NEVER absolute localhost (critical for tunnels)
  return new Response(null, {
    status: 303,
    headers: {
      Location: dest,
      "Set-Cookie": setCookie,
    },
  });
}
