import { prisma } from "./db";
import { priceForDuration } from "./money";
import { isClosed } from "./closures";
import { seriesRunsOn } from "./performance";
import { addDaysISO, hasEnded, rangesOverlap, type ArenaNow } from "./time";
import { linesTotal } from "./comandas";
import {
  CUSTOMER_RECORD_PREFIX,
  CUSTOMER_UPCOMING,
  DELETED_CUSTOMER_NAME,
  customerKeyOf,
  customerRecordKey,
  isDeletedCustomer,
  normalizePhone,
  type CustomerBookingRow,
  type CustomerClassRow,
  type CustomerDetail,
  type CustomerListItem,
} from "./customers";
import { studentStatus } from "./class-billing";

/** Limite de segurança: arenas com histórico muito longo não derrubam a página. */
const MAX_BOOKINGS = 20_000;
const MAX_LIST = 3_000;
const MAX_HISTORY = 500;
/** Semanas de mensalista projetadas para achar as próximas reservas. */
const UPCOMING_WEEKS = 8;

/** Turmas e eventos ficam de fora: o histórico é de avulsas e mensalistas. */
const CUSTOMER_RECURRENCES = ["none", "weekly"];

const BOOKING_SELECT = {
  id: true,
  fieldId: true,
  date: true,
  startMinute: true,
  endMinute: true,
  status: true,
  seriesId: true,
  priceCents: true,
  paymentMethod: true,
  notRealizedAt: true,
  cancelledBy: true,
  responsibleName: true,
  customerPhone: true,
  customerId: true,
} as const;

const SERIES_SELECT = {
  id: true,
  fieldId: true,
  weekday: true,
  startDate: true,
  endDate: true,
  startMinute: true,
  endMinute: true,
  priceCents: true,
  paymentMethod: true,
  active: true,
  responsibleName: true,
  customerPhone: true,
  customerId: true,
} as const;

/** Com cadastro, a pessoa é o cliente; sem cadastro, telefone + nome como foram digitados. */
function keyOf(r: { customerId: string | null; customerPhone: string; responsibleName: string }) {
  return r.customerId ? customerRecordKey(r.customerId) : customerKeyOf(r.customerPhone, r.responsibleName);
}

async function loadVenue(venueId: string) {
  const fields = await prisma.field.findMany({
    where: { venueId },
    orderBy: { sortOrder: "asc" },
    select: { id: true, name: true, active: true, hourlyPriceCents: true },
  });
  const fieldIds = fields.map((f) => f.id);
  const [bookings, series] = await Promise.all([
    prisma.booking.findMany({
      where: { fieldId: { in: fieldIds }, recurrence: { in: CUSTOMER_RECURRENCES }, eventId: null },
      select: BOOKING_SELECT,
      orderBy: [{ date: "desc" }, { startMinute: "desc" }],
      take: MAX_BOOKINGS,
    }),
    prisma.weeklySeries.findMany({ where: { fieldId: { in: fieldIds } }, select: SERIES_SELECT }),
  ]);
  return { fields, fieldIds, bookings, series };
}

type VenueData = Awaited<ReturnType<typeof loadVenue>>;
type BookingData = VenueData["bookings"][number];
type SeriesData = VenueData["series"][number];

/** Mensalista em vigor: ativo e sem fim, ou com fim a partir de hoje. */
function seriesCurrent(s: SeriesData, today: string) {
  return s.active && (!s.endDate || s.endDate >= today);
}

/** Encerrar o mensalista cancela as marcações dali em diante; isso não é cancelamento do cliente. */
function cancelledBySeriesEnd(b: BookingData, seriesById: Map<string, SeriesData>) {
  if (b.status !== "cancelled" || !b.seriesId) return false;
  const s = seriesById.get(b.seriesId);
  return !!s && !s.active && !!s.endDate && b.date >= s.endDate;
}

