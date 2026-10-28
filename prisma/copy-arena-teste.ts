/**
 * Copia a Arena Teste da produção para o banco de desenvolvimento.
 *
 * - Lê a produção numa transação READ ONLY (o Postgres recusa qualquer escrita).
 * - Só copia a arena `arena-teste`: dados de clientes reais não vão para o dev.
 * - Só grava no banco de desenvolvimento; a Arena Teste do dev é apagada e recriada.
 * - Contas da produção não são copiadas; a arena é ligada às contas de exemplo do seed.
 *
 * Uso: SOURCE_DATABASE_URL=<URL da produção só nesta sessão> pnpm db:copy-arena-teste
 */
import { Prisma, PrismaClient } from "@prisma/client";
import { databaseHost, isDevDatabase } from "./db-target";

const SLUG = "arena-teste";
const DEV_MEMBERS = [
  { email: "dono@borabola.com", role: "owner" },
  { email: "gerente@borabola.com", role: "manager" },
];

function sourceUrl(): string {
  const raw = process.env.SOURCE_DATABASE_URL ?? "";
  const match = raw.match(/postgres(?:ql)?:\/\/[^\s'"]+/);
  if (!match) {
    console.error("Defina SOURCE_DATABASE_URL com a URL do banco de produção.");
    process.exit(1);
  }
  return match[0];
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace("-pooler", "");
  } catch {
    return "";
  }
}

async function main() {
  const target = databaseHost();
  if (!isDevDatabase(target)) {
    console.error(`Recusado: o destino ${target || "desconhecido"} não é o banco de desenvolvimento.`);
    process.exit(1);
  }
  const url = sourceUrl();
  const source = hostOf(url);
  if (!source || source === target || isDevDatabase(source)) {
    console.error("Recusado: a origem precisa ser o banco de produção, diferente do destino.");
    process.exit(1);
  }
  console.log(`Origem (só leitura): ${source}`);
  console.log(`Destino: ${target}`);

  const src = new PrismaClient({ datasources: { db: { url } } });
  const dev = new PrismaClient();
  try {
    const data = await src.$transaction(
      async (tx) => {
        await tx.$executeRawUnsafe("SET TRANSACTION READ ONLY");
        const venue = await tx.venue.findUnique({ where: { slug: SLUG } });
        if (!venue) return null;
        const venueId = venue.id;
        const fields = await tx.field.findMany({ where: { venueId } });
        const fieldIds = fields.map((f) => f.id);
        const classGroups = await tx.classGroup.findMany({ where: { venueId } });
        const comandas = await tx.comanda.findMany({ where: { venueId } });
        return {
          venue,
          fields,
          fieldPhotos: await tx.fieldPhoto.findMany({ where: { fieldId: { in: fieldIds } } }),
          logos: await tx.venueLogo.findMany({ where: { venueId } }),
          modules: await tx.venueModule.findMany({ where: { venueId } }),
          classGroups,
          students: await tx.classStudent.findMany({ where: { classId: { in: classGroups.map((c) => c.id) } } }),
          events: await tx.venueEvent.findMany({ where: { venueId } }),
          series: await tx.weeklySeries.findMany({ where: { fieldId: { in: fieldIds } } }),
          bookings: await tx.booking.findMany({ where: { fieldId: { in: fieldIds } } }),
          closures: await tx.venueClosure.findMany({ where: { venueId } }),
          saleItems: await tx.saleItem.findMany({ where: { venueId } }),
          comandas,
          comandaItems: await tx.comandaItem.findMany({ where: { comandaId: { in: comandas.map((c) => c.id) } } }),
        };
      },
      { maxWait: 15_000, timeout: 60_000 },
    );
    if (!data) {
      console.error(`A arena ${SLUG} não existe na origem.`);
      process.exit(1);
    }

    const members = await dev.user.findMany({
      where: { email: { in: DEV_MEMBERS.map((m) => m.email) } },
      select: { id: true, email: true },
    });

    await dev.$transaction(
      async (tx) => {
        await tx.venue.deleteMany({ where: { OR: [{ slug: SLUG }, { id: data.venue.id }] } });
        await tx.venue.create({
          data: {
            ...data.venue,
            weekHours: data.venue.weekHours ?? Prisma.DbNull,
            sandPrices: data.venue.sandPrices ?? Prisma.DbNull,
          },
        });
        await tx.venueLogo.createMany({ data: data.logos });
        await tx.field.createMany({
          data: data.fields.map((f) => ({ ...f, priceTable: f.priceTable ?? Prisma.DbNull })),
        });
        await tx.fieldPhoto.createMany({ data: data.fieldPhotos });
        await tx.venueModule.createMany({ data: data.modules });
        await tx.classGroup.createMany({ data: data.classGroups });
        await tx.classStudent.createMany({ data: data.students });
        await tx.venueEvent.createMany({ data: data.events });
        await tx.weeklySeries.createMany({ data: data.series });
        await tx.booking.createMany({ data: data.bookings });
        await tx.venueClosure.createMany({ data: data.closures });
        await tx.saleItem.createMany({ data: data.saleItems });
        await tx.comanda.createMany({ data: data.comandas });
        await tx.comandaItem.createMany({ data: data.comandaItems });
        for (const m of DEV_MEMBERS) {
          const user = members.find((u) => u.email === m.email);
          if (user) await tx.venueMember.create({ data: { userId: user.id, venueId: data.venue.id, role: m.role } });
        }
      },
      { maxWait: 15_000, timeout: 120_000 },
    );

    console.log({
      arena: data.venue.name,
      espacos: data.fields.length,
      mensalistas: data.series.length,
      turmas: data.classGroups.length,
      eventos: data.events.length,
      reservas: data.bookings.length,
      fechamentos: data.closures.length,
      itensAVenda: data.saleItems.length,
      comandas: data.comandas.length,
      acessoNoDev: members.map((u) => u.email),
    });
  } finally {
    await Promise.all([src.$disconnect(), dev.$disconnect()]);
  }
}

main().catch((err) => {
  console.error("Cópia falhou:", err instanceof Error ? err.message.split("\n").slice(-3).join(" ") : err);
  process.exit(1);
});
