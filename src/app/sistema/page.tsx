import Link from "next/link";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { getCurrentUser, roleLabel, isVenueRole, type VenueRole } from "@/lib/auth";
import { logoutAction } from "@/lib/actions";
import { Brand } from "@/components/ui";
import { SystemDashboard } from "@/components/system-dashboard";

export default async function SistemaPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/entrar?redirectTo=/sistema");
  if (!user.isSystemAdmin) redirect("/minhas-arenas");

  const [venues, users] = await Promise.all([
    prisma.venue.findMany({
      orderBy: { name: "asc" },
      include: {
        members: {
          include: { user: { select: { id: true, name: true, email: true } } },
          orderBy: { createdAt: "asc" },
        },
        _count: { select: { fields: true } },
      },
    }),
    prisma.user.findMany({
      orderBy: { name: "asc" },
      include: {
        memberships: {
          include: { venue: { select: { id: true, name: true, slug: true } } },
        },
      },
    }),
  ]);

  async function doLogout() {
    "use server";
    await logoutAction();
    redirect("/entrar");
  }

  const venuesDTO = venues.map((v) => ({
    id: v.id,
    name: v.name,
    slug: v.slug,
    phone: v.phone,
    address: v.address,
    openHour: v.openHour,
    closeHour: v.closeHour,
    fieldsCount: v._count.fields,
    members: v.members.map((m) => ({
      id: m.id,
      role: m.role,
      roleLabel: isVenueRole(m.role) ? roleLabel(m.role as VenueRole) : m.role,
      user: m.user,
    })),
  }));

  const usersDTO = users.map((u) => ({
    id: u.id,
    name: u.name,
    email: u.email,
    isSystemAdmin: u.isSystemAdmin,
    memberships: u.memberships.map((m) => ({
      id: m.id,
      role: m.role,
      roleLabel: isVenueRole(m.role) ? roleLabel(m.role as VenueRole) : m.role,
      venue: m.venue,
    })),
  }));

  return (
    <main className="mx-auto min-h-dvh max-w-4xl px-4 pb-20 pt-6 sm:px-6">
      <header className="mb-8 flex items-start justify-between gap-3">
        <div>
          <Brand size="sm" />
          <h1 className="mt-4 font-display text-3xl font-bold text-ink">Sistema</h1>
          <p className="mt-1 text-sm text-muted">
            Admin · {user.name} · arenas e usuários
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/minhas-arenas"
            className="rounded-xl px-3 py-2 text-sm font-semibold text-turf hover:bg-white/70"
          >
            Minhas arenas
          </Link>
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

      <SystemDashboard venues={venuesDTO} users={usersDTO} />
    </main>
  );
}
