/**
 * Cria uma arena com espaços, turmas cobradas pela arena, alunos e pagamentos a partir de um JSON
 * preparado fora do repositório (os dados pessoais não entram no Git).
 *
 * Rodar: npx tsx scripts/import-class-roster.ts <arquivo.json> [--replace]
 * Fora do banco de desenvolvimento exige CONFIRM_DATABASE_HOST=<host>, como o db:push.
 * --replace apaga antes a arena com o mesmo identificador (só no banco de desenvolvimento).
 */
import fs from "node:fs";
import { databaseHost, isDevDatabase } from "../prisma/db-target";
import { prisma } from "../src/lib/db";
import { linkCustomer } from "../src/lib/customer-link";
import { classEnrollmentSchema } from "../src/lib/validators";
import { addMonthsOnDueDay, dayOfISO, isCourtesy } from "../src/lib/class-billing";
import { canonicalPhone } from "../src/lib/phone";
import { classHoursError, venueWeekHours } from "../src/lib/venue-hours";
import { trialSubscriptionDefaults } from "../src/lib/subscription";
import { deleteVenue } from "../src/lib/venue-deletion";
import { isISODate, todayISO } from "../src/lib/time";

type RosterPayment = { paidOn: string; amountCents: number; method: string; periodStart: string; periodEnd: string };
type Roster = {
  venue: { name: string; slug: string; openHour: number; closeHour: number };
  fields: { name: string; category: "areia" | "futebol" }[];
  classes: {
    key: string;
    name: string;
    modality: "futevolei" | "beach_tenis" | "volei";
    coachName: string;
    weekdays: number[];
    startMinute: number;
    endMinute: number;
    fieldIndex: number;
  }[];
  students: {
    classKey: string;
    name: string;
    phone: string;
    notes: string | null;
    /** Cortesia: plano, valor e vencimento nulos, sem pagamento. */
    planMonths: number | null;
    priceCents: number | null;
    paymentMethod: string;
    nextDueDate: string | null;
    payment: RosterPayment | null;
  }[];
};

const MODULES_ON = ["turmas", "clientes"];

function fail(message: string): never {
  console.error(`✗ ${message}`);
  process.exit(1);
}

/** Mesmas regras da matrícula pelo painel, mais as do pagamento lançado junto. */
function validate(roster: Roster) {
  const today = todayISO();
  const week = venueWeekHours({ weekHours: null, openHour: roster.venue.openHour, closeHour: roster.venue.closeHour });
  const classKeys = new Set<string>();
  for (const c of roster.classes) {
    if (!roster.fields[c.fieldIndex]) fail(`Turma ${c.name}: espaço inexistente`);
    const hoursError = classHoursError(week, c.weekdays, c.startMinute, c.endMinute);
    if (hoursError) fail(`Turma ${c.name}: ${hoursError}`);
    classKeys.add(c.key);
  }
  for (const s of roster.students) {
    if (!classKeys.has(s.classKey)) fail(`${s.name}: turma ${s.classKey} não existe`);
    const parsed = classEnrollmentSchema.safeParse({
      name: s.name,
      phone: s.phone || undefined,
      planMonths: s.planMonths ?? undefined,
      paymentMethod: s.paymentMethod,
      nextDueDate: s.nextDueDate ?? undefined,
      notes: s.notes ?? undefined,
    });
    if (!parsed.success) fail(`${s.name}: ${parsed.error.errors[0]?.message}`);
    if (isCourtesy(s.paymentMethod)) {
      if (s.planMonths !== null || s.priceCents !== null || s.nextDueDate !== null || s.payment) {
        fail(`${s.name}: cortesia não tem plano, valor, vencimento nem pagamento`);
      }
      continue;
    }
    if (!(s.priceCents! > 0)) fail(`${s.name}: valor inválido`);
    const p = s.payment;
    if (p) {
      if (![p.paidOn, p.periodStart, p.periodEnd].every(isISODate)) fail(`${s.name}: data de pagamento inválida`);
      if (p.paidOn > today) fail(`${s.name}: pagamento no futuro (${p.paidOn})`);
      if (!(p.amountCents > 0) || p.amountCents < s.priceCents!) fail(`${s.name}: pagamento menor que o plano`);
      const expectedEnd = addMonthsOnDueDay(p.periodStart, s.planMonths!, dayOfISO(p.periodStart));
      if (p.periodEnd !== expectedEnd) fail(`${s.name}: período ${p.periodStart}–${p.periodEnd} não bate com o plano`);
      if (p.periodEnd !== s.nextDueDate) fail(`${s.name}: vencimento diferente do fim do período pago`);
    }
  }
}

