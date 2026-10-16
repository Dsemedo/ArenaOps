"use server";

import { revalidatePath } from "next/cache";
import bcrypt from "bcryptjs";
import { prisma } from "./db";
import { requireSystemAdmin } from "./auth";
import {
  createUserSchema,
  linkMemberSchema,
  slugify,
  systemCreateVenueSchema,
  venueRoleSchema,
  venueSettingsSchema,
} from "./validators";
import { isVenueModuleId } from "./modules";
import {
  isSubscriptionPlan,
  isSubscriptionStatus,
  trialSubscriptionDefaults,
} from "./subscription";
import { isISODate } from "./time";

export async function systemCreateUserAction(formData: FormData) {
  await requireSystemAdmin();

  const parsed = createUserSchema.safeParse({
    name: formData.get("name"),
    email: String(formData.get("email") || "")
      .trim()
      .toLowerCase(),
    password: formData.get("password"),
    isSystemAdmin: formData.get("isSystemAdmin") === "on",
  });

  if (!parsed.success) {
    return { ok: false as const, error: parsed.error.errors[0]?.message || "Dados inválidos" };
  }

  const data = parsed.data;
  const exists = await prisma.user.findUnique({ where: { email: data.email } });
  if (exists) return { ok: false as const, error: "E-mail já cadastrado" };

  await prisma.user.create({
    data: {
      name: data.name,
      email: data.email,
      passwordHash: await bcrypt.hash(data.password, 10),
      isSystemAdmin: data.isSystemAdmin,
    },
  });

  revalidatePath("/sistema");
  return { ok: true as const };
}

export async function systemCreateVenueAction(formData: FormData) {
  await requireSystemAdmin();

  const passwordRaw = String(formData.get("ownerPassword") || "");
  const parsed = systemCreateVenueSchema.safeParse({
    name: formData.get("name"),
    slug: formData.get("slug") || slugify(String(formData.get("name") || "")),
    fieldsCount: formData.get("fieldsCount") || "2",
    openHour: formData.get("openHour") || "8",
    closeHour: formData.get("closeHour") || "23",
    phone: formData.get("phone") || undefined,
    address: formData.get("address") || undefined,
    ownerName: formData.get("ownerName"),
    ownerEmail: String(formData.get("ownerEmail") || "")
      .trim()
      .toLowerCase(),
    ownerPassword: passwordRaw || undefined,
  });

  if (!parsed.success) {
    return { ok: false as const, error: parsed.error.errors[0]?.message || "Dados inválidos" };
  }

  const data = parsed.data;
  if (data.closeHour <= data.openHour) {
    return { ok: false as const, error: "Fechamento deve ser após abertura" };
  }

  const slugTaken = await prisma.venue.findUnique({ where: { slug: data.slug } });
  if (slugTaken) return { ok: false as const, error: "Slug já em uso" };

  let user = await prisma.user.findUnique({ where: { email: data.ownerEmail } });
  if (!user) {
    if (!data.ownerPassword || data.ownerPassword.length < 6) {
      return {
        ok: false as const,
        error: "Conta nova: informe senha do dono com pelo menos 6 caracteres",
      };
    }
    user = await prisma.user.create({
      data: {
        name: data.ownerName,
        email: data.ownerEmail,
        passwordHash: await bcrypt.hash(data.ownerPassword, 10),
      },
    });
  }

  const fields = Array.from({ length: data.fieldsCount }, (_, i) => ({
    name: data.fieldsCount === 1 ? "Campo 1" : `Campo ${i + 1}`,
    sortOrder: i,
  }));

  const trial = trialSubscriptionDefaults();
  const venue = await prisma.venue.create({
    data: {
      name: data.name,
      slug: data.slug,
      phone: data.phone || null,
      address: data.address || null,
      openHour: data.openHour,
      closeHour: data.closeHour,
      subscriptionPlan: trial.subscriptionPlan,
      subscriptionStatus: trial.subscriptionStatus,
      currentPeriodEnd: trial.currentPeriodEnd,
      fields: { create: fields },
      members: {
        create: {
          userId: user.id,
          role: "owner",
        },
      },
    },
  });

  revalidatePath("/sistema");
  revalidatePath(`/sistema/arenas/${venue.id}`);
  return { ok: true as const, id: venue.id, slug: venue.slug };
}

export async function systemUpdateVenueAction(venueId: string, formData: FormData) {
  await requireSystemAdmin();

  const parsed = venueSettingsSchema.safeParse({
    name: formData.get("name"),
    phone: formData.get("phone") || undefined,
    address: formData.get("address") || undefined,
    openHour: formData.get("openHour"),
    closeHour: formData.get("closeHour"),
  });

  if (!parsed.success) {
    return { ok: false as const, error: parsed.error.errors[0]?.message || "Dados inválidos" };
  }

  const data = parsed.data;
  if (data.closeHour <= data.openHour) {
    return { ok: false as const, error: "Fechamento deve ser após abertura" };
  }

  await prisma.venue.update({
    where: { id: venueId },
    data: {
      name: data.name,
      phone: data.phone || null,
      address: data.address || null,
      openHour: data.openHour,
      closeHour: data.closeHour,
    },
  });

  revalidatePath("/sistema");
  revalidatePath(`/sistema/arenas/${venueId}`);
  return { ok: true as const };
}

