import { arenaOpsAppIcon } from "@/lib/arenaops-app-icon";

export const runtime = "edge";

export async function GET() {
  return arenaOpsAppIcon({ size: 512 });
}
