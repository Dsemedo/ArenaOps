import Link from "next/link";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { roleLabel, type VenueRole, isVenueRole } from "@/lib/auth";
import { logoutAction } from "@/lib/actions";
import { Brand, Button } from "@/components/ui";
import { ChangePasswordButton } from "@/components/change-password";

export default async function MinhasArenasPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/entrar");

  const memberships = await prisma.venueMember.findMany({
    where: { userId: user.id },
    include: { venue: true },
    orderBy: { createdAt: "asc" },
  });

  async function doLogout() {
    "use server";
    await logoutAction();
    redirect("/entrar");
  }

  return (
    <main className="mx-auto min-h-dvh max-w-lg px-6 py-10">
      <div className="flex items-start justify-between gap-3">
        <div>
          <Brand size="sm" />
          <h1 className="mt-6 font-display text-3xl font-bold text-ink">Minhas arenas</h1>
          <p className="mt-1 text-sm text-muted">
            Olá, {user.name}
            {user.isSystemAdmin ? " · Admin do sistema" : ""}
          </p>
        </div>
        <div className="flex flex-col items-end gap-1">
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
      </div>

      {user.isSystemAdmin && (
        <Link
          href="/sistema"
          className="mt-6 flex items-center justify-between rounded-2xl border border-turf/20 bg-turf/5 px-4 py-3 text-sm font-semibold text-turf hover:bg-turf/10"
        >
          Painel do sistema
          <span aria-hidden>→</span>
        </Link>
      )}

      <ul className="mt-6 space-y-3">
        {memberships.length === 0 && !user.isSystemAdmin ? (
          <li className="rounded-2xl border border-dashed border-line bg-white/50 p-6 text-center text-sm text-muted">
            Você ainda não está vinculado a nenhuma arena. Peça ao admin do sistema para criar o
            vínculo.
          </li>
        ) : null}

        {memberships.map((m) => {
          const role = isVenueRole(m.role) ? (m.role as VenueRole) : "manager";
          return (
            <li key={m.id}>
              <Link
                href={`/a/${m.venue.slug}/admin`}
                className="block rounded-2xl border border-line bg-white/80 px-4 py-3 transition hover:border-turf/40"
              >
                <p className="font-display text-lg font-bold text-ink">{m.venue.name}</p>
                <p className="text-xs text-muted">
                  {roleLabel(role)} · /a/{m.venue.slug}
                </p>
              </Link>
            </li>
          );
        })}
      </ul>

      {user.isSystemAdmin ? (
        <div className="mt-8">
          <Link href="/sistema">
            <Button variant="lime" className="w-full">
              Criar ou gerenciar arenas no sistema
            </Button>
          </Link>
        </div>
      ) : null}
    </main>
  );
}
