/**
 * Descobre para qual banco os scripts locais vão apontar, para que comandos
 * destrutivos (seed, prisma db push) recusem rodar fora do banco de desenvolvimento.
 */

function loadDotEnv() {
  if (process.env.DATABASE_URL || process.env.DIRECT_URL) return;
  try {
    process.loadEnvFile(".env");
  } catch {
    // sem .env: segue com o ambiente atual
  }
}

/** Host do banco sem o sufixo do pooler (o pooler e a conexão direta do Neon são o mesmo banco). */
export function databaseHost(): string {
  loadDotEnv();
  const url = process.env.DIRECT_URL || process.env.DATABASE_URL || "";
  try {
    return new URL(url).hostname.replace("-pooler", "");
  } catch {
    return "";
  }
}

/** Banco local, ou o host declarado em DEV_DATABASE_HOST no .env. */
export function isDevDatabase(host = databaseHost()): boolean {
  if (host === "localhost" || host === "127.0.0.1") return true;
  const allowed = process.env.DEV_DATABASE_HOST?.trim().replace("-pooler", "");
  return !!allowed && host === allowed;
}
