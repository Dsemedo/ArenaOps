# ArenaOps

Operação da arena para society — multi-tenant, sem reserva pública. Usuários por arena (dono / gerente) e admin do sistema.

## Stack

Next.js (App Router) · TypeScript · Prisma 5 · PostgreSQL (Neon) · Tailwind 4 · bcryptjs · zod · date-fns

## Setup local

1. Copie `.env.example` → `.env` e preencha `DATABASE_URL`, `DIRECT_URL` e `SESSION_SECRET`.
2. Para HTTP local, descomente `COOKIE_INSECURE="1"`.
3. Instale e suba o banco:

```bash
pnpm install
pnpm db:setup
pnpm dev
```

Login em `/entrar`.

## Scripts

- `pnpm db:push` — sync schema
- `pnpm db:seed` — seed de dados locais
- `pnpm db:setup` — push + seed
- `pnpm build` / `pnpm start`

## Produção (Vercel)

App: **https://www.arenaops.com.br** (o antigo `arenaops-projects.vercel.app` redireciona para cá)

Variáveis: `DATABASE_URL` (pooled), `DIRECT_URL` (direct), `SESSION_SECRET`, `APP_URL` (ex.: `https://www.arenaops.com.br`), `RESEND_API_KEY`, `EMAIL_FROM`, `NEXT_PUBLIC_FOUNDER_WHATSAPP`.  
Não defina `COOKIE_INSECURE` em produção (HTTPS).
