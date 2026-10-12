"use server";

import { headers } from "next/headers";
import { prisma } from "./db";
import { getCurrentUser } from "./auth";
import { nowInArenaTimeZone } from "./time";

function deviceFromUserAgent(ua: string): "ios" | "android" | "desktop" {
  if (/iPhone|iPad|iPod/i.test(ua)) return "ios";
  if (/Android/i.test(ua)) return "android";
  return "desktop";
}

/** Registra no máximo uma linha por usuário/dia/modo/aparelho. */
export async function recordAppUsageAction(mode: unknown): Promise<void> {
  if (mode !== "app" && mode !== "browser") return;

  const user = await getCurrentUser();
  // Admin do sistema fica de fora para não poluir a métrica dos clientes.
  if (!user || user.isSystemAdmin) return;

  const ua = (await headers()).get("user-agent") ?? "";
  await prisma.appUsageDay.createMany({
    data: [
      {
        userId: user.id,
        day: nowInArenaTimeZone().date,
        mode,
        device: deviceFromUserAgent(ua),
      },
    ],
    skipDuplicates: true,
  });
}
