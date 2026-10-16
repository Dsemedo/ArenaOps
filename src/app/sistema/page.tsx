import Link from "next/link";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { logoutAction } from "@/lib/actions";
import { Brand } from "@/components/ui";
import { ChangePasswordButton } from "@/components/change-password";
import { SystemDashboard } from "@/components/system-dashboard";
import { addDaysISO, nowInArenaTimeZone } from "@/lib/time";

const USAGE_WINDOW_DAYS = 30;
const USAGE_GROUPS: { label: string; match: (mode: string, device: string) => boolean }[] = [
  { label: "App instalado", match: (mode) => mode === "app" },
  {
    label: "Navegador no celular",
    match: (mode, device) => mode === "browser" && device !== "desktop",
  },
  {
    label: "Navegador no computador",
    match: (mode, device) => mode === "browser" && device === "desktop",
  },
];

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

  const usageSince = addDaysISO(nowInArenaTimeZone().date, -(USAGE_WINDOW_DAYS - 1));
  const usageRows = await prisma.appUsageDay.findMany({
    where: { day: { gte: usageSince } },
    select: { userId: true, mode: true, device: true },
  });
  const usage = USAGE_GROUPS.map((g) => {
    const rows = usageRows.filter((r) => g.match(r.mode, r.device));
    return { label: g.label, users: new Set(rows.map((r) => r.userId)).size, days: rows.length };
  });

  const venuesDTO = venues.map((v) => ({
    id: v.id,
    name: v.name,
    slug: v.slug,
    address: v.address,
    fieldsCount: v._count.fields,
    membersCount: v._count.members,
    subscription: {
      subscriptionPlan: v.subscriptionPlan,
      subscriptionStatus: v.subscriptionStatus,
      currentPeriodEnd: v.currentPeriodEnd,
    },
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

      <section className="mt-8 rounded-2xl border border-line bg-white/80 p-4">
        <h2 className="font-display text-base font-bold text-ink">Como acessam o painel</h2>
        <p className="mb-3 text-xs text-muted">
          Últimos {USAGE_WINDOW_DAYS} dias · donos e gerentes (admins do sistema não contam).
        </p>
        <ul className="divide-y divide-line text-sm">
          {usage.map((u) => (
            <li key={u.label} className="flex items-baseline justify-between gap-3 py-2">
              <span className="text-ink">{u.label}</span>
              <span className="tabular-nums text-muted">
                <strong className="text-ink">{u.users}</strong>{" "}
                {u.users === 1 ? "pessoa" : "pessoas"} · {u.days} {u.days === 1 ? "dia" : "dias"} de
                uso
              </span>
            </li>
          ))}
        </ul>
      </section>
    </main>
  );
}
