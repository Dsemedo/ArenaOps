import { databaseHost, isDevDatabase } from "./db-target";

const host = databaseHost();
if (!isDevDatabase(host)) {
  console.error(`Recusado: ${host || "banco desconhecido"} não é o banco de desenvolvimento.`);
  console.error("Este comando pode apagar dados. Ele só roda no banco local ou no host definido em DEV_DATABASE_HOST.");
  process.exit(1);
}
console.log(`Banco de desenvolvimento: ${host}`);
