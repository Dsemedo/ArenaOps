import { createHmac, timingSafeEqual } from "crypto";
import { cookies } from "next/headers";
import { prisma } from "./db";

const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 14; // 14 days
export const USER_COOKIE = "arenaops_user";

export type VenueRole = "owner" | "manager";

const ROLE_RANK: Record<VenueRole, number> = {
  manager: 1,
  owner: 2,
};

export function isVenueRole(value: string): value is VenueRole {
  return value === "owner" || value === "manager";
}

export function roleLabel(role: VenueRole): string {
  return role === "owner" ? "Dono do campo" : "Gerente do campo";
}

export function roleAtLeast(role: VenueRole, minimum: VenueRole): boolean {
  return ROLE_RANK[role] >= ROLE_RANK[minimum];
}

function getSecret() {
  const secret = process.env.SESSION_SECRET?.trim();
  if (!secret) {
    throw new Error(
      "SESSION_SECRET is required. Set a strong random value (32+ chars) in the environment.",
    );
  }
  if (process.env.NODE_ENV === "production" && secret.length < 32) {
    throw new Error("SESSION_SECRET must be at least 32 characters in production.");
  }
  return secret;
}

function sign(payload: string) {
  return createHmac("sha256", getSecret()).update(payload).digest("base64url");
}

export type UserSessionPayload = {
  userId: string;
  exp: number;
  /** Deve bater com `User.sessionVersion`; tokens sem versão são recusados. */
  v: number;
};

export function createUserSessionToken(userId: string, sessionVersion: number): string {
  const payload: UserSessionPayload = {
    userId,
    exp: Date.now() + SESSION_TTL_MS,
    v: sessionVersion,
  };
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `${body}.${sign(body)}`;
}

export function verifyUserSessionToken(token: string): UserSessionPayload | null {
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
    const payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as UserSessionPayload;
    if (!payload.exp || payload.exp < Date.now() || !payload.userId) return null;
    if (!Number.isInteger(payload.v)) return null;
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

export async function getUserSession(): Promise<UserSessionPayload | null> {
  const jar = await cookies();
  const raw = jar.get(USER_COOKIE)?.value;
  if (!raw) return null;
  return verifyUserSessionToken(raw);
}

export async function getCurrentUser() {
  const session = await getUserSession();
  if (!session) return null;
  const user = await prisma.user.findUnique({
    where: { id: session.userId },
    select: {
      id: true,
      email: true,
      name: true,
      isSystemAdmin: true,
      sessionVersion: true,
    },
  });
  if (!user || user.sessionVersion !== session.v) return null;
  return { id: user.id, email: user.email, name: user.name, isSystemAdmin: user.isSystemAdmin };
}

/** Derruba todas as sessões do usuário (todos os aparelhos) e devolve a nova versão. */
export async function revokeUserSessions(userId: string) {
  const { sessionVersion } = await prisma.user.update({
    where: { id: userId },
    data: { sessionVersion: { increment: 1 } },
    select: { sessionVersion: true },
  });
  return sessionVersion;
}

export async function homePathForUser(user: { id: string; isSystemAdmin: boolean }) {
  if (user.isSystemAdmin) return "/sistema";
  const memberships = await prisma.venueMember.findMany({
    where: { userId: user.id },
    select: { venue: { select: { slug: true } } },
    take: 2,
  });
  return memberships.length === 1 ? `/a/${memberships[0].venue.slug}/admin` : "/minhas-arenas";
}

export async function requireUser() {
  const user = await getCurrentUser();
  if (!user) throw new Error("Não autorizado");
  return user;
}

export async function requireSystemAdmin() {
  const user = await requireUser();
  if (!user.isSystemAdmin) throw new Error("Não autorizado");
  return user;
}

export type VenueAccess = {
  userId: string;
  venueId: string;
  slug: string;
  role: VenueRole;
  isSystemAdmin: boolean;
};

/** System admin may access any venue as owner-equivalent. */
export async function getVenueAccess(slug: string): Promise<VenueAccess | null> {
  const user = await getCurrentUser();
  if (!user) return null;

  const venue = await prisma.venue.findUnique({
    where: { slug },
    select: { id: true, slug: true },
  });
  if (!venue) return null;

  if (user.isSystemAdmin) {
    return {
      userId: user.id,
      venueId: venue.id,
      slug: venue.slug,
      role: "owner",
      isSystemAdmin: true,
    };
  }

  const membership = await prisma.venueMember.findUnique({
    where: {
      userId_venueId: { userId: user.id, venueId: venue.id },
    },
  });
  if (!membership || !isVenueRole(membership.role)) return null;

  return {
    userId: user.id,
    venueId: venue.id,
    slug: venue.slug,
    role: membership.role,
    isSystemAdmin: false,
  };
}

export async function requireVenueAccess(
  slug: string,
  minimum: VenueRole = "manager",
): Promise<VenueAccess> {
  const access = await getVenueAccess(slug);
  if (!access || !roleAtLeast(access.role, minimum)) {
    throw new Error("Não autorizado");
  }
  return access;
}

/** @deprecated Use getVenueAccess — kept name for gradual migration */
export async function getAdminSession(slug: string) {
  return getVenueAccess(slug);
}
