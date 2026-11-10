import { Prisma } from "@prisma/client";
import { prisma } from "./db";
import { coachSchema } from "./validators";
import { NEW_COACH } from "./class-billing";

export type CoachRef = { id: string; name: string; phone: string | null };

function isUniqueViolation(err: unknown) {
  return err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002";
}

/** Professor com o mesmo nome na arena, sem diferenciar maiúsculas. */
export function findCoachByName(venueId: string, name: string) {
  return prisma.coach.findFirst({
    where: { venueId, name: { equals: name, mode: "insensitive" } },
    select: { id: true, name: true, phone: true, active: true },
  });
}

/**
 * Professor escolhido no formulário da turma: nenhum (""), um já cadastrado da arena ou um novo
 * ("new", com newCoachName/newCoachPhone). Novo com nome repetido reaproveita o cadastro.
 */
export async function resolveClassCoach(
  venueId: string,
  formData: FormData,
): Promise<{ ok: true; coach: CoachRef | null } | { ok: false; error: string }> {
  const raw = formData.get("coachId");
  const choice = typeof raw === "string" ? raw : "";
  if (!choice) return { ok: true, coach: null };

  if (choice !== NEW_COACH) {
    if (choice.length > 64) return { ok: false, error: "Professor não encontrado" };
    const coach = await prisma.coach.findFirst({
      where: { id: choice, venueId, active: true },
      select: { id: true, name: true, phone: true },
    });
    return coach ? { ok: true, coach } : { ok: false, error: "Professor não encontrado" };
  }

  const parsed = coachSchema.safeParse({
    name: formData.get("newCoachName") ?? "",
    phone: formData.get("newCoachPhone") || undefined,
  });
  if (!parsed.success) return { ok: false, error: parsed.error.errors[0]?.message || "Dados do professor inválidos" };
  const phone = parsed.data.phone.trim() || null;

  const existing = await findCoachByName(venueId, parsed.data.name);
  if (existing) {
    const coach = await prisma.coach.update({
      where: { id: existing.id },
      data: { active: true, phone: existing.phone ?? phone },
      select: { id: true, name: true, phone: true },
    });
    return { ok: true, coach };
  }
  try {
    const coach = await prisma.coach.create({
      data: { venueId, name: parsed.data.name, phone },
      select: { id: true, name: true, phone: true },
    });
    return { ok: true, coach };
  } catch (err) {
    // Dois cadastros ao mesmo tempo com o mesmo nome: o índice único deixa entrar só um.
    if (!isUniqueViolation(err)) throw err;
    const again = await findCoachByName(venueId, parsed.data.name);
    if (!again) throw err;
    return { ok: true, coach: { id: again.id, name: again.name, phone: again.phone } };
  }
}
