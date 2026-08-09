import { arenaOpsAppIcon } from "@/lib/arenaops-app-icon";

export const runtime = "edge";

/** Versão com safe-zone maior — Android corta as bordas no ícone adaptativo. */
export async function GET() {
  return arenaOpsAppIcon({ size: 512, maskable: true });
}
