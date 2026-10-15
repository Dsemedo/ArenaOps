import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { getVenueAccess, roleLabel } from "@/lib/auth";
import { normalizeBrandColor } from "@/lib/brand-color";
import { fieldCategoryOf } from "@/lib/field-category";
import {
  ensureWeeklyBookingsForDate,
  getBlockedMensalistasForDate,
} from "@/lib/weekly";
import { hasEnded, nowInArenaTimeZone, todayISO } from "@/lib/time";
import { AdminDayBoard } from "@/components/admin-day-board";
import { logoutAction } from "@/lib/actions";
import { isFeatureEnabled } from "@/lib/features";
import { venueLogoUrl } from "@/lib/venue-logo";
import { fieldPhotoUrl } from "@/lib/field-photo";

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
    include: {
      fields: {
        orderBy: { sortOrder: "asc" },
        include: { photo: { select: { updatedAt: true } } },
      },
      logo: { select: { updatedAt: true } },
    },
  });

  if (!venue) redirect("/");

  const access = await getVenueAccess(slug);
  if (!access) redirect(`/entrar?redirectTo=/a/${slug}/admin`);

  await ensureWeeklyBookingsForDate(venue.id, date);

  const fieldIds = venue.fields.map((f) => f.id);
  const fieldNameById = new Map(venue.fields.map((f) => [f.id, f.name]));

  const arenaNow = nowInArenaTimeZone();

  const [bookings, blockedMensalistas, weeklySeriesRows, pendingRows] = await Promise.all([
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
    prisma.booking.findMany({
      where: {
        fieldId: { in: fieldIds },
        source: "public",
        status: "confirmed",
        ownerConfirmedAt: null,
        date: { gte: arenaNow.date },
      },
      orderBy: [{ date: "asc" }, { startMinute: "asc" }],
      take: 30,
      select: {
        id: true,
        fieldId: true,
        date: true,
        startMinute: true,
        endMinute: true,
        responsibleName: true,
        paymentMethod: true,
        priceCents: true,
        ballRentalCents: true,
        sandSport: true,
      },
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
    publicMinNoticeMinutes: venue.publicMinNoticeMinutes,
    publicBookingEnabled: venue.publicBookingEnabled,
    publicBookingAvailable: isFeatureEnabled("publicBooking", venue.slug),
    logoUrl: venue.logo ? venueLogoUrl(venue.slug, venue.logo.updatedAt) : null,
    brandColor: normalizeBrandColor(venue.brandColor),
    ballRental: {
      futebolCents: venue.ballFutebolCents,
      voleiCents: venue.ballVoleiCents,
      futevoleiCents: venue.ballFutevoleiCents,
    },
    // Só o dono edita o Pix; gerente não recebe esses dados.
    pix:
      access.role === "owner"
        ? {
            keyType: venue.pixKeyType,
            key: venue.pixKey,
            receiverName: venue.pixReceiverName,
            city: venue.pixCity,
          }
        : null,
  };

  const fieldsDTO = venue.fields.map((f) => ({
    id: f.id,
    name: f.name,
    sortOrder: f.sortOrder,
    active: f.active,
    hourlyPriceCents: f.hourlyPriceCents,
    description: f.description,
    category: fieldCategoryOf(f.category),
    photoUrl: f.photo ? fieldPhotoUrl(venue.slug, f.id, f.photo.updatedAt) : null,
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
    source: b.source,
    priceCents: b.priceCents,
    ballRentalCents: b.ballRentalCents,
    sandSport: b.sandSport,
    awaitingConfirmation: b.source === "public" && !b.ownerConfirmedAt,
    notRealized: b.notRealizedAt !== null,
    fieldName: fieldNameById.get(b.fieldId),
  }));

  const pendingPublicDTO = pendingRows
    .filter((b) => !hasEnded(b.date, b.endMinute, arenaNow))
    .map((b) => ({
      id: b.id,
      date: b.date,
      startMinute: b.startMinute,
      endMinute: b.endMinute,
      fieldName: fieldNameById.get(b.fieldId) || "Campo",
      responsibleName: b.responsibleName,
      paymentMethod: b.paymentMethod,
      priceCents: b.priceCents,
      ballRentalCents: b.ballRentalCents,
      sandSport: b.sandSport,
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
    priceCents: s.priceCents,
    ballRentalCents: s.ballRentalCents,
    sandSport: s.sandSport,
    startDate: s.startDate,
    endDate: s.endDate,
  }));

  const canConfigure = access.role === "owner";
  const canManageBookings = access.role === "owner";
  const canEditMensalistas = access.role === "owner";

  async function doLogout() {
    "use server";
    await logoutAction();
    redirect("/entrar");
  }

  return (
    <AdminDayBoard
      slug={slug}
      date={date}
      tab={tab}
      venue={venueDTO}
      fields={fieldsDTO}
      bookings={bookingsDTO}
      pendingPublic={pendingPublicDTO}
      weeklySeries={weeklySeriesDTO}
      blockedMensalistas={blockedMensalistas}
      canConfigure={canConfigure}
      canManageBookings={canManageBookings}
      canEditMensalistas={canEditMensalistas}
      isSystemAdmin={access.isSystemAdmin}
      venueName={venue.name}
      roleLine={`${
        access.isSystemAdmin ? "Admin do sistema" : roleLabel(access.role)
      }${venue.address ? ` · ${venue.address}` : ""}`}
      logoutAction={doLogout}
    />
  );
}
