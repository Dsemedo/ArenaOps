import { createHmac, timingSafeEqual } from "crypto";
import { cookies } from "next/headers";

const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 14; // 14 days

function getSecret() {
  return process.env.SESSION_SECRET || "marcao-dev-secret-change-in-production";
}

function cookieName(slug: string) {
  return `marcao_admin_${slug}`;
}

function sign(payload: string) {
  return createHmac("sha256", getSecret()).update(payload).digest("base64url");
}

export type SessionPayload = {
  slug: string;
  venueId: string;
  exp: number;
};

export function createSessionToken(venueId: string, slug: string): string {
  const payload: SessionPayload = {
    slug,
    venueId,
    exp: Date.now() + SESSION_TTL_MS,
  };
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const sig = sign(body);
  return `${body}.${sig}`;
}

export function verifySessionToken(token: string): SessionPayload | null {
  const [body, sig] = token.split(".");
  if (!body || !sig) return null;
  const expected = sign(body);
  try {
    const a = Buffer.from(sig);
    const b = Buffer.from(expected);
    if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  } catch {
    return null;
  }
  try {
    const payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as SessionPayload;
    if (!payload.exp || payload.exp < Date.now()) return null;
    if (!payload.slug || !payload.venueId) return null;
    return payload;
  } catch {
    return null;
  }
}

export function sessionCookieOptions() {
  const insecure = process.env.COOKIE_INSECURE === "1";
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    path: "/",
    secure: !insecure,
    maxAge: SESSION_TTL_MS / 1000,
  };
}

export function getSessionCookieName(slug: string) {
  return cookieName(slug);
}

export async function getAdminSession(slug: string): Promise<SessionPayload | null> {
  const jar = await cookies();
  const raw = jar.get(cookieName(slug))?.value;
  if (!raw) return null;
  const payload = verifySessionToken(raw);
  if (!payload || payload.slug !== slug) return null;
  return payload;
}

export async function requireAdminSession(slug: string): Promise<SessionPayload> {
  const session = await getAdminSession(slug);
  if (!session) {
    throw new Error("UNAUTHORIZED");
  }
  return session;
}
