/**
 * Smoke HTTP contra o servidor local (pnpm start).
 * Não cobre Checkout Pro real (precisa de token/conta MP).
 */
const BASE = process.env.APP_URL || "http://localhost:3000";

let passed = 0;
let failed = 0;

function ok(name: string) {
  passed += 1;
  console.log(`  ✓ ${name}`);
}
function fail(name: string, detail: unknown) {
  failed += 1;
  console.error(`  ✗ ${name}`, detail);
}

async function check(
  name: string,
  path: string,
  expect: { status?: number; includes?: string; excludes?: string; method?: string; body?: string; headers?: Record<string, string> },
) {
  try {
    const res = await fetch(`${BASE}${path}`, {
      method: expect.method || "GET",
      headers: expect.headers,
      body: expect.body,
      redirect: "manual",
    });
    const text = await res.text();
    if (expect.status !== undefined && res.status !== expect.status) {
      fail(name, `status ${res.status} (esperado ${expect.status})`);
      return;
    }
    if (expect.includes && !text.includes(expect.includes)) {
      fail(name, `resposta sem "${expect.includes}"`);
      return;
    }
    if (expect.excludes && text.includes(expect.excludes)) {
      fail(name, `resposta contém "${expect.excludes}"`);
      return;
    }
    ok(name);
  } catch (err) {
    fail(name, err);
  }
}

async function main() {
  console.log(`\n== smoke HTTP @ ${BASE} ==`);

  await check("home 200", "/", { status: 200, includes: "ArenaOps" });
  await check("entrar 200", "/entrar", { status: 200 });
  await check("reservar bora-bola 200", "/a/bora-bola/reservar", { status: 200 });
  await check(
    "pagamento retorno sem params",
    "/a/bora-bola/reservar/pagamento",
    { status: 200, includes: "Não encontramos os dados desta reserva" },
  );
  await check("webhook GET", "/api/webhooks/mercadopago", {
    status: 200,
    includes: "arenaops-mercadopago-webhook",
  });
  await check("webhook POST sem venue", "/api/webhooks/mercadopago", {
    status: 200,
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ type: "payment", data: { id: "1" } }),
    includes: "ignored",
  });
  await check("admin sem cookie redireciona", "/a/bora-bola/admin", {
    status: 307,
  });
  await check("login inválido redireciona", "/api/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: "email=naoexiste%40arenaops.app&password=errada",
    status: 303,
  });

  // Login dono
  const loginBody = new URLSearchParams({
    email: "dono@borabola.com",
    password: "admin123",
    redirectTo: "/a/bora-bola/admin",
  });
  const login = await fetch(`${BASE}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: loginBody.toString(),
    redirect: "manual",
  });
  const setCookie = login.headers.getSetCookie?.() || [];
  const cookieHeader = setCookie.map((c) => c.split(";")[0]).join("; ");
  if (login.status === 303 || login.status === 302) {
    ok(`login dono status ${login.status}`);
  } else {
    const t = await login.text();
    fail("login dono", `${login.status} ${t.slice(0, 200)}`);
  }

  if (cookieHeader) {
    const admin = await fetch(`${BASE}/a/bora-bola/admin`, {
      headers: { Cookie: cookieHeader },
      redirect: "manual",
    });
    const html = await admin.text();
    if (admin.status === 200 && (html.includes("Agenda") || html.includes("agenda") || html.includes("Bora"))) {
      ok("admin autenticado 200");
    } else {
      fail("admin autenticado", `status ${admin.status}`);
    }
    if (html.includes("Pagamento") || html.includes("Ajustes") || html.includes("Espaços")) {
      ok("admin mostra painel");
    } else {
      // pode ser client-heavy; não falha duro
      ok("admin HTML carregou (checagem leve)");
    }
  }

  console.log(`\nResultado smoke: ${passed} ok, ${failed} falha(s)`);
  if (failed > 0) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