async function main() {
  const [file, flag] = process.argv.slice(2);
  if (!file) fail("Informe o arquivo JSON");
  const replace = flag === "--replace";

  const host = databaseHost();
  const dev = isDevDatabase(host);
  if (!dev && process.env.CONFIRM_DATABASE_HOST !== host) {
    fail(`Destino ${host || "desconhecido"} não é o banco de desenvolvimento. Para produção: CONFIRM_DATABASE_HOST=${host}`);
  }
  if (replace && !dev) fail("--replace só no banco de desenvolvimento");
  console.log(`Destino: ${host}${dev ? " (desenvolvimento)" : " (PRODUÇÃO)"}`);

  const roster = JSON.parse(fs.readFileSync(file, "utf-8")) as Roster;
  validate(roster);

  const existing = await prisma.venue.findUnique({ where: { slug: roster.venue.slug }, select: { id: true } });
  if (existing) {
    if (!replace) fail(`Já existe arena com o identificador ${roster.venue.slug}`);
    const removed = await deleteVenue(existing.id, roster.venue.slug, false);
    if (!removed.ok) fail(removed.error);
    console.log(`Arena anterior ${roster.venue.slug} apagada (--replace)`);
  }

  const today = todayISO();
  const trial = trialSubscriptionDefaults();
  const result = await prisma.$transaction(
    async (tx) => {
      const venue = await tx.venue.create({
        data: {
          name: roster.venue.name,
          slug: roster.venue.slug,
          openHour: roster.venue.openHour,
          closeHour: roster.venue.closeHour,
          subscriptionPlan: trial.subscriptionPlan,
          subscriptionStatus: trial.subscriptionStatus,
          currentPeriodEnd: trial.currentPeriodEnd,
          modules: { create: MODULES_ON.map((moduleId) => ({ moduleId, enabled: true })) },
        },
      });
      const fieldIds: string[] = [];
      for (const [i, f] of roster.fields.entries()) {
        const field = await tx.field.create({ data: { venueId: venue.id, name: f.name, category: f.category, sortOrder: i } });
        fieldIds.push(field.id);
      }
      const coachIds = new Map<string, string>();
      for (const name of new Set(roster.classes.map((c) => c.coachName))) {
        const coach = await tx.coach.create({ data: { venueId: venue.id, name } });
        coachIds.set(name, coach.id);
      }
      const classIds = new Map<string, string>();
      for (const c of roster.classes) {
        const group = await tx.classGroup.create({
          data: {
            venueId: venue.id,
            fieldId: fieldIds[c.fieldIndex],
            name: c.name,
            modality: c.modality,
            coachId: coachIds.get(c.coachName),
            coachName: c.coachName,
            weekdays: c.weekdays,
            startMinute: c.startMinute,
            endMinute: c.endMinute,
            startDate: today,
            billing: "venue",
          },
        });
        classIds.set(c.key, group.id);
      }
      let linked = 0;
      let payments = 0;
      for (const s of roster.students) {
        const phone = canonicalPhone(s.phone).trim();
        const customerId = await linkCustomer(tx, venue.id, phone, s.name, { detectGeneric: true });
        if (customerId) linked += 1;
        const student = await tx.classStudent.create({
          data: {
            classId: classIds.get(s.classKey)!,
            name: s.name,
            phone,
            customerId,
            planMonths: s.planMonths,
            priceCents: s.priceCents,
            paymentMethod: s.paymentMethod,
            dueDay: s.nextDueDate ? dayOfISO(s.payment?.periodStart ?? s.nextDueDate) : null,
            nextDueDate: s.nextDueDate,
            notes: s.notes,
          },
        });
        if (s.payment) {
          await tx.classPayment.create({
            data: {
              venueId: venue.id,
              studentId: student.id,
              paidOn: s.payment.paidOn,
              amountCents: s.payment.amountCents,
              method: s.payment.method,
              periodStart: s.payment.periodStart,
              periodEnd: s.payment.periodEnd,
            },
          });
          payments += 1;
        }
      }
      return { venueId: venue.id, fields: fieldIds.length, classes: classIds.size, linked, payments };
    },
    { timeout: 120_000, maxWait: 20_000 },
  );

  console.log(
    `✓ ${roster.venue.name} (${roster.venue.slug}) criada: ${result.fields} espaços, ${result.classes} turmas, ` +
      `${roster.students.length} alunos (${result.linked} ligados a clientes), ${result.payments} pagamentos. id=${result.venueId}`,
  );
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
