import { redirect } from "next/navigation";
import { format, parseISO } from "date-fns";
import { ptBR } from "date-fns/locale";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { logoutAction } from "@/lib/actions";
import { BrandLogo } from "@/components/brand-logo";
import { ChangePasswordButton } from "@/components/change-password";
import { SystemOverview } from "@/components/system-overview";
import { nowInArenaTimeZone } from "@/lib/time";
import { buildSubscriptionOverview } from "@/lib/subscription-overview";
import { ensureOnboardingSchema } from "@/lib/onboarding-schema";

export default async function SistemaPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/entrar?redirectTo=/sistema");
  if (!user.isSystemAdmin) redirect("/minhas-arenas");

  await ensureOnboardingSchema();

  const [venues, payments, recentRows] = await Promise.all([
    prisma.venue.findMany({
      orderBy: { name: "asc" },
      select: {
        id: true,
        name: true,
        slug: true,
        phone: true,
        subscriptionPlan: true,
        subscriptionStatus: true,
        currentPeriodEnd: true,
        subscriptionPriceCents: true,
      },
    }),
    prisma.subscriptionPayment.findMany({
      where: { voidedAt: null },
      orderBy: { createdAt: "asc" },
      select: { venueId: true, paidOn: true, amountCents: true },
    }),
    prisma.subscriptionPayment.findMany({
      where: { voidedAt: null },
      orderBy: [{ paidOn: "desc" }, { createdAt: "desc" }],
      take: 6,
      select: {
        id: true,
        paidOn: true,
        amountCents: true,
        method: true,
        partial: true,
        venue: { select: { id: true, name: true } },
      },
    }),
  ]);
  const today = nowInArenaTimeZone().date;
  const overview = buildSubscriptionOverview(venues, payments, today);
  const recentPayments = recentRows.map((p) => ({
    id: p.id,
    paidOn: p.paidOn,
    amountCents: p.amountCents,
    method: p.method,
    partial: p.partial,
    venueId: p.venue.id,
    venueName: p.venue.name,
  }));

  const weekday = format(parseISO(today), "EEEE, d 'de' MMMM", { locale: ptBR });
  const dateLabel = weekday.charAt(0).toUpperCase() + weekday.slice(1);

  async function doLogout() {
    "use server";
    await logoutAction();
    redirect("/entrar");
  }

  return (
    <div className="min-h-dvh bg-areia">
      <main className="mx-auto max-w-6xl px-4 pb-20 pt-6 sm:px-6 sm:pt-8">
        <header className="mb-8 flex items-center justify-between gap-3">
          <BrandLogo className="text-grama" textClassName="text-lg text-tinta" />
          <div className="flex items-center gap-1">
            <span className="hidden px-2 text-sm font-semibold text-tinta-muted sm:inline">{user.name}</span>
            <ChangePasswordButton />
            <form action={doLogout}>
              <button
                type="submit"
                className="rounded-xl px-3 py-2 text-sm font-semibold text-muted transition hover:bg-white/70 hover:text-ink"
              >
                Sair
              </button>
            </form>
          </div>
        </header>

        <div className="mb-6">
          <p className="text-sm text-tinta-muted">{dateLabel}</p>
          <h1 className="mt-1 font-display text-3xl font-bold tracking-tight text-tinta sm:text-4xl">Visão geral</h1>
        </div>

        <SystemOverview overview={overview} recentPayments={recentPayments} today={today} />
      </main>
    </div>
  );
}
