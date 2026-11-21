import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { getCurrentUser, roleLabel, isVenueRole, type VenueRole } from "@/lib/auth";
import { logoutAction } from "@/lib/actions";
import { BrandLogo } from "@/components/brand-logo";
import { SystemVenueDetail } from "@/components/system-venue-detail";
import { getVenueModulesStatus } from "@/lib/venue-modules";
import { nowInArenaTimeZone } from "@/lib/time";
import { venueDeletionSummary } from "@/lib/venue-deletion";
import { ensureOnboardingSchema } from "@/lib/onboarding-schema";

export default async function SistemaArenaDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const user = await getCurrentUser();
  if (!user) redirect("/entrar?redirectTo=/sistema");
  if (!user.isSystemAdmin) redirect("/minhas-arenas");

  await ensureOnboardingSchema();

  const { id } = await params;

  const venue = await prisma.venue.findUnique({
    where: { id },
    include: {
      members: {
        include: { user: { select: { id: true, name: true, email: true } } },
        orderBy: { createdAt: "asc" },
      },
      subscriptionPayments: {
        orderBy: { createdAt: "desc" },
        include: { createdBy: { select: { name: true } } },
      },
      _count: { select: { fields: true } },
    },
  });

  if (!venue) notFound();

  const [modules, deletion] = await Promise.all([getVenueModulesStatus(venue.id), venueDeletionSummary(venue.id)]);

  async function doLogout() {
    "use server";
    await logoutAction();
    redirect("/entrar");
  }

  const venueDTO = {
    id: venue.id,
    name: venue.name,
    slug: venue.slug,
    phone: venue.phone,
    address: venue.address,
    openHour: venue.openHour,
    closeHour: venue.closeHour,
    fieldsCount: venue._count.fields,
    founderOnboardingCompletedAt: venue.founderOnboardingCompletedAt
      ? venue.founderOnboardingCompletedAt.toISOString()
      : null,
    members: venue.members.map((m) => ({
      id: m.id,
      role: m.role,
      roleLabel: isVenueRole(m.role) ? roleLabel(m.role as VenueRole) : m.role,
      onboardedAt: m.onboardedAt ? m.onboardedAt.toISOString() : null,
      user: m.user,
    })),
    modules,
    subscription: {
      subscriptionPlan: venue.subscriptionPlan,
      subscriptionStatus: venue.subscriptionStatus,
      currentPeriodEnd: venue.currentPeriodEnd,
    },
    subscriptionPriceCents: venue.subscriptionPriceCents,
    subscriptionPayments: venue.subscriptionPayments.map((p) => ({
      id: p.id,
      paidOn: p.paidOn,
      amountCents: p.amountCents,
      method: p.method,
      periodStart: p.periodStart,
      periodEnd: p.periodEnd,
      partial: p.partial,
      note: p.note,
      voided: p.voidedAt !== null,
      createdByName: p.createdBy?.name ?? null,
    })),
    today: nowInArenaTimeZone().date,
    deletion,
  };

  return (
    <div className="min-h-dvh bg-areia">
      <main className="mx-auto max-w-3xl px-4 pb-20 pt-6 sm:px-6 sm:pt-8">
        <header className="mb-8 flex items-start justify-between gap-3">
          <div>
            <Link href="/sistema" aria-label="Visão geral">
              <BrandLogo className="text-grama" textClassName="text-lg text-tinta" />
            </Link>
            <nav className="mt-4 text-sm">
              <Link href="/sistema" className="font-semibold text-grama hover:underline">
                ← Visão geral
              </Link>
            </nav>
          </div>
          <form action={doLogout}>
            <button
              type="submit"
              className="rounded-xl px-3 py-2 text-sm font-semibold text-muted transition hover:bg-white/70 hover:text-ink"
            >
              Sair
            </button>
          </form>
        </header>

        <SystemVenueDetail venue={venueDTO} />
      </main>
    </div>
  );
}
