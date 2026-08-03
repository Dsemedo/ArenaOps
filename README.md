# Marcô

Agenda do dono para society / arenas — multi-tenant, sem reserva pública.

## Stack

Next.js (App Router) · TypeScript · Prisma 5 · SQLite · Tailwind 4 · bcryptjs · zod · date-fns

## Setup

```bash
pnpm install
pnpm db:setup
pnpm dev
```

## Demo

- Arena: **Bora Bola**
- Slug: `bora-bola`
- Senha: `admin123`
- Painel: `/a/bora-bola/admin`

## Scripts

- `pnpm db:push` — sync schema
- `pnpm db:seed` — seed Bora Bola
- `pnpm db:setup` — push + seed
- `pnpm build` / `pnpm start`
