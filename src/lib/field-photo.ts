/** Limite do envio; o navegador reduz a foto antes de mandar (ações aceitam até 1 MB). */
export const FIELD_PHOTO_MAX_UPLOAD_BYTES = 900 * 1024;

export const FIELD_DESCRIPTION_MAX = 300;

export function fieldPhotoUrl(slug: string, fieldId: string, updatedAt: Date) {
  return `/a/${slug}/campos/${fieldId}/foto.webp?v=${updatedAt.getTime()}`;
}
