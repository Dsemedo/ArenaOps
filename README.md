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

- `pnpm db:push` — aplica `prisma/sql/*.sql` (aditivo) + `prisma generate`. **Use este no Neon.**
- `pnpm db:apply` — só os SQLs aditivos
- `pnpm db:schema-push` — `prisma db push` cru (banco vazio ou diagnóstico; pode pedir drop de colunas)
- `pnpm db:seed` — seed de dados locais
- `pnpm db:setup` — `prisma db push` + seed (banco local do zero)
- `pnpm build` / `pnpm start`

No Neon (dados reais): atualize `schema.prisma` **e** um `.sql` idempotente em `prisma/sql/`, depois `pnpm db:push`. Não use `--accept-data-loss`.

### Onboarding (fundador / dono / gerente)

- **Fundador:** ao criar uma arena em `/sistema`, o formulário é em 2 passos; na página da arena aparece o checklist de handoff (WhatsApp + conferir painel).
- **Dono / gerente:** no primeiro acesso ao painel, um passo a passo aparece até concluir (`VenueMember.onboardedAt`).
- SQL: `prisma/sql/20261121_onboarding.sql` (aplicado com `pnpm db:push`). Vínculos e arenas antigos são marcados como já onboardados; só os novos entram no fluxo.

## Produção (Vercel)

App: **https://www.arenaops.com.br** (o antigo `arenaops-projects.vercel.app` redireciona para cá)

Variáveis: `DATABASE_URL` (pooled), `DIRECT_URL` (direct), `SESSION_SECRET`, `APP_URL` (ex.: `https://www.arenaops.com.br`), `NEXT_PUBLIC_FOUNDER_WHATSAPP`.  
Opcional (só “esqueci a senha”): `RESEND_API_KEY`, `EMAIL_FROM`.  
Não defina `COOKIE_INSECURE` em produção (HTTPS).

Pagamento no link (opcional por arena): Pix estático **ou** Mercado Pago (Checkout Pro — Pix e cartão na conta da arena). Em Ajustes › Pagamento no link. O Access Token do MP fica criptografado; o webhook é `POST /api/webhooks/mercadopago`.
