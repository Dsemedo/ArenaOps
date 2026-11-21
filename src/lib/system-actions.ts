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
  systemUpdateUserSchema,
  venueRoleSchema,
  venueSettingsSchema,
} from "./validators";
import { isVenueModuleId } from "./modules";
import { deleteVenue } from "./venue-deletion";
import {
  SUBSCRIPTION_NOTE_MAX,
  isSubscriptionPaymentMethod,
  isSubscriptionPlan,
  isSubscriptionStatus,
  renewalPeriod,
  trialSubscriptionDefaults,
} from "./subscription";
import { formatBRL, parseBRLToCents } from "./money";
import { isISODate, nowInArenaTimeZone } from "./time";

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
  const { ensureOnboardingSchema } = await import("./onboarding-schema");
  await ensureOnboardingSchema();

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
  if (user && formData.get("confirmExisting") !== "true") {
    return {
      ok: false as const,
      needsConfirm: true as const,
      error: `Já existe uma conta com este e-mail: ${user.name}. Ela será a dona com o nome e a senha atuais — o nome e a senha digitados aqui não são usados. Para corrigir, use "Editar" em Usuários vinculados depois de criar.`,
    };
  }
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
    confirmExisting: formData.get("confirmExisting") || undefined,
  });

  if (!parsed.success) {
    return { ok: false as const, error: parsed.error.errors[0]?.message || "Dados inválidos" };
  }

  const data = parsed.data;
  const venue = await prisma.venue.findUnique({ where: { id: data.venueId } });
  if (!venue) return { ok: false as const, error: "Arena não encontrada" };

  let user = await prisma.user.findUnique({ where: { email: data.email } });
  // Conta que já existe (inclusive removida de outra arena) mantém nome e senha: o admin precisa saber disso.
  if (user && data.confirmExisting !== "true") {
    return {
      ok: false as const,
      needsConfirm: true as const,
      error: `Já existe uma conta com este e-mail: ${user.name}. Ela será vinculada com o nome e a senha atuais — o nome e a senha digitados aqui não são usados. Para corrigir, use "Editar" na lista depois de vincular.`,
    };
  }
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

/**
 * Admin do sistema corrige o nome da conta e, se informar, define uma senha nova. Senha nova derruba
 * as sessões abertas e invalida links de redefinição pendentes.
 */
export async function systemUpdateUserAction(formData: FormData) {
  await requireSystemAdmin();

  const rawPassword = formData.get("password");
  const parsed = systemUpdateUserSchema.safeParse({
    userId: formData.get("userId"),
    name: formData.get("name"),
    password: typeof rawPassword === "string" && rawPassword !== "" ? rawPassword : undefined,
  });
  if (!parsed.success) {
    return { ok: false as const, error: parsed.error.errors[0]?.message || "Dados inválidos" };
  }
  const data = parsed.data;

  const user = await prisma.user.findUnique({ where: { id: data.userId }, select: { id: true } });
  if (!user) return { ok: false as const, error: "Usuário não encontrado" };

  if (data.password) {
    const passwordHash = await bcrypt.hash(data.password, 10);
    await prisma.$transaction([
      prisma.user.update({
        where: { id: user.id },
        data: { name: data.name, passwordHash, sessionVersion: { increment: 1 } },
      }),
      prisma.passwordResetToken.deleteMany({ where: { userId: user.id, usedAt: null } }),
    ]);
  } else {
    await prisma.user.update({ where: { id: user.id }, data: { name: data.name } });
  }

  revalidatePath("/sistema", "layout");
  return { ok: true as const, passwordChanged: Boolean(data.password) };
}

export async function systemRemoveMemberAction(memberId: string) {
  await requireSystemAdmin();
  const member = await prisma.venueMember.delete({ where: { id: memberId } });
  revalidatePath(`/sistema/arenas/${member.venueId}`);
  revalidatePath("/sistema");
  return { ok: true as const };
}

/** Exclui a arena e tudo o que é dela; pede o identificador da arena digitado. */
export async function systemDeleteVenueAction(venueId: unknown, confirmation: unknown, withSoleUsers: unknown) {
  await requireSystemAdmin();
  if (typeof venueId !== "string" || !venueId || venueId.length > 64 || typeof confirmation !== "string" || confirmation.length > 64) {
    return { ok: false as const, error: "Dados inválidos" };
  }
  const result = await deleteVenue(venueId, confirmation, withSoleUsers === true);
  if (result.ok) revalidatePath("/sistema");
  return result;
}

/** Atualiza assinatura da arena (só admin do sistema; sem cobrança automática). */
export async function systemUpdateVenueSubscriptionAction(formData: FormData) {
  await requireSystemAdmin();

  const venueId = String(formData.get("venueId") || "");
  if (!venueId) return { ok: false as const, error: "Arena inválida" };

  const planRaw = String(formData.get("subscriptionPlan") || "").trim();
  const statusRaw = String(formData.get("subscriptionStatus") || "").trim();
  const endRaw = String(formData.get("currentPeriodEnd") || "").trim();
  const price = parseBRLToCents(String(formData.get("subscriptionPrice") || ""));

  if (!isSubscriptionPlan(planRaw)) {
    return { ok: false as const, error: "Plano inválido" };
  }
  if (!isSubscriptionStatus(statusRaw)) {
    return { ok: false as const, error: "Status inválido" };
  }
  if (!isISODate(endRaw)) {
    return { ok: false as const, error: "Data de vencimento inválida" };
  }
  if (price === undefined) {
    return { ok: false as const, error: "Valor inválido — use, por exemplo, 150 ou 1200" };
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
      subscriptionPriceCents: price,
    },
  });

  revalidatePath(`/sistema/arenas/${venue.id}`);
  revalidatePath("/sistema");
  return { ok: true as const };
}

