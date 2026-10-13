import { serveVenueLogo } from "@/lib/venue-logo-server";

export async function GET(_req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  return serveVenueLogo(slug, "webp");
}
