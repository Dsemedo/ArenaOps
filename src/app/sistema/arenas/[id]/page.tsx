import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { getCurrentUser, roleLabel, isVenueRole, type VenueRole } from "@/lib/auth";
import { logoutAction } from "@/lib/actions";
import { Brand } from "@/components/ui";
import { SystemVenueDetail } from "@/components/system-venue-detail";
import { getVenueModulesStatus } from "@/lib/venue-modules";

export default async function SistemaArenaDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const user = await getCurrentUser();
  if (!user) redirect("/entrar?redirectTo=/sistema");
  if (!user.isSystemAdmin) redirect("/minhas-arenas");

  const { id } = await params;

  const venue = await prisma.venue.findUnique({
    where: { id },
    include: {
      members: {
        include: { user: { select: { id: true, name: true, email: true } } },
        orderBy: { createdAt: "asc" },
      },
      _count: { select: { fields: true } },
    },
  });

  if (!venue) notFound();

  const modules = await getVenueModulesStatus(venue.id);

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
    members: venue.members.map((m) => ({
      id: m.id,
      role: m.role,
      roleLabel: isVenueRole(m.role) ? roleLabel(m.role as VenueRole) : m.role,
      user: m.user,
    })),
    modules,
    subscription: {
      subscriptionPlan: venue.subscriptionPlan,
      subscriptionStatus: venue.subscriptionStatus,
      currentPeriodEnd: venue.currentPeriodEnd,
    },
  };

  return (
    <main className="mx-auto min-h-dvh max-w-3xl px-4 pb-20 pt-6 sm:px-6">
      <header className="mb-8 flex items-start justify-between gap-3">
        <div>
          <Brand size="sm" />
          <nav className="mt-4 text-sm text-muted">
            <Link href="/sistema" className="font-semibold text-turf hover:underline">
              ← Arenas
            </Link>
          </nav>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <form action={doLogout}>
            <button
              type="submit"
              className="rounded-xl px-3 py-2 text-sm font-semibold text-muted hover:bg-white/70 hover:text-ink"
            >
              Sair
            </button>
          </form>
        </div>
      </header>

      <SystemVenueDetail venue={venueDTO} />
    </main>
  );
}
