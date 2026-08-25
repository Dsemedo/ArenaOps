import Link from "next/link";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { logoutAction } from "@/lib/actions";
import { Brand } from "@/components/ui";
import { ChangePasswordButton } from "@/components/change-password";
import { SystemDashboard } from "@/components/system-dashboard";

export default async function SistemaPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/entrar?redirectTo=/sistema");
  if (!user.isSystemAdmin) redirect("/minhas-arenas");

  const venues = await prisma.venue.findMany({
    orderBy: { name: "asc" },
    include: {
      _count: { select: { fields: true, members: true } },
    },
  });

  async function doLogout() {
    "use server";
    await logoutAction();
    redirect("/entrar");
  }

  const venuesDTO = venues.map((v) => ({
    id: v.id,
    name: v.name,
    slug: v.slug,
    address: v.address,
    fieldsCount: v._count.fields,
    membersCount: v._count.members,
  }));

  return (
    <main className="mx-auto min-h-dvh max-w-3xl px-4 pb-20 pt-6 sm:px-6">
      <header className="mb-8 flex items-start justify-between gap-3">
        <div>
          <Brand size="sm" />
          <h1 className="mt-4 font-display text-3xl font-bold text-ink">Arenas</h1>
          <p className="mt-1 text-sm text-muted">Admin · {user.name}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/minhas-arenas"
            className="rounded-xl px-3 py-2 text-sm font-semibold text-turf hover:bg-white/70"
          >
            Minhas arenas
          </Link>
          <ChangePasswordButton />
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

      <SystemDashboard venues={venuesDTO} />
    </main>
  );
}
