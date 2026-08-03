import Link from "next/link";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { getAdminSession } from "@/lib/auth";
import { ensureWeeklyBookingsForDate } from "@/lib/weekly";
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

  const session = await getAdminSession(slug);
  if (!session) {
    redirect(`/a/${slug}/admin/login`);
  }

  await ensureWeeklyBookingsForDate(venue.id, date);

  const bookings = await prisma.booking.findMany({
    where: {
      date,
      fieldId: { in: venue.fields.map((f) => f.id) },
      status: "confirmed",
    },
    orderBy: { startMinute: "asc" },
  });

  const venueDTO = {
    id: venue.id,
    name: venue.name,
    slug: venue.slug,
    phone: venue.phone,
    address: venue.address,
    openHour: venue.openHour,
    closeHour: venue.closeHour,
    slotMinutes: venue.slotMinutes,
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
    status: b.status,
    recurrence: b.recurrence,
    seriesId: b.seriesId,
    fieldName: venue.fields.find((f) => f.id === b.fieldId)?.name,
  }));

  async function doLogout() {
    "use server";
    await logoutAction(slug);
    redirect(`/a/${slug}/admin/login`);
  }

  return (
    <main className="mx-auto min-h-dvh max-w-3xl px-4 pb-20 pt-6 sm:px-6">
      <header className="mb-6 flex items-start justify-between gap-3 animate-fade-up">
        <div>
          <Link href="/" className="font-display text-sm font-bold text-turf">
            Marcô
          </Link>
          <h1 className="mt-1 font-display text-2xl font-bold text-ink sm:text-3xl">
            {venue.name}
          </h1>
          {venue.address && <p className="mt-0.5 text-xs text-muted">{venue.address}</p>}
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
      />
    </main>
  );
}