export async function listCustomers(venueId: string, now: ArenaNow): Promise<CustomerListItem[]> {
  const [{ bookings, series }, customers, students] = await Promise.all([
    loadVenue(venueId),
    prisma.customer.findMany({ where: { venueId, generic: false }, select: { id: true, name: true } }),
    prisma.classStudent.findMany({
      where: { customerId: { not: null }, class: { venueId, billing: "venue" } },
      select: { customerId: true, name: true, phone: true, active: true, createdAt: true },
    }),
  ]);
  const seriesById = new Map(series.map((s) => [s.id, s]));
  const customerName = new Map(customers.map((c) => [customerRecordKey(c.id), c.name]));
  const byKey = new Map<string, CustomerListItem & { nameDate: string }>();

  const entryFor = (key: string, phone: string, name: string, date: string) => {
    let entry = byKey.get(key);
    if (!entry) {
      entry = {
        key,
        name: name.trim(),
        phone,
        realized: 0,
        lastDate: null,
        nextDate: null,
        mensalista: false,
        aluno: false,
        nameDate: "",
      };
      byKey.set(key, entry);
    }
    // Nome e telefone como foram escritos na reserva mais recente.
    if (date >= entry.nameDate) {
      entry.name = name.trim().replace(/\s+/g, " ");
      entry.phone = phone;
      entry.nameDate = date;
    }
    return entry;
  };

  for (const b of bookings) {
    if (cancelledBySeriesEnd(b, seriesById) || isDeletedCustomer(b.responsibleName, b.customerPhone)) continue;
    const entry = entryFor(keyOf(b), b.customerPhone, b.responsibleName, b.date);
    if (b.status !== "confirmed") continue;
    if (!hasEnded(b.date, b.endMinute, now)) {
      if (!entry.nextDate || b.date < entry.nextDate) entry.nextDate = b.date;
      continue;
    }
    if (!entry.lastDate || b.date > entry.lastDate) entry.lastDate = b.date;
    if (!b.notRealizedAt) entry.realized++;
  }
  for (const s of series) {
    if (!seriesCurrent(s, now.date) || isDeletedCustomer(s.responsibleName, s.customerPhone)) continue;
    entryFor(keyOf(s), s.customerPhone, s.responsibleName, "").mensalista = true;
  }
  for (const s of students) {
    const entry = entryFor(customerRecordKey(s.customerId!), s.phone, s.name, "");
    if (s.active) entry.aluno = true;
  }
  // Quem tem cadastro aparece com o nome do cadastro; a reserva pública não renomeia ninguém.
  for (const [key, name] of customerName) {
    const entry = byKey.get(key);
    if (entry) entry.name = name;
  }

  return [...byKey.values()]
    .sort(
      (a, b) =>
        (b.lastDate ?? b.nextDate ?? "").localeCompare(a.lastDate ?? a.nextDate ?? "") ||
        a.name.localeCompare(b.name, "pt-BR"),
    )
    .slice(0, MAX_LIST)
    .map(({ nameDate: _nameDate, ...c }) => c);
}

