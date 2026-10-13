import sharp from "sharp";
import { prisma } from "./db";
import { pickBrandColor } from "./brand-color";

const LOGO_MAX_SIDE = 512;
export const MAX_INPUT_PIXELS = 50_000_000;

type LogoFormat = "jpeg" | "png" | "webp";

/** Identifica pelo conteúdo, nunca pela extensão ou pelo tipo informado pelo navegador. */
export function sniffFormat(buf: Buffer): LogoFormat | null {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "jpeg";
  if (
    buf.length >= 8 &&
    buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  ) {
    return "png";
  }
  if (
    buf.length >= 12 &&
    buf.toString("ascii", 0, 4) === "RIFF" &&
    buf.toString("ascii", 8, 12) === "WEBP"
  ) {
    return "webp";
  }
  return null;
}

/**
 * Regrava a imagem (sem metadados nem conteúdo extra) em até 512px.
 * Retorna null se não for JPG/PNG/WebP válido.
 */
export async function processVenueLogo(input: Buffer): Promise<{ webp: Buffer; jpeg: Buffer } | null> {
  const format = sniffFormat(input);
  if (!format) return null;

  try {
    const meta = await sharp(input, { limitInputPixels: MAX_INPUT_PIXELS }).metadata();
    if (meta.format !== format || !meta.width || !meta.height) return null;

    const base = sharp(input, { limitInputPixels: MAX_INPUT_PIXELS })
      .rotate()
      .resize(LOGO_MAX_SIDE, LOGO_MAX_SIDE, { fit: "inside", withoutEnlargement: true });

    const [webp, jpeg] = await Promise.all([
      base.clone().webp({ quality: 85 }).toBuffer(),
      base.clone().flatten({ background: "#ffffff" }).jpeg({ quality: 85 }).toBuffer(),
    ]);
    return { webp, jpeg };
  } catch {
    return null;
  }
}

/** Sugere a cor da arena a partir do logo já processado. */
export async function suggestColorFromLogo(webp: Buffer): Promise<string | null> {
  try {
    const { data, info } = await sharp(webp, { limitInputPixels: MAX_INPUT_PIXELS })
      .resize(64, 64, { fit: "inside" })
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    return pickBrandColor(data, info.channels);
  } catch {
    return null;
  }
}

const SLUG_RE = /^[a-z0-9-]{1,64}$/;

export async function serveVenueLogo(slug: string, kind: "webp" | "jpg") {
  if (!SLUG_RE.test(slug)) return new Response(null, { status: 404 });

  const logo = await prisma.venueLogo.findFirst({
    where: { venue: { slug } },
    select: { webp: kind === "webp", jpeg: kind === "jpg" },
  });
  const data = kind === "webp" ? logo?.webp : logo?.jpeg;
  if (!data) return new Response(null, { status: 404 });

  return new Response(new Uint8Array(data), {
    headers: {
      "Content-Type": kind === "webp" ? "image/webp" : "image/jpeg",
      "Cache-Control": "public, max-age=86400",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'",
    },
  });
}
