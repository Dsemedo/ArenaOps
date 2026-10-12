const LOCAL_ORIGIN = "http://local.invalid";

/**
 * Só aceita caminhos internos ("/a/x/admin"). Barra invertida e caracteres de controle
 * são recusados porque o navegador transforma "/\host" e "/\t/host" em "//host".
 */
export function safeRedirectPath(value: unknown): string | null {
  if (typeof value !== "string" || value.length === 0 || value.length > 512) return null;
  if (!value.startsWith("/") || value.startsWith("//")) return null;
  if (/[\\\u0000-\u001f\u007f]/.test(value)) return null;
  try {
    const url = new URL(value, LOCAL_ORIGIN);
    if (url.origin !== LOCAL_ORIGIN) return null;
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return null;
  }
}