export async function getCustomerDetail(
  venueId: string,
  key: string,
  now: ArenaNow,
  withComandas: boolean,
): Promise<CustomerDetail | null> {
  const { fields, fieldIds, bookings: all, series: allSeries } = await loadVenue(venueId);
  const fieldById = new Map(fields.map((f) => [f.id, f]));
  const fieldName = (id: string) => fieldById.get(id)?.name ?? "Espaço";
  const allSeriesById = new Map(allSeries.map((s) => [s.id, s]));

  if (key === customerKeyOf("", DELETED_CUSTOMER_NAME)) return null;
  const customer = await customerOfKey(venueId, key);
  if (key.startsWith(CUSTOMER_RECORD_PREFIX) && !customer) return null;
  const profileKey = customer ? customerRecordKey(customer.id) : key;

  const bookings = all.filter((b) => keyOf(b) === profileKey && !cancelledBySeriesEnd(b, allSeriesById));
  const series = allSeries.filter((s) => keyOf(s) === profileKey);
  const classes = customer ? await classesOf(venueId, customer.id, now.date) : [];
  if (bookings.length === 0 && series.length === 0 && classes.length === 0) return null;

  const priceOf = (b: BookingData) => {
    const known = b.priceCents ?? (b.seriesId ? allSeriesById.get(b.seriesId)?.priceCents : null) ?? null;
    const estimated =
      known === null ? priceForDuration(fieldById.get(b.fieldId)?.hourlyPriceCents ?? null, b.endMinute - b.startMinute) : null;
    return { priceCents: known ?? estimated, estimated: known === null && estimated !== null };
  };

  const comandaByBooking = new Map<string, number>();
  if (withComandas && bookings.length > 0) {
    const comandas = await prisma.comanda.findMany({
      where: { venueId, status: "closed", bookingId: { in: bookings.map((b) => b.id) } },
      select: { bookingId: true, items: { select: { unitPriceCents: true, quantity: true } } },
    });
    for (const c of comandas) if (c.bookingId) comandaByBooking.set(c.bookingId, linesTotal(c.items));
  }

  const rows: CustomerBookingRow[] = bookings.map((b) => {
    const status: CustomerBookingRow["status"] =
      b.status === "cancelled"
        ? "cancelled"
        : !hasEnded(b.date, b.endMinute, now)
          ? "upcoming"
          : b.notRealizedAt
            ? "notRealized"
            : "realized";
    return {
      date: b.date,
      startMinute: b.startMinute,
      endMinute: b.endMinute,
      fieldName: fieldName(b.fieldId),
      ...priceOf(b),
      paymentMethod: b.paymentMethod,
      mensalista: !!b.seriesId,
      status,
      cancelledBy: status === "cancelled" ? b.cancelledBy : null,
      comandaCents: comandaByBooking.get(b.id) ?? null,
    };
  });

  // A Agenda só cria a marcação do mensalista quando o dia é aberto: projeta as próximas.
  const current = series.filter((s) => seriesCurrent(s, now.date));
  if (current.length > 0) {
    const until = addDaysISO(now.date, UPCOMING_WEEKS * 7);
    const [occupied, closures] = await Promise.all([
      prisma.booking.findMany({
        where: { fieldId: { in: fieldIds }, date: { gte: now.date, lte: until } },
        select: { fieldId: true, date: true, startMinute: true, endMinute: true, status: true, seriesId: true },
      }),
      prisma.venueClosure.findMany({
        where: { venueId, startDate: { lte: until }, endDate: { gte: now.date } },
        select: { startDate: true, endDate: true, startMinute: true, endMinute: true, fieldIds: true },
      }),
    ]);
    const materialized = new Set(occupied.flatMap((b) => (b.seriesId ? [`${b.seriesId}|${b.date}`] : [])));
    for (const s of current) {
      if (!fieldById.get(s.fieldId)?.active) continue;
      for (let date = now.date; date <= until; date = addDaysISO(date, 1)) {
        if (!seriesRunsOn(s, date) || materialized.has(`${s.id}|${date}`)) continue;
        if (hasEnded(date, s.endMinute, now)) continue;
        const taken = occupied.some(
          (b) =>
            b.status === "confirmed" &&
            b.fieldId === s.fieldId &&
            b.date === date &&
            rangesOverlap(s.startMinute, s.endMinute, b.startMinute, b.endMinute),
        );
        if (taken || isClosed(closures, s.fieldId, date, s.startMinute, s.endMinute)) continue;
        const estimated =
          s.priceCents === null ? priceForDuration(fieldById.get(s.fieldId)?.hourlyPriceCents ?? null, s.endMinute - s.startMinute) : null;
        rows.push({
          date,
          startMinute: s.startMinute,
          endMinute: s.endMinute,
          fieldName: fieldName(s.fieldId),
          priceCents: s.priceCents ?? estimated,
          estimated: s.priceCents === null && estimated !== null,
          paymentMethod: s.paymentMethod,
          mensalista: true,
          status: "upcoming",
          cancelledBy: null,
          comandaCents: null,
        });
      }
    }
  }

  // Comanda avulsa do cliente (ou, sem cadastro, com o mesmo nome e telefone) também é consumo da pessoa.
  const avulsas = withComandas
    ? (
        await prisma.comanda.findMany({
          where: {
            venueId,
            status: "closed",
            bookingId: null,
            eventId: null,
            ...(customer ? { customerId: customer.id } : { customerId: null, customerName: { not: null } }),
          },
          select: { customerName: true, customerPhone: true, items: { select: { unitPriceCents: true, quantity: true } } },
        })
      ).filter((c) => customer || customerKeyOf(c.customerPhone ?? "", c.customerName ?? "") === key)
    : [];
  const avulsaCents = avulsas.reduce((n, c) => n + linesTotal(c.items), 0);

  const realized = rows.filter((r) => r.status === "realized");
  const withComanda = rows.filter((r) => r.comandaCents !== null);
  const byField = new Map<string, number>();
  for (const r of realized) byField.set(r.fieldName, (byField.get(r.fieldName) ?? 0) + 1);
  const favoriteField = [...byField.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  const firstDate = rows
    .filter((r) => r.status !== "cancelled")
    .reduce<string | null>((min, r) => (!min || r.date < min ? r.date : min), null);
  const latest = bookings[0] ?? null;
  const typedName = latest?.responsibleName ?? series[0]?.responsibleName ?? "";
  const name = customer?.name ?? typedName.trim().replace(/\s+/g, " ");
  const phone = latest?.customerPhone ?? series[0]?.customerPhone ?? customer?.phone ?? "";

  return {
    key: profileKey,
    name,
    phone,
    mensalistas: current.map((s) => ({
      fieldName: fieldName(s.fieldId),
      weekday: s.weekday,
      startMinute: s.startMinute,
      endMinute: s.endMinute,
    })),
    firstDate,
    favoriteField,
    stats: {
      realized: realized.length,
      reservedCents: realized.reduce((n, r) => n + (r.priceCents ?? 0), 0),
      notRealized: rows.filter((r) => r.status === "notRealized").length,
      cancelled: rows.filter((r) => r.status === "cancelled").length,
      consumoCents: withComandas
        ? withComanda.reduce((n, r) => n + (r.comandaCents ?? 0), 0) + avulsaCents
        : null,
      comandas: withComanda.length + avulsas.length,
      mensalidadesCents: customer ? await mensalidadesOf(venueId, customer.id) : 0,
    },
    upcoming: rows
      .filter((r) => r.status === "upcoming")
      .sort((a, b) => a.date.localeCompare(b.date) || a.startMinute - b.startMinute)
      .slice(0, CUSTOMER_UPCOMING),
    history: rows
      .filter((r) => r.status !== "upcoming")
      .sort((a, b) => b.date.localeCompare(a.date) || b.startMinute - a.startMinute)
      .slice(0, MAX_HISTORY),
    classes,
    today: now.date,
  };
}

/**
 * Cadastro da chave: "c|id" é o próprio cliente; telefone + nome (aviso da Agenda, link antigo)
 * cai no cadastro do telefone quando ele existe e não é genérico.
 */
export async function customerOfKey(venueId: string, key: string) {
  const select = { id: true, name: true, phone: true } as const;
  if (key.startsWith(CUSTOMER_RECORD_PREFIX)) {
    return prisma.customer.findFirst({
      where: { id: key.slice(CUSTOMER_RECORD_PREFIX.length), venueId, generic: false },
      select,
    });
  }
  const phone = normalizePhone(key.split("|")[0]);
  if (!phone) return null;
  return prisma.customer.findFirst({ where: { venueId, phone, generic: false }, select });
}

const CLASS_PAYMENTS_SHOWN = 6;

async function mensalidadesOf(venueId: string, customerId: string): Promise<number> {
  const sum = await prisma.classPayment.aggregate({
    where: { venueId, voidedAt: null, student: { customerId } },
    _sum: { amountCents: true },
  });
  return sum._sum.amountCents ?? 0;
}

async function classesOf(venueId: string, customerId: string, today: string): Promise<CustomerClassRow[]> {
  const [venue, students] = await Promise.all([
    prisma.venue.findUnique({ where: { id: venueId }, select: { classGraceDays: true } }),
    prisma.classStudent.findMany({
      where: { customerId, class: { venueId, billing: "venue" } },
      orderBy: [{ active: "desc" }, { createdAt: "desc" }],
      select: {
        active: true,
        endedOn: true,
        planMonths: true,
        priceCents: true,
        paymentMethod: true,
        nextDueDate: true,
        class: { select: { name: true } },
        payments: {
          orderBy: { createdAt: "desc" },
          take: CLASS_PAYMENTS_SHOWN,
          select: {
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
          },
        },
      },
    }),
  ]);
  const graceDays = venue?.classGraceDays ?? 5;
  return students.map((s) => ({
    className: s.class.name,
    active: s.active,
    endedOn: s.endedOn,
    planMonths: s.planMonths,
    priceCents: s.priceCents,
    paymentMethod: s.paymentMethod,
    nextDueDate: s.nextDueDate,
    status: studentStatus(s, today, graceDays),
    payments: s.payments.map(({ voidedAt, ...p }) => ({ ...p, voided: voidedAt !== null })),
  }));
}
