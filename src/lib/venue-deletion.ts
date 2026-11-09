import { prisma } from "./db";

export type VenueDeletionSummary = {
  fields: number;
  bookings: number;
  customers: number;
  /** Contas que só acessam esta arena (sem administradores do sistema). */
  soleUsers: { id: string; name: string; email: string }[];
};

/** Quem perde todo acesso ao sistema se a arena sumir. */
async function soleUsersOf(venueId: string) {
  return prisma.user.findMany({
    where: {
      isSystemAdmin: false,
      memberships: { some: { venueId }, every: { venueId } },
    },
    select: { id: true, name: true, email: true },
    orderBy: { name: "asc" },
  });
}

export async function venueDeletionSummary(venueId: string): Promise<VenueDeletionSummary> {
  const [fields, bookings, customers, soleUsers] = await Promise.all([
    prisma.field.count({ where: { venueId } }),
    prisma.booking.count({ where: { field: { venueId } } }),
    prisma.customer.count({ where: { venueId, generic: false } }),
    soleUsersOf(venueId),
  ]);
  return { fields, bookings, customers, soleUsers };
}

/**
 * Apaga a arena e tudo o que é dela (espaços, reservas, mensalistas, turmas, eventos, comandas,
 * clientes, assinatura): as chaves do banco apagam em cascata. Pede o identificador da arena
 * digitado. Com `withSoleUsers`, apaga também as contas que só acessavam esta arena.
 */
export async function deleteVenue(
  venueId: string,
  confirmation: string,
  withSoleUsers: boolean,
): Promise<{ ok: true; name: string } | { ok: false; error: string }> {
  const venue = await prisma.venue.findUnique({ where: { id: venueId }, select: { id: true, name: true, slug: true } });
  if (!venue) return { ok: false, error: "Arena não encontrada" };
  if (confirmation.trim().toLowerCase() !== venue.slug) {
    return { ok: false, error: `Digite ${venue.slug} para confirmar` };
  }

  await prisma.$transaction(
    async (tx) => {
      // As contas são escolhidas antes: depois de apagar a arena elas não têm mais vínculo para achar.
      const users = withSoleUsers
        ? await tx.user.findMany({
            where: { isSystemAdmin: false, memberships: { some: { venueId }, every: { venueId } } },
            select: { id: true },
          })
        : [];
      await tx.venue.delete({ where: { id: venueId } });
      if (users.length > 0) await tx.user.deleteMany({ where: { id: { in: users.map((u) => u.id) } } });
    },
    { maxWait: 10_000, timeout: 60_000 },
  );
  return { ok: true, name: venue.name };
}
