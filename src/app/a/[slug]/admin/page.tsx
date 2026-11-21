import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { getCurrentUser, getVenueAccess, isVenueRole, roleLabel } from "@/lib/auth";
import { normalizeBrandColor } from "@/lib/brand-color";
import { fieldCategoryOf } from "@/lib/field-category";
import {
  ensureWeeklyBookingsForDate,
  getBlockedMensalistasForDate,
} from "@/lib/weekly";
import {
  ensureClassBookingsForDate,
  getBlockedClassesForDate,
} from "@/lib/classes";
import { ensureDayUseBookingsForDate, getDayUseBoard } from "@/lib/day-use";
import { getVenueModulesMap } from "@/lib/venue-modules";
import { addDaysISO, hasEnded, isISODate, nowInArenaTimeZone, todayISO } from "@/lib/time";

/** Quantos dias de eventos passados a aba mostra. */
const EVENTS_PAST_DAYS = 60;
/** Comandas fechadas que a aba Comandas lista. */
const COMANDAS_CLOSED_DAYS = 30;
import { AdminDayBoard } from "@/components/admin-day-board";
import { AdminOnboardingGate } from "@/components/onboarding/admin-onboarding-gate";
import { logoutAction } from "@/lib/actions";
import { isFeatureEnabled } from "@/lib/features";
import { venueLogoUrl } from "@/lib/venue-logo";
import { fieldPhotoUrl } from "@/lib/field-photo";
import { venueShiftNotice } from "@/lib/notice-shifts";
import { publicSlotRules } from "@/lib/public-slot-rules";
import { COMANDA_INCLUDE, toComandaDTO } from "@/lib/comanda-data";
import { linesTotal, saleCategoryOf, type ComandaSummary } from "@/lib/comandas";
import { customerFlagsFor } from "@/lib/customer-flags";
import { venueWeekHours } from "@/lib/venue-hours";
import { parsePriceTable, venuePricing } from "@/lib/pricing";
import { publicChargeModeOf } from "@/lib/public-charge";
import { ensureOnboardingSchema } from "@/lib/onboarding-schema";