/**
 * Admin registra que a arena pagou a assinatura. Pagamento completo renova o período e deixa a
 * assinatura ativa; valor menor que o combinado fica como parcial e não renova.
 */
export async function systemRegisterSubscriptionPaymentAction(formData: FormData) {
  const admin = await requireSystemAdmin();

  const venueId = String(formData.get("venueId") || "");
  const paidOn = String(formData.get("paidOn") || "").trim();
  const method = String(formData.get("method") || "");
  const note = String(formData.get("note") || "").trim();
  const amount = parseBRLToCents(String(formData.get("amount") || ""));

  if (!venueId || venueId.length > 64) return { ok: false as const, error: "Arena inválida" };
  if (!isISODate(paidOn)) return { ok: false as const, error: "Data do pagamento inválida" };
  if (paidOn > nowInArenaTimeZone().date) {
    return { ok: false as const, error: "A data do pagamento não pode ser no futuro" };
  }
  if (typeof amount !== "number") {
    return { ok: false as const, error: "Valor pago inválido — use, por exemplo, 150 ou 1200" };
  }
  if (!isSubscriptionPaymentMethod(method)) return { ok: false as const, error: "Forma de pagamento inválida" };
  if (note.length > SUBSCRIPTION_NOTE_MAX) {
    return { ok: false as const, error: `Observação com até ${SUBSCRIPTION_NOTE_MAX} caracteres` };
  }

  const venue = await prisma.venue.findUnique({
    where: { id: venueId },
    select: {
      id: true,
      subscriptionPlan: true,
      subscriptionStatus: true,
      currentPeriodEnd: true,
      subscriptionPriceCents: true,
    },
  });
  if (!venue) return { ok: false as const, error: "Arena não encontrada" };
  const plan = venue.subscriptionPlan;
  if (!isSubscriptionPlan(plan)) {
    return { ok: false as const, error: "Defina o plano da arena antes de registrar pagamento" };
  }
  const price = venue.subscriptionPriceCents;
  if (!price) {
    return { ok: false as const, error: "Defina o valor da assinatura antes de registrar pagamento" };
  }

  const partial = amount < price;
  if (partial && formData.get("confirmPartial") !== "true") {
    return {
      ok: false as const,
      needsConfirm: true as const,
      error: `Valor menor que o combinado (${formatBRL(price)}). Se confirmar, fica como pagamento parcial e a assinatura não renova.`,
    };
  }

  const period = renewalPeriod({ currentPeriodEnd: venue.currentPeriodEnd, plan, paidOn });

  const saved = await prisma.$transaction(async (tx) => {
    if (!partial) {
      // Trava otimista: dois cliques não renovam duas vezes.
      const moved = await tx.venue.updateMany({
        where: {
          id: venue.id,
          currentPeriodEnd: venue.currentPeriodEnd,
          subscriptionStatus: venue.subscriptionStatus,
        },
        data: { currentPeriodEnd: period.periodEnd, subscriptionStatus: "active" },
      });
      if (moved.count === 0) return false;
    }
    await tx.subscriptionPayment.create({
      data: {
        venueId: venue.id,
        paidOn,
        amountCents: amount,
        method,
        plan,
        periodStart: period.periodStart,
        periodEnd: partial ? period.periodStart : period.periodEnd,
        partial,
        note: note || null,
        previousPeriodEnd: venue.currentPeriodEnd,
        previousStatus: venue.subscriptionStatus,
        createdById: admin.id,
      },
    });
    return true;
  });
  if (!saved) {
    return { ok: false as const, error: "A assinatura mudou enquanto você registrava. Atualize a página." };
  }

  revalidatePath(`/sistema/arenas/${venue.id}`);
  revalidatePath("/sistema");
  return { ok: true as const, partial, periodEnd: partial ? venue.currentPeriodEnd : period.periodEnd };
}

/** Desfaz o último pagamento da arena (fica no histórico como desfeito) e volta o vencimento. */
export async function systemVoidSubscriptionPaymentAction(paymentId: unknown) {
  await requireSystemAdmin();

  if (typeof paymentId !== "string" || !paymentId || paymentId.length > 64) {
    return { ok: false as const, error: "Pagamento não encontrado" };
  }
  const payment = await prisma.subscriptionPayment.findUnique({ where: { id: paymentId } });
  if (!payment || payment.voidedAt) return { ok: false as const, error: "Pagamento não encontrado" };

  const latest = await prisma.subscriptionPayment.findFirst({
    where: { venueId: payment.venueId, voidedAt: null },
    orderBy: { createdAt: "desc" },
    select: { id: true },
  });
  if (latest?.id !== payment.id) {
    return { ok: false as const, error: "Só dá para desfazer o último pagamento da arena" };
  }

  const restored = await prisma.$transaction(async (tx) => {
    await tx.subscriptionPayment.update({ where: { id: payment.id }, data: { voidedAt: new Date() } });
    if (payment.partial) return true;
    // Se o vencimento foi editado à mão depois do pagamento, não mexe nele.
    const back = await tx.venue.updateMany({
      where: { id: payment.venueId, currentPeriodEnd: payment.periodEnd },
      data: { currentPeriodEnd: payment.previousPeriodEnd, subscriptionStatus: payment.previousStatus },
    });
    return back.count > 0;
  });

  revalidatePath(`/sistema/arenas/${payment.venueId}`);
  revalidatePath("/sistema");
  return {
    ok: true as const,
    notice: restored ? undefined : "Pagamento desfeito. O vencimento foi editado à mão e não mudou.",
  };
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
