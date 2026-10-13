import sharp from "sharp";
import { prisma } from "./db";
import { MAX_INPUT_PIXELS, sniffFormat } from "./venue-logo-server";

const PHOTO_MAX_SIDE = 1280;

/**
 * Regrava a foto (sem metadados, inclusive localização) em até 1280px.
 * Retorna null se não for JPG/PNG/WebP válido.
 */
export async function processFieldPhoto(input: Buffer): Promise<Buffer | null> {
  const format = sniffFormat(input);
  if (!format) return null;

  try {
    const meta = await sharp(input, { limitInputPixels: MAX_INPUT_PIXELS }).metadata();
    if (meta.format !== format || !meta.width || !meta.height) return null;

    return await sharp(input, { limitInputPixels: MAX_INPUT_PIXELS })
      .rotate()
      .resize(PHOTO_MAX_SIDE, PHOTO_MAX_SIDE, { fit: "inside", withoutEnlargement: true })
      .flatten({ background: "#ffffff" })
      .webp({ quality: 80 })
      .toBuffer();
  } catch {
    return null;
  }
}

const SLUG_RE = /^[a-z0-9-]{1,64}$/;
const FIELD_ID_RE = /^[a-z0-9]{1,40}$/;

export async function serveFieldPhoto(slug: string, fieldId: string) {
  if (!SLUG_RE.test(slug) || !FIELD_ID_RE.test(fieldId)) return new Response(null, { status: 404 });

  const photo = await prisma.fieldPhoto.findFirst({
    where: { fieldId, field: { venue: { slug } } },
    select: { webp: true },
  });
  if (!photo) return new Response(null, { status: 404 });

  return new Response(new Uint8Array(photo.webp), {
    headers: {
      "Content-Type": "image/webp",
      "Cache-Control": "public, max-age=86400",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'",
    },
  });
}
