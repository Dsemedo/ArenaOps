const { execFileSync } = require("child_process");
const fs = require("fs");
const path = require("path");

const vercelBin =
  process.platform === "win32"
    ? "C:\\Users\\Douglas\\AppData\\Roaming\\npm\\vercel.cmd"
    : "vercel";

const envPath = path.join(__dirname, "..", ".env");
const raw = fs.readFileSync(envPath, "utf8");
const map = {};
for (const line of raw.split(/\r?\n/)) {
  const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
  if (!m) continue;
  let v = m[2].trim();
  if (
    (v.startsWith('"') && v.endsWith('"')) ||
    (v.startsWith("'") && v.endsWith("'"))
  ) {
    v = v.slice(1, -1);
  }
  map[m[1]] = v;
}

function addEnv(key, targets, sensitive) {
  const args = [
    "env",
    "add",
    key,
    targets,
    "--yes",
    "--force",
  ];
  if (sensitive) args.push("--sensitive");
  execFileSync(vercelBin, args, {
    input: map[key],
    stdio: ["pipe", "inherit", "inherit"],
    shell: true,
    cwd: path.join(__dirname, ".."),
  });
}

const keys = ["DATABASE_URL", "DIRECT_URL", "SESSION_SECRET"];
for (const key of keys) {
  if (!map[key]) throw new Error(`Missing ${key} in .env`);
  addEnv(key, "production,preview", true);
  addEnv(key, "development", false);
  console.log(`set ${key}`);
}
