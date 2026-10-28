"use server";

import { createHash, randomBytes } from "crypto";
import bcrypt from "bcryptjs";
import { headers } from "next/headers";
import { prisma } from "./db";
import { appBaseUrl, passwordResetEmail, sendEmail } from "./email";
import { clientIp, passwordResetThrottleKeys, registerLoginAttempt } from "./login-throttle";
import { PRODUCTION_APP_URL } from "./site";
import { forgotPasswordSchema, resetPasswordSchema } from "./validators";

const TOKEN_TTL_MS = 60 * 60 * 1000;
const GENERIC_OK =
  "Se existir uma conta com esse e-mail, enviamos um link para redefinir a senha.";

function hashToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

export async function requestPasswordResetAction(formData: FormData) {
  const parsed = forgotPasswordSchema.safeParse({
    email: String(formData.get("email") || "")
      .trim()
      .toLowerCase(),
  });

  if (!parsed.success) {
    return { ok: false as const, error: parsed.error.errors[0]?.message || "E-mail inválido" };
  }

  const email = parsed.data.email;
  // Antes de buscar o usuário: a resposta de bloqueio não pode revelar se o e-mail existe.
  const attempt = await registerLoginAttempt(passwordResetThrottleKeys(email, clientIp(await headers())));
  if (attempt.throttled) {
    return { ok: false as const, error: "Muitos pedidos. Aguarde alguns minutos e tente de novo." };
  }

  const user = await prisma.user.findUnique({ where: { email } });

  // Always return the same message (don't reveal whether the email exists).
  if (!user) {
    return { ok: true as const, message: GENERIC_OK };
  }

  const token = randomBytes(32).toString("hex");
  const tokenHash = hashToken(token);
  const expiresAt = new Date(Date.now() + TOKEN_TTL_MS);

  await prisma.passwordResetToken.deleteMany({
    where: { userId: user.id, usedAt: null },
  });

  await prisma.passwordResetToken.create({
    data: { userId: user.id, tokenHash, expiresAt },
  });

  const resetUrl = `${appBaseUrl()}/redefinir-senha?token=${token}`;
  const mail = passwordResetEmail(user.name, resetUrl);
  const sent = await sendEmail({ to: user.email, ...mail });

  if (!sent.ok) {
    return { ok: false as const, error: sent.error };
  }

  return { ok: true as const, message: GENERIC_OK };
}

export async function resetPasswordAction(formData: FormData) {
  const parsed = resetPasswordSchema.safeParse({
    token: formData.get("token"),
    newPassword: formData.get("newPassword"),
    confirmPassword: formData.get("confirmPassword"),
  });

  if (!parsed.success) {
    return { ok: false as const, error: parsed.error.errors[0]?.message || "Dados inválidos" };
  }

  const { token, newPassword } = parsed.data;
  const tokenHash = hashToken(token);
  const record = await prisma.passwordResetToken.findUnique({
    where: { tokenHash },
  });

  if (!record || record.usedAt || record.expiresAt.getTime() < Date.now()) {
    return {
      ok: false as const,
      error: "Este link expirou ou já foi usado. Peça um novo em Esqueci a senha.",
    };
  }

  const passwordHash = await bcrypt.hash(newPassword, 10);

  await prisma.$transaction([
    prisma.user.update({
      where: { id: record.userId },
      data: { passwordHash, sessionVersion: { increment: 1 } },
    }),
    prisma.passwordResetToken.update({
      where: { id: record.id },
      data: { usedAt: new Date() },
    }),
    prisma.passwordResetToken.deleteMany({
      where: { userId: record.userId, usedAt: null, id: { not: record.id } },
    }),
  ]);

  return { ok: true as const };
}
