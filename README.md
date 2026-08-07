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

## Demo

- Admin do sistema: **admin@arenaops.app** / `admin123` → `/sistema`
- Dono Bora Bola: **dono@borabola.com** / `admin123` → `/a/bora-bola/admin`
- Gerente: **gerente@borabola.com** / `admin123` (sem Campos e config)
- Login: `/entrar`

## Scripts

- `pnpm db:push` — sync schema
- `pnpm db:seed` — seed Bora Bola
- `pnpm db:setup` — push + seed
- `pnpm build` / `pnpm start`

## Produção (Vercel)

Variáveis: `DATABASE_URL` (pooled), `DIRECT_URL` (direct), `SESSION_SECRET`.  
Não defina `COOKIE_INSECURE` em produção (HTTPS).
