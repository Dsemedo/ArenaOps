/** Limite do envio; o navegador reduz fotos maiores antes de mandar (ações aceitam até 1 MB). */
export const LOGO_MAX_UPLOAD_BYTES = 900 * 1024;

export function venueLogoUrl(slug: string, updatedAt: Date, kind: "webp" | "jpg" = "webp") {
  return `/a/${slug}/logo.${kind}?v=${updatedAt.getTime()}`;
}
