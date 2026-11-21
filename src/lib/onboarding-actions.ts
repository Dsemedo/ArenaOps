"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "./db";
import { getVenueAccess, isVenueRole, requireSystemAdmin, requireVenueAccess } from "./auth";
import { ensureOnboardingSchema } from "./onboarding-schema";

type Ok = { ok: true };
type Err = { ok: false; error: string };

/** Marca o handoff do fundador como concluído (ou reabre). */
export async function completeFounderOnboardingAction(
  venueId: string,
  completed: boolean,
): Promise<Ok | Err> {
  await requireSystemAdmin();
  await ensureOnboardingSchema();
  const venue = await prisma.venue.findUnique({ where: { id: venueId }, select: { id: true } });
  if (!venue) return { ok: false, error: "Arena não encontrada" };

  await prisma.venue.update({
    where: { id: venue.id },
    data: { founderOnboardingCompletedAt: completed ? new Date() : null },
  });

  revalidatePath("/sistema");
  revalidatePath(`/sistema/arenas/${venue.id}`);
  return { ok: true };
}

/** Dono ou gerente conclui o onboarding desta arena. */
export async function completeMemberOnboardingAction(slug: string): Promise<Ok | Err> {
  await ensureOnboardingSchema();
  const access = await requireVenueAccess(slug, "manager");
  if (access.isSystemAdmin) return { ok: true };

  const membership = await prisma.venueMember.findUnique({
    where: { userId_venueId: { userId: access.userId, venueId: access.venueId } },
  });
  if (!membership || !isVenueRole(membership.role)) {
    return { ok: false, error: "Vínculo não encontrado" };
  }

  if (!membership.onboardedAt) {
    await prisma.venueMember.update({
      where: { id: membership.id },
      data: { onboardedAt: new Date() },
    });
  }

  revalidatePath(`/a/${slug}/admin`);
  return { ok: true };
}

/** Fundador reabre o onboarding de um vínculo (dono/gerente). */
export async function resetMemberOnboardingAction(memberId: string): Promise<Ok | Err> {
  await requireSystemAdmin();
  await ensureOnboardingSchema();
  const member = await prisma.venueMember.findUnique({
    where: { id: memberId },
    select: { id: true, venueId: true, venue: { select: { slug: true } } },
  });
  if (!member) return { ok: false, error: "Vínculo não encontrado" };

  await prisma.venueMember.update({
    where: { id: member.id },
    data: { onboardedAt: null },
  });

  revalidatePath(`/sistema/arenas/${member.venueId}`);
  revalidatePath(`/a/${member.venue.slug}/admin`);
  return { ok: true };
}

/** Lê se o usuário atual ainda precisa do onboarding nesta arena. */
export async function getMemberOnboardingState(slug: string): Promise<{
  needsOnboarding: boolean;
  role: "owner" | "manager" | null;
}> {
  const access = await getVenueAccess(slug);
  if (!access || access.isSystemAdmin) {
    return { needsOnboarding: false, role: null };
  }

  const membership = await prisma.venueMember.findUnique({
    where: { userId_venueId: { userId: access.userId, venueId: access.venueId } },
    select: { role: true, onboardedAt: true },
  });
  if (!membership || !isVenueRole(membership.role)) {
    return { needsOnboarding: false, role: null };
  }

  return {
    needsOnboarding: membership.onboardedAt == null,
    role: membership.role,
  };
}