export default async function AdminPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ date?: string; tab?: string }>;
}) {
  const { slug } = await params;
  const sp = await searchParams;
  const tab = sp.tab || null;

  await ensureOnboardingSchema();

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

  const arenaNow = nowInArenaTimeZone();
  const date = sp.date && isISODate(sp.date) ? sp.date : arenaNow.date;

  const modules = await getVenueModulesMap(venue.id);
  const { expireStaleMpBookingsForVenue } = await import("@/lib/mp-payment");
  await expireStaleMpBookingsForVenue(venue.id);
  // Materializa mesmo com o módulo desligado, para não liberar horário de turma ativa.
  await ensureWeeklyBookingsForDate(venue.id, date);
  await ensureClassBookingsForDate(venue.id, date);
  await ensureDayUseBookingsForDate(venue.id, date);

  const fieldIds = venue.fields.map((f) => f.id);
  const fieldNameById = new Map(venue.fields.map((f) => [f.id, f.name]));
  const isOwner = access.role === "owner";

  const [
    bookings,
    blockedMensalistas,
    blockedClasses,
    weeklySeriesRows,
    classRows,
    pendingRows,
    dayClosureRows,
    upcomingClosureRows,
    eventRows,
    saleItemRows,
    comandaRows,
  ] = await Promise.all([
      prisma.booking.findMany({
        where: {
          date,
          fieldId: { in: fieldIds },
          status: "confirmed",
        },
        include: { createdBy: { select: { name: true } }, paidBy: { select: { name: true } } },
        orderBy: { startMinute: "asc" },
      }),
      getBlockedMensalistasForDate(venue.id, date),
      modules.turmas ? getBlockedClassesForDate(venue.id, date) : Promise.resolve([]),
      modules.mensalistas
        ? prisma.weeklySeries.findMany({
            where: {
              fieldId: { in: fieldIds },
              active: true,
            },
            orderBy: [{ weekday: "asc" }, { startMinute: "asc" }],
          })
        : Promise.resolve([]),
      modules.turmas
        ? prisma.classGroup.findMany({
            where: { venueId: venue.id, active: true },
            include: {
              students: {
                where: { active: true },
                orderBy: { createdAt: "asc" },
                select: {
                  id: true,
                  name: true,
                  phone: true,
                  planMonths: true,
                  priceCents: true,
                  paymentMethod: true,
                  nextDueDate: true,
                  notes: true,
                  payments: {
                    orderBy: { createdAt: "desc" },
                    take: 12,
                    select: {
                      id: true,
                      paidOn: true,
                      amountCents: true,
                      method: true,
                      periodStart: true,
                      periodEnd: true,
                      partial: true,
                      discountCents: true,
                      discountReason: true,
                      kind: true,
                      voidedAt: true,
                      createdBy: { select: { name: true } },
                    },
                  },
                  installments: {
                    orderBy: [{ periodStart: "desc" }, { sequence: "asc" }],
                    take: 24,
                    select: {
                      id: true,
                      sequence: true,
                      dueOn: true,
                      amountCents: true,
                      status: true,
                      periodStart: true,
                      periodEnd: true,
                    },
                  },
                },
              },
            },
            orderBy: [{ startMinute: "asc" }, { name: "asc" }],
          })
        : Promise.resolve([]),
      // A fila de confirmação é só do dono; o gerente nem recebe os dados.
      isOwner
        ? prisma.booking.findMany({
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
              customerPhone: true,
              paymentMethod: true,
              paymentStatus: true,
              priceCents: true,
              ballRentalCents: true,
              sandSport: true,
            },
          })
        : Promise.resolve([]),
      prisma.venueClosure.findMany({
        where: { venueId: venue.id, startDate: { lte: date }, endDate: { gte: date } },
        orderBy: { createdAt: "asc" },
      }),
      isOwner
        ? prisma.venueClosure.findMany({
            where: { venueId: venue.id, endDate: { gte: arenaNow.date } },
            orderBy: [{ startDate: "asc" }, { startMinute: "asc" }],
            take: 50,
          })
        : Promise.resolve([]),
      modules.eventos
        ? prisma.venueEvent.findMany({
            where: {
              venueId: venue.id,
              status: "confirmed",
              date: { gte: addDaysISO(arenaNow.date, -EVENTS_PAST_DAYS) },
            },
            include: { bookings: { where: { status: "confirmed" }, select: { fieldId: true } } },
            orderBy: [{ date: "asc" }, { startMinute: "asc" }],
            take: 200,
          })
        : Promise.resolve([]),
      modules.comandas
        ? prisma.saleItem.findMany({
            where: { venueId: venue.id },
            orderBy: [{ active: "desc" }, { name: "asc" }],
          })
        : Promise.resolve([]),
      modules.comandas
        ? Promise.all([
            prisma.comanda.findMany({
              where: { venueId: venue.id, status: "open" },
              include: COMANDA_INCLUDE,
              orderBy: { updatedAt: "desc" },
            }),
            prisma.comanda.findMany({
              where: {
                venueId: venue.id,
                status: "closed",
                closedAt: { gte: new Date(Date.now() - COMANDAS_CLOSED_DAYS * 86_400_000) },
              },
              include: COMANDA_INCLUDE,
              orderBy: { updatedAt: "desc" },
              take: 150,
            }),
          ]).then(([openRows, closedRows]) => [...openRows, ...closedRows])
        : Promise.resolve([]),
    ]);

  const coachRows = modules.turmas
    ? await prisma.coach.findMany({
        where: { venueId: venue.id, active: true },
        orderBy: { name: "asc" },
        select: { id: true, name: true, phone: true, _count: { select: { classes: { where: { active: true } } } } },
      })
    : [];
  const coachesDTO = coachRows.map((c) => ({
    id: c.id,
    name: c.name,
    phone: c.phone,
    activeClasses: c._count.classes,
  }));

  // Comandas das reservas do dia (para a Agenda), mesmo que sejam antigas.
  const dayComandas = modules.comandas
    ? await prisma.comanda.findMany({
        where: {
          venueId: venue.id,
          OR: [
            { bookingId: { in: bookings.map((b) => b.id) } },
            { eventId: { in: bookings.flatMap((b) => (b.eventId ? [b.eventId] : [])) } },
          ],
        },
        select: {
          id: true,
          status: true,
          bookingId: true,
          eventId: true,
          items: { select: { unitPriceCents: true, quantity: true } },
        },
      })
    : [];

  const historyFlags = modules.clientes ? await customerFlagsFor(venue.id, bookings, arenaNow) : {};

  const venueDTO = {
    id: venue.id,
    name: venue.name,
    slug: venue.slug,
    phone: venue.phone,
    address: venue.address,
    openHour: venue.openHour,
    closeHour: venue.closeHour,
    weekHours: venueWeekHours(venue),
    pricing: venuePricing(modules.precos, venue.sandPrices),
    publicMinNotice: venueShiftNotice(venue),
    publicSlotRules: publicSlotRules(venue),
    classGraceDays: venue.classGraceDays,
    paymentTrackingSince: venue.paymentTrackingSince,
    publicBookingEnabled: venue.publicBookingEnabled,
    publicBookingAvailable: isFeatureEnabled("publicBooking", venue.slug),
    logoUrl: venue.logo ? venueLogoUrl(venue.slug, venue.logo.updatedAt) : null,
    brandColor: normalizeBrandColor(venue.brandColor),
    ballRental: {
      futebolCents: venue.ballFutebolCents,
      voleiCents: venue.ballVoleiCents,
      futevoleiCents: venue.ballFutevoleiCents,
    },
    // Só o dono edita cobrança do link; gerente não recebe esses dados.
    pix:
      access.role === "owner"
        ? {
            keyType: venue.pixKeyType,
            key: venue.pixKey,
            receiverName: venue.pixReceiverName,
            city: venue.pixCity,
          }
        : null,
    publicChargeMode: publicChargeModeOf(venue.publicChargeMode),
    mpConfigured: access.role === "owner" ? Boolean(venue.mpAccessTokenEnc) : false,
    mpTokenHint: access.role === "owner" ? venue.mpTokenHint : null,
  };

  const fieldsDTO = venue.fields.map((f) => ({
    id: f.id,
    name: f.name,
    sortOrder: f.sortOrder,
    active: f.active,
    hourlyPriceCents: f.hourlyPriceCents,
    priceTable: parsePriceTable(f.priceTable),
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
    paymentStatus: b.paymentStatus,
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
    eventId: b.eventId,
    classId: b.classId,
    historyFlag: historyFlags[b.id] ?? null,
    createdByName: b.createdBy?.name ?? null,
    paidByName: b.paidBy?.name ?? null,
  }));

  const saleItemsDTO = saleItemRows.map((i) => ({
    id: i.id,
    name: i.name,
    priceCents: i.priceCents,
    category: saleCategoryOf(i.category),
    active: i.active,
    stock: i.stock,
  }));
  const comandasDTO = comandaRows.map((c) => toComandaDTO(c, fieldNameById));
  /** Chave: id da reserva, ou `evento:<id>` para comanda de evento. */
  const comandaSummaries: Record<string, ComandaSummary> = {};
  for (const c of dayComandas) {
    const key = c.eventId ? `evento:${c.eventId}` : c.bookingId;
    if (!key) continue;
    comandaSummaries[key] = {
      id: c.id,
      status: c.status === "closed" ? "closed" : "open",
      totalCents: linesTotal(c.items),
    };
  }

  const eventsDTO = eventRows.map((e) => ({
    id: e.id,
    name: e.name,
    responsibleName: e.responsibleName,
    customerPhone: e.customerPhone,
    date: e.date,
    startMinute: e.startMinute,
    endMinute: e.endMinute,
    priceCents: e.priceCents,
    paymentMethod: e.paymentMethod,
    notes: e.notes,
    fieldIds: e.bookings.map((b) => b.fieldId),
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
      customerPhone: b.customerPhone,
      paymentMethod: b.paymentMethod,
      paymentStatus: b.paymentStatus,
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

  const classGroupsDTO = classRows.map((c) => ({
    id: c.id,
    fieldId: c.fieldId,
    fieldName: fieldNameById.get(c.fieldId) || "Campo",
    name: c.name,
    modality: c.modality,
    coachId: c.coachId,
    coachName: c.coachName,
    coachPhone: c.coachPhone,
    capacity: c.capacity,
    filledSpots: c.filledSpots,
    weekdays: c.weekdays,
    startMinute: c.startMinute,
    endMinute: c.endMinute,
    notes: c.notes,
    hourlyPriceCents: c.hourlyPriceCents,
    billing: c.billing === "venue" ? ("venue" as const) : ("coach" as const),
    students: c.students.map((s) => ({
      id: s.id,
      name: s.name,
      phone: s.phone,
      planMonths: s.planMonths,
      priceCents: s.priceCents,
      paymentMethod: s.paymentMethod,
      nextDueDate: s.nextDueDate,
      notes: s.notes,
      payments: s.payments.map((p) => ({
        id: p.id,
        paidOn: p.paidOn,
        amountCents: p.amountCents,
        method: p.method,
        periodStart: p.periodStart,
        periodEnd: p.periodEnd,
        partial: p.partial,
        discountCents: p.discountCents,
        discountReason: p.discountReason,
        kind: p.kind,
        voided: p.voidedAt !== null,
        createdByName: p.createdBy?.name ?? null,
      })),
      installments: s.installments
        .filter((i) => i.status === "expected" || i.status === "received" || i.status === "cancelled")
        .map((i) => ({
          id: i.id,
          sequence: i.sequence,
          dueOn: i.dueOn,
          amountCents: i.amountCents,
          status: i.status as "expected" | "received" | "cancelled",
          periodStart: i.periodStart,
          periodEnd: i.periodEnd,
        })),
    })),
  }));

  const toClosureDTO = (c: (typeof dayClosureRows)[number]) => ({
    id: c.id,
    startDate: c.startDate,
    endDate: c.endDate,
    startMinute: c.startMinute,
    endMinute: c.endMinute,
    fieldIds: c.fieldIds,
    reason: c.reason,
  });
  const dayClosuresDTO = dayClosureRows.map(toClosureDTO);
  const upcomingClosuresDTO = upcomingClosureRows.map(toClosureDTO);

  const canConfigure = access.role === "owner";
  // Gerente marca avulso, confirma reserva do link e marca "não pagou / não veio".
  const canCreateBookings = access.role === "owner" || access.role === "manager";
  const canConfirmBookings = canCreateBookings;
  const canManageBookings = access.role === "owner";
  const canEditMensalistas = access.role === "owner";
  const canEditClasses = access.role === "owner";
  const canEditEvents = access.role === "owner";

  async function doLogout() {
    "use server";
    await logoutAction();
    redirect("/entrar");
  }

  const currentUser = await getCurrentUser();
  let needsOnboarding = false;
  let onboardingRole: "owner" | "manager" | null = null;
  if (!access.isSystemAdmin && currentUser) {
    const membership = await prisma.venueMember.findUnique({
      where: { userId_venueId: { userId: currentUser.id, venueId: venue.id } },
      select: { role: true, onboardedAt: true },
    });
    if (membership && isVenueRole(membership.role) && membership.onboardedAt == null) {
      needsOnboarding = true;
      onboardingRole = membership.role;
    }
  }

  const activeFields = venue.fields.filter((f) => f.active);
  const hasPricedFields =
    activeFields.length > 0 && activeFields.every((f) => f.hourlyPriceCents !== null);

  return (
    <AdminOnboardingGate
      needsOnboarding={needsOnboarding}
      role={onboardingRole}
      slug={slug}
      venueName={venue.name}
      userName={currentUser?.name || ""}
      setup={{
        hasPricedFields,
        hasPhone: Boolean(venue.phone),
        fieldsCount: venue.fields.length,
      }}
    >
      <AdminDayBoard
        slug={slug}
        date={date}
        tab={tab}
        venue={venueDTO}
        fields={fieldsDTO}
        bookings={bookingsDTO}
        pendingPublic={pendingPublicDTO}
        weeklySeries={weeklySeriesDTO}
        classGroups={classGroupsDTO}
        coaches={coachesDTO}
        blockedMensalistas={blockedMensalistas}
        blockedClasses={blockedClasses}
        dayClosures={dayClosuresDTO}
        upcomingClosures={upcomingClosuresDTO}
        today={arenaNow.date}
        nowMinute={arenaNow.minute}
        modules={modules}
        canConfigure={canConfigure}
        canCreateBookings={canCreateBookings}
        canConfirmBookings={canConfirmBookings}
        canManageBookings={canManageBookings}
        canEditMensalistas={canEditMensalistas}
        canEditClasses={canEditClasses}
        events={eventsDTO}
        canEditEvents={canEditEvents}
        dayUse={modules.dayuse ? await getDayUseBoard(venue.id, date) : null}
        saleItems={saleItemsDTO}
        comandas={comandasDTO}
        comandaSummaries={comandaSummaries}
        isSystemAdmin={access.isSystemAdmin}
        venueName={venue.name}
        roleLine={`${
          access.isSystemAdmin ? "Admin do sistema" : roleLabel(access.role)
        }${venue.address ? ` · ${venue.address}` : ""}`}
        logoutAction={doLogout}
      />
    </AdminOnboardingGate>
  );
}
