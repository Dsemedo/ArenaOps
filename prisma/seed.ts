import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import { format, addDays, getDay, nextDay, Day } from "date-fns";
import { trialSubscriptionDefaults } from "../src/lib/subscription";
import { databaseHost, isDevDatabase } from "./db-target";

if (!isDevDatabase()) {
  console.error(`Seed recusado: ${databaseHost() || "banco desconhecido"} não é o banco de desenvolvimento.`);
  console.error("O seed apaga os dados antes de criar os de exemplo. Defina DEV_DATABASE_HOST no .env.");
  process.exit(1);
}

const prisma = new PrismaClient();

function iso(d: Date) {
  return format(d, "yyyy-MM-dd");
}

function nextWeekday(from: Date, weekday: Day): Date {
  if (getDay(from) === weekday) return from;
  return nextDay(from, weekday);
}

async function main() {
  await prisma.booking.deleteMany();
  await prisma.weeklySeries.deleteMany();
  await prisma.venueMember.deleteMany();
  await prisma.field.deleteMany();
  await prisma.venue.deleteMany();
  await prisma.user.deleteMany();

  const passwordHash = await bcrypt.hash("admin123", 10);

  const [admin, dono, gerente] = await Promise.all([
    prisma.user.create({
      data: {
        name: "Admin ArenaOps",
        email: "admin@arenaops.app",
        passwordHash,
        isSystemAdmin: true,
      },
    }),
    prisma.user.create({
      data: {
        name: "Dono Bora Bola",
        email: "dono@borabola.com",
        passwordHash,
      },
    }),
    prisma.user.create({
      data: {
        name: "Gerente Bora Bola",
        email: "gerente@borabola.com",
        passwordHash,
      },
    }),
  ]);

  const trial = trialSubscriptionDefaults();

  const venue = await prisma.venue.create({
    data: {
      name: "Bora Bola",
      slug: "bora-bola",
      phone: "(11) 98888-7700",
      address: "Rua das Palmeiras, 120 — Zona Sul",
      openHour: 8,
      closeHour: 23,
      slotMinutes: 60,
      subscriptionPlan: trial.subscriptionPlan,
      subscriptionStatus: trial.subscriptionStatus,
      currentPeriodEnd: trial.currentPeriodEnd,
      fields: {
        create: [
          { name: "Campo de Baixo", sortOrder: 0 },
          { name: "Campo 2", sortOrder: 1 },
          { name: "Campo 3", sortOrder: 2 },
        ],
      },
      members: {
        create: [
          { userId: dono.id, role: "owner" },
          { userId: gerente.id, role: "manager" },
        ],
      },
    },
    include: { fields: { orderBy: { sortOrder: "asc" } } },
  });

  const [campoBaixo, campo2, campo3] = venue.fields;
  const today = new Date();
  const todayISO = iso(today);

  // Weekly / mensalista series
  const seriesDefs = [
    {
      fieldId: campoBaixo.id,
      weekday: 1 as Day, // Monday
      startMinute: 20 * 60,
      endMinute: 21 * 60,
      responsibleName: "Carlos Mendes",
      customerPhone: "(11) 99123-4567",
      customerName: null as string | null,
      notes: "Horário fixo dos mensalistas",
    },
    {
      fieldId: campo2.id,
      weekday: 3 as Day, // Wednesday
      startMinute: 19 * 60,
      endMinute: 20 * 60,
      responsibleName: "Rafael Oliveira",
      customerPhone: "(11) 98765-4321",
      customerName: "Time Amigos FC",
      notes: "Treino semanal",
    },
    {
      fieldId: campo3.id,
      weekday: 5 as Day, // Friday
      startMinute: 21 * 60,
      endMinute: 22 * 60,
      responsibleName: "Bruno Costa",
      customerPhone: "(11) 97654-3210",
      customerName: null,
      notes: null as string | null,
    },
    {
      fieldId: campoBaixo.id,
      weekday: 6 as Day, // Saturday
      startMinute: 18 * 60,
      endMinute: 19 * 60,
      responsibleName: "Diego Santos",
      customerPhone: "(11) 96543-2109",
      customerName: "Campeonato Interno",
      notes: "Final de semana fixo",
    },
  ];

  for (const s of seriesDefs) {
    const start = nextWeekday(addDays(today, -21), s.weekday);
    const series = await prisma.weeklySeries.create({
      data: {
        fieldId: s.fieldId,
        weekday: s.weekday,
        startDate: iso(start),
        endDate: null,
        startMinute: s.startMinute,
        endMinute: s.endMinute,
        customerName: s.customerName,
        responsibleName: s.responsibleName,
        customerPhone: s.customerPhone,
        notes: s.notes,
        active: true,
      },
    });

    // Materialize past/present/future occurrences for the series
    for (let weekOffset = -2; weekOffset <= 2; weekOffset++) {
      const base = nextWeekday(today, s.weekday);
      const occurrence = addDays(base, weekOffset * 7);
      if (iso(occurrence) < series.startDate) continue;
      await prisma.booking.create({
        data: {
          fieldId: s.fieldId,
          date: iso(occurrence),
          startMinute: s.startMinute,
          endMinute: s.endMinute,
          customerName: s.customerName,
          responsibleName: s.responsibleName,
          customerPhone: s.customerPhone,
          notes: s.notes,
          status: "confirmed",
          recurrence: "weekly",
          seriesId: series.id,
        },
      });
    }
  }

  // Busy evening one-off bookings for today and nearby days
  const oneOffs = [
    {
      fieldId: campoBaixo.id,
      date: todayISO,
      startMinute: 18 * 60,
      endMinute: 19 * 60,
      responsibleName: "André Lima",
      customerPhone: "(11) 91234-5678",
      customerName: null as string | null,
      notes: "Aniversário — 10x10",
    },
    {
      fieldId: campoBaixo.id,
      date: todayISO,
      startMinute: 19 * 60,
      endMinute: 20 * 60,
      responsibleName: "Felipe Nogueira",
      customerPhone: "(11) 92345-6789",
      customerName: "Vs. Unidos do Morro",
      notes: null,
    },
    {
      fieldId: campo2.id,
      date: todayISO,
      startMinute: 20 * 60,
      endMinute: 21 * 60,
      responsibleName: "Gustavo Ferreira",
      customerPhone: "(11) 93456-7890",
      customerName: null,
      notes: "Empresa — RH",
    },
    {
      fieldId: campo2.id,
      date: todayISO,
      startMinute: 21 * 60,
      endMinute: 22 * 60,
      responsibleName: "Henrique Alves",
      customerPhone: "(11) 94567-8901",
      customerName: null,
      notes: null,
    },
    {
      fieldId: campo3.id,
      date: todayISO,
      startMinute: 18 * 60,
      endMinute: 19 * 60,
      responsibleName: "Igor Barbosa",
      customerPhone: "(11) 95678-9012",
      customerName: "Campeonato Society",
      notes: "Semi-final",
    },
    {
      fieldId: campo3.id,
      date: todayISO,
      startMinute: 19 * 60,
      endMinute: 20 * 60,
      responsibleName: "João Pedro Rocha",
      customerPhone: "(11) 96789-0123",
      customerName: null,
      notes: null,
    },
    {
      fieldId: campoBaixo.id,
      date: iso(addDays(today, 1)),
      startMinute: 19 * 60,
      endMinute: 20 * 60,
      responsibleName: "Lucas Martins",
      customerPhone: "(11) 97890-1234",
      customerName: null,
      notes: "Grupo da firma",
    },
    {
      fieldId: campo2.id,
      date: iso(addDays(today, 1)),
      startMinute: 20 * 60,
      endMinute: 21 * 60,
      responsibleName: "Marcelo Vieira",
      customerPhone: "(11) 98901-2345",
      customerName: "Amigos do Bairro",
      notes: null,
    },
    {
      fieldId: campo3.id,
      date: iso(addDays(today, 1)),
      startMinute: 21 * 60,
      endMinute: 22 * 60,
      responsibleName: "Nicolas Prado",
      customerPhone: "(11) 99012-3456",
      customerName: null,
      notes: "Reserva confirmada no WhatsApp",
    },
    {
      fieldId: campoBaixo.id,
      date: iso(addDays(today, 2)),
      startMinute: 18 * 60,
      endMinute: 19 * 60,
      responsibleName: "Otávio Ribeiro",
      customerPhone: "(11) 90123-4567",
      customerName: null,
      notes: null,
    },
    {
      fieldId: campo2.id,
      date: iso(addDays(today, 2)),
      startMinute: 19 * 60,
      endMinute: 21 * 60,
      responsibleName: "Paulo Henrique Silva",
      customerPhone: "(11) 91111-2222",
      customerName: "Torneio Empresarial",
      notes: "2 horas — 2 times",
    },
    {
      fieldId: campo3.id,
      date: iso(addDays(today, 2)),
      startMinute: 20 * 60,
      endMinute: 21 * 60,
      responsibleName: "Quintino Souza",
      customerPhone: "(11) 92222-3333",
      customerName: null,
      notes: null,
    },
  ];

  for (const b of oneOffs) {
    // Skip if conflicts with an already-seeded weekly booking
    const conflict = await prisma.booking.findFirst({
      where: {
        fieldId: b.fieldId,
        date: b.date,
        status: "confirmed",
        startMinute: { lt: b.endMinute },
        endMinute: { gt: b.startMinute },
      },
    });
    if (conflict) continue;

    await prisma.booking.create({
      data: {
        ...b,
        status: "confirmed",
        recurrence: "none",
      },
    });
  }

  console.log(`Seeded venue "${venue.name}" (${venue.slug}) with ${venue.fields.length} fields`);
  console.log(`Admin sistema: admin@arenaops.app / admin123`);
  console.log(`Dono: dono@borabola.com / admin123`);
  console.log(`Gerente: gerente@borabola.com / admin123`);
  console.log(`Today bookings around ${todayISO}`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