export async function systemLinkMemberAction(formData: FormData) {
  await requireSystemAdmin();

  const parsed = linkMemberSchema.safeParse({
    venueId: formData.get("venueId"),
    email: String(formData.get("email") || "")
      .trim()
      .toLowerCase(),
    name: formData.get("name") || undefined,
    password: formData.get("password") || undefined,
    role: formData.get("role"),
  });

  if (!parsed.success) {
    return { ok: false as const, error: parsed.error.errors[0]?.message || "Dados inválidos" };
  }

  const data = parsed.data;
  const venue = await prisma.venue.findUnique({ where: { id: data.venueId } });
  if (!venue) return { ok: false as const, error: "Arena não encontrada" };

  let user = await prisma.user.findUnique({ where: { email: data.email } });
  if (!user) {
    if (!data.name || !data.password) {
      return {
        ok: false as const,
        error: "Usuário novo: informe nome e senha para criar a conta",
      };
    }
    user = await prisma.user.create({
      data: {
        name: data.name,
        email: data.email,
        passwordHash: await bcrypt.hash(data.password, 10),
      },
    });
  }

  const existing = await prisma.venueMember.findUnique({
    where: { userId_venueId: { userId: user.id, venueId: venue.id } },
  });
  if (existing) {
    await prisma.venueMember.update({
      where: { id: existing.id },
      data: { role: data.role },
    });
  } else {
    await prisma.venueMember.create({
      data: {
        userId: user.id,
        venueId: venue.id,
        role: data.role,
      },
    });
  }

  revalidatePath(`/sistema/arenas/${venue.id}`);
  revalidatePath("/sistema");
  return { ok: true as const };
}

export async function systemUpdateMemberRoleAction(memberId: string, role: string) {
  await requireSystemAdmin();
  const parsed = venueRoleSchema.safeParse(role);
  if (!parsed.success) return { ok: false as const, error: "Papel inválido" };

  const member = await prisma.venueMember.update({
    where: { id: memberId },
    data: { role: parsed.data },
  });

  revalidatePath(`/sistema/arenas/${member.venueId}`);
  revalidatePath("/sistema");
  return { ok: true as const };
}

export async function systemRemoveMemberAction(memberId: string) {
  await requireSystemAdmin();
  const member = await prisma.venueMember.delete({ where: { id: memberId } });
  revalidatePath(`/sistema/arenas/${member.venueId}`);
  revalidatePath("/sistema");
  return { ok: true as const };
}

/** Atualiza assinatura da arena (só admin do sistema; sem cobrança automática). */
export async function systemUpdateVenueSubscriptionAction(formData: FormData) {
  await requireSystemAdmin();

  const venueId = String(formData.get("venueId") || "");
  if (!venueId) return { ok: false as const, error: "Arena inválida" };

  const planRaw = String(formData.get("subscriptionPlan") || "").trim();
  const statusRaw = String(formData.get("subscriptionStatus") || "").trim();
  const endRaw = String(formData.get("currentPeriodEnd") || "").trim();

  if (!isSubscriptionPlan(planRaw)) {
    return { ok: false as const, error: "Plano inválido" };
  }
  if (!isSubscriptionStatus(statusRaw)) {
    return { ok: false as const, error: "Status inválido" };
  }
  if (!isISODate(endRaw)) {
    return { ok: false as const, error: "Data de vencimento inválida" };
  }

  const venue = await prisma.venue.findUnique({
    where: { id: venueId },
    select: { id: true },
  });
  if (!venue) return { ok: false as const, error: "Arena não encontrada" };

  await prisma.venue.update({
    where: { id: venue.id },
    data: {
      subscriptionPlan: planRaw,
      subscriptionStatus: statusRaw,
      currentPeriodEnd: endRaw,
    },
  });

  revalidatePath(`/sistema/arenas/${venue.id}`);
  revalidatePath("/sistema");
  return { ok: true as const };
}

/** Liga ou desliga um módulo da arena (só admin do sistema). */
export async function systemSetVenueModuleAction(
  venueId: string,
  moduleId: unknown,
  enabled: unknown,
) {
  await requireSystemAdmin();
  if (!isVenueModuleId(moduleId)) {
    return { ok: false as const, error: "Módulo inválido" };
  }
  if (typeof enabled !== "boolean") {
    return { ok: false as const, error: "Valor inválido" };
  }

  const venue = await prisma.venue.findUnique({
    where: { id: venueId },
    select: { id: true, slug: true },
  });
  if (!venue) return { ok: false as const, error: "Arena não encontrada" };

  await prisma.venueModule.upsert({
    where: { venueId_moduleId: { venueId: venue.id, moduleId } },
    create: { venueId: venue.id, moduleId, enabled },
    update: { enabled },
  });

  revalidatePath(`/sistema/arenas/${venue.id}`);
  revalidatePath(`/a/${venue.slug}/admin`);
  return { ok: true as const };
}
