import { serveFieldPhoto } from "@/lib/field-photo-server";

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ slug: string; fieldId: string }> },
) {
  const { slug, fieldId } = await params;
  return serveFieldPhoto(slug, fieldId);
}
