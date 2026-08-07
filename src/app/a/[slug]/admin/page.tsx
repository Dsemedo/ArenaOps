import Link from "next/link";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { getVenueAccess, roleLabel } from "@/lib/auth";
import {
  ensureWeeklyBookingsForDate,
  getBlockedMensalistasForDate,
} from "@/lib/weekly";
import { todayISO } from "@/lib/time";
import { AdminDayBoard } from "@/components/admin-day-board";
import { logoutAction } from "@/lib/actions";

export default async function AdminPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ date?: string; tab?: string }>;
}) {
  const { slug } = await params;
  const sp = await searchParams;
  const date = sp.date && /^\d{4}-\d{2}-\d{2}$/.test(sp.date) ? sp.date : todayISO();
  const tab = sp.tab || null;

  const venue = await prisma.venue.findUnique({
    where: { slug },
    include: { fields: { orderBy: { sortOrder: "asc" } } },
  });

  if (!venue) redirect("/");

  const access = await getVenueAccess(slug);
  if (!access) redirect(`/entrar?redirectTo=/a/${slug}/admin`);

  await ensureWeeklyBookingsForDate(venue.id, date);

  const fieldIds = venue.fields.map((f) => f.id);
  const fieldNameById = new Map(venue.fields.map((f) => [f.id, f.name]));

  const [bookings, blockedMensalistas, weeklySeriesRows] = await Promise.all([
    prisma.booking.findMany({
      where: {
        date,
        fieldId: { in: fieldIds },
        status: "confirmed",
      },
      orderBy: { startMinute: "asc" },
    }),
    getBlockedMensalistasForDate(venue.id, date),
    prisma.weeklySeries.findMany({
      where: {
        fieldId: { in: fieldIds },
        active: true,
      },
      orderBy: [{ weekday: "asc" }, { startMinute: "asc" }],
    }),
  ]);

  const venueDTO = {
    id: venue.id,
    name: venue.name,
    slug: venue.slug,
    phone: venue.phone,
    address: venue.address,
    openHour: venue.openHour,
    closeHour: venue.closeHour,
  };

  const fieldsDTO = venue.fields.map((f) => ({
    id: f.id,
    name: f.name,
    sortOrder: f.sortOrder,
    active: f.active,
  }));

  const bookingsDTO = bookings.map((b) => ({
    id: b.id,
    fieldId: b.fieldId,
    date: b.date,
    startMinute: b.startMinute,
    endMinute: b.endMinute,
    customerName: b.customerName,
    responsibleName: b.responsibleName,
    customerPhone: b.customerPhone,
    notes: b.notes,
    paymentMethod: b.paymentMethod,
    status: b.status,
    recurrence: b.recurrence,
    seriesId: b.seriesId,
    fieldName: fieldNameById.get(b.fieldId),
  }));

  const weeklySeriesDTO = weeklySeriesRows.map((s) => ({
    id: s.id,
    fieldId: s.fieldId,
    fieldName: fieldNameById.get(s.fieldId) || "Campo",
    weekday: s.weekday,
    startMinute: s.startMinute,
    endMinute: s.endMinute,
    responsibleName: s.responsibleName,
    customerPhone: s.customerPhone,
    notes: s.notes,
    paymentMethod: s.paymentMethod,
    startDate: s.startDate,
    endDate: s.endDate,
  }));

  const canConfigure = access.role === "owner";
  const canEditMensalistas = access.role === "owner";

  async function doLogout() {
    "use server";
    await logoutAction();
    redirect("/entrar");
  }

  return (
    <main className="mx-auto min-h-dvh max-w-3xl px-4 pb-20 pt-6 sm:px-6">
      <header className="mb-6 flex items-start justify-between gap-3 animate-fade-up">
        <div>
          <Link href="/minhas-arenas" className="font-display text-sm font-bold text-turf">
            ArenaOps
          </Link>
          <h1 className="mt-1 font-display text-2xl font-bold text-ink sm:text-3xl">
            {venue.name}
          </h1>
          <p className="mt-0.5 text-xs text-muted">
            {roleLabel(access.role)}
            {venue.address ? ` · ${venue.address}` : ""}
          </p>
        </div>
        <form action={doLogout}>
          <button
            type="submit"
            className="rounded-xl px-3 py-2 text-sm font-semibold text-muted hover:bg-white/70 hover:text-ink"
          >
            Sair
          </button>
        </form>
      </header>

      <AdminDayBoard
        slug={slug}
        date={date}
        tab={tab}
        venue={venueDTO}
        fields={fieldsDTO}
        bookings={bookingsDTO}
        weeklySeries={weeklySeriesDTO}
        blockedMensalistas={blockedMensalistas}
        canConfigure={canConfigure}
        canEditMensalistas={canEditMensalistas}
      />
    </main>
  );
}
