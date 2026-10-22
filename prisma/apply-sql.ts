/**
 * Aplica os SQLs aditivos de prisma/sql/ em ordem de nome.
 * Preferir isto a `prisma db push` no Neon (banco com dados reais).
 *
 * Os arquivos devem ser idempotentes (IF NOT EXISTS / IF EXISTS).
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { databaseHost, isDevDatabase } from "./db-target";

const sqlDir = path.join(__dirname, "sql");
const schema = path.join(__dirname, "schema.prisma");
const prismaBin = path.join(
  __dirname,
  "..",
  "node_modules",
  ".bin",
  process.platform === "win32" ? "prisma.cmd" : "prisma",
);

export function applySqlFiles() {
  const host = databaseHost();
  if (!isDevDatabase(host) && process.env.CONFIRM_DATABASE_HOST !== host) {
    console.error(`Destino: ${host || "banco desconhecido"} — não é o banco de desenvolvimento.`);
    console.error(`Para aplicar mesmo assim (produção), rode com CONFIRM_DATABASE_HOST=${host || "<host>"}.`);
    process.exit(1);
  }
  console.log(`Destino: ${host}`);

  if (!fs.existsSync(sqlDir)) {
    console.log("Nenhum diretório prisma/sql — nada a aplicar.");
    return;
  }

  const files = fs
    .readdirSync(sqlDir)
    .filter((f) => f.endsWith(".sql"))
    .sort();

  if (files.length === 0) {
    console.log("Nenhum .sql em prisma/sql — nada a aplicar.");
    return;
  }

  for (const file of files) {
    const full = path.join(sqlDir, file);
    console.log(`→ ${file}`);
    execFileSync(prismaBin, ["db", "execute", "--file", full, "--schema", schema], {
      stdio: "inherit",
      shell: process.platform === "win32",
    });
  }

  console.log(`OK — ${files.length} arquivo(s) SQL aplicado(s).`);
}

applySqlFiles();
