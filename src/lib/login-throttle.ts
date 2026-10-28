import { createHash } from "crypto";
import { prisma } from "./db";

const WINDOW_MS = 15 * 60 * 1000;
const MAX_PER_EMAIL = 5;
const MAX_PER_IP = 20;
const RETENTION_MS = 24 * 60 * 60 * 1000;

export type LoginThrottleKeys = { email: string; ip: string | null };

/** Na Vercel esses headers são definidos pela plataforma; fora dela podem ser forjados. */
export function clientIp(headers: Headers): string | null {
  const real = headers.get("x-real-ip")?.trim();
  if (real) return real.slice(0, 64);
  const forwarded = headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded ? forwarded.slice(0, 64) : null;
}

export function loginThrottleKeys(email: string, ip: string | null): LoginThrottleKeys {
  return {
    email: `email:${createHash("sha256").update(email).digest("hex")}`,
    ip: ip ? `ip:${ip}` : null,
  };
}

/** Pedidos de "esqueci a senha": mesma janela e limites do login, com contagem separada. */
export function passwordResetThrottleKeys(email: string, ip: string | null): LoginThrottleKeys {
  const keys = loginThrottleKeys(email, ip);
  return { email: `reset-${keys.email}`, ip: keys.ip ? `reset-${keys.ip}` : null };
}

/**
 * Registra a tentativa antes de conferir a senha e só então conta: assim requisições
 * simultâneas não passam todas pela checagem antes de alguma ser gravada.
 */
export async function registerLoginAttempt(keys: LoginThrottleKeys) {
  const since = new Date(Date.now() - WINDOW_MS);
  const ids: string[] = [];

  const byEmail = await prisma.loginAttempt.create({ data: { key: keys.email }, select: { id: true } });
  ids.push(byEmail.id);
  if (keys.ip) {
    const byIp = await prisma.loginAttempt.create({ data: { key: keys.ip }, select: { id: true } });
    ids.push(byIp.id);
  }

  const [emailCount, ipCount] = await Promise.all([
    prisma.loginAttempt.count({ where: { key: keys.email, createdAt: { gte: since } } }),
    keys.ip
      ? prisma.loginAttempt.count({ where: { key: keys.ip, createdAt: { gte: since } } })
      : Promise.resolve(0),
  ]);

  const throttled = emailCount > MAX_PER_EMAIL || ipCount > MAX_PER_IP;
  await prisma.loginAttempt.deleteMany({
    where: throttled
      ? { OR: [{ id: { in: ids } }, { createdAt: { lt: new Date(Date.now() - RETENTION_MS) } }] }
      : { createdAt: { lt: new Date(Date.now() - RETENTION_MS) } },
  });

  return { ids, throttled };
}

/** Conta uma ação por chave na mesma janela do login (ex.: reservas pelo link por IP). */
export async function registerThrottledAction(key: string, max: number) {
  const since = new Date(Date.now() - WINDOW_MS);
  const { id } = await prisma.loginAttempt.create({ data: { key }, select: { id: true } });
  const count = await prisma.loginAttempt.count({ where: { key, createdAt: { gte: since } } });
  if (count > max) {
    await prisma.loginAttempt.delete({ where: { id } });
    return { throttled: true };
  }
  return { throttled: false };
}

/** Login certo: zera as falhas daquele e-mail e descarta a própria tentativa do IP. */
export async function clearLoginAttempts(keys: LoginThrottleKeys, attemptIds: string[]) {
  await prisma.loginAttempt.deleteMany({
    where: { OR: [{ key: keys.email }, { id: { in: attemptIds } }] },
  });
}
