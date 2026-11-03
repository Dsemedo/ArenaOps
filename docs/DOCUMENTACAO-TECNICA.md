# ArenaOps — Documentação técnica

Versão do documento: outubro de 2026 (commit `5cf5a74`).

Este documento descreve como o ArenaOps funciona por dentro: arquitetura, modelo de dados, regras de negócio, segurança, operação e os pontos de atenção conhecidos. É escrito para quem vai assumir, manter ou avaliar o sistema.

---

## 1. O que é o produto

O ArenaOps é um SaaS para arenas esportivas (futebol society e quadras de areia). Cada arena usa o sistema para:

- **Agenda:** ver e marcar os horários de cada campo, por dia.
- **Mensalistas:** clientes com horário fixo semanal, que aparecem sozinhos na agenda toda semana.
- **Turmas:** aulas recorrentes (futevôlei, beach tênis etc.) que reservam o campo em um ou mais dias da semana.
- **Reserva pelo link:** página pública (`/a/<slug>/reservar`) onde o cliente final escolhe um horário livre e reserva sem precisar de conta. O dono confirma depois.
- **Pagamento no link (opcional, exclusivo):** Pix estático **ou** Mercado Pago (Checkout Pro com Pix e cartão na conta da arena). Nunca os dois ao mesmo tempo.
- **Desempenho:** painel do dono com faturamento previsto e realizado, ocupação, mapa de calor por horário, receita por origem e clientes que sumiram.

O sistema é **multi-tenant**: várias arenas convivem no mesmo banco, cada uma identificada por um `slug` na URL. Não existe cadastro self-service de arena; o **admin do sistema** cria arenas e usuários em `/sistema`.

Produção: `https://www.arenaops.com.br`, hospedado na Vercel, com banco PostgreSQL no Neon.

---

## 2. Stack

| Camada | Tecnologia |
| --- | --- |
| Framework | Next.js 16 (App Router, Server Components, Server Actions) |
| Linguagem | TypeScript |
| UI | React 19, Tailwind CSS 4 |
| Banco | PostgreSQL (Neon), via Prisma 5 |
| Validação | zod |
| Datas | date-fns + `Intl` para o fuso `America/Sao_Paulo` |
| Senhas | bcryptjs (custo 10) |
| Imagens | sharp (redimensiona e regrava logos e fotos) |
| QR Code Pix | qrcode-generator |
| E-mail | Resend (API HTTP), só para "esqueci a senha" |
| Hospedagem | Vercel (deploy automático a cada push no `main`) |
| Gerenciador de pacotes | pnpm |

Não há serviços adicionais: sem fila, sem cache externo, sem storage de arquivos (imagens ficam no próprio Postgres), sem provedor de pagamento.

Tamanho aproximado: 14 mil linhas de TypeScript em `src/`.

---

## 3. Arquitetura

```text
Navegador (cliente final anônimo / dono / gerente / admin do sistema)
 │  HTTPS
 ▼
Vercel ── Next.js 16 (App Router)
 │
 ├── middleware.ts ............ só exige que o cookie de sessão exista nas rotas protegidas
 ├── Páginas (Server Components)
 │     /                     página de marketing
 │     /entrar               login
 │     /minhas-arenas        lista de arenas do usuário
 │     /a/[slug]/admin       painel da arena (agenda, mensalistas, turmas, desempenho, ajustes)
 │     /a/[slug]/reservar    reserva pública pelo link
 │     /sistema              painel do admin do sistema
 ├── Route Handlers
 │     POST /api/auth/login  login (cookie de sessão)
 │     /a/[slug]/logo.webp|jpg, /a/[slug]/campos/[id]/foto.webp   imagens servidas do banco
 ├── Server Actions (src/lib/*-actions.ts, actions.ts)   todas as mutações
 │
 ▼  Prisma (um único usuário de banco, sem RLS)
PostgreSQL (Neon)

Serviços externos: Resend (e-mail de redefinição de senha).
Links wa.me (WhatsApp) e QR Code Pix são gerados localmente; não há integração com API do WhatsApp nem com banco/PSP.
```

### Princípios de arquitetura

- **Tudo é server-side.** As páginas leem o banco diretamente em Server Components, e todas as escritas passam por Server Actions. Não há API REST pública, exceto o login.
- **Autorização na camada de aplicação.** Cada Server Action chama `requireVenueAccess(slug, papel)` ou `requireSystemAdmin()` antes de qualquer leitura ou escrita. O banco não tem Row Level Security; o isolamento entre arenas depende dessas checagens.
- **O middleware não é barreira de segurança.** Ele só redireciona para `/entrar` quem não tem cookie. A validação real da sessão acontece em `getCurrentUser()`.
- **Materialização preguiçosa.** Mensalistas e turmas são regras ("toda terça às 19h"). As reservas concretas só são criadas quando alguém abre aquele dia na agenda ou na página pública.

---

## 4. Estrutura do repositório

```text
prisma/
  schema.prisma        modelo de dados
  sql/*.sql            alterações de schema idempotentes, aplicadas em ordem de nome
  apply-sql.ts         aplica os .sql (comando pnpm db:push)
  seed.ts              dados de exemplo — APAGA o banco antes; só roda no banco de desenvolvimento
  db-target.ts         identifica o banco de destino dos scripts locais
  assert-dev-db.ts     trava usada por db:setup e db:schema-push
public/sw.js           service worker mínimo (instalação como app/PWA)
src/
  middleware.ts
  app/                 rotas (páginas e route handlers)
  components/          componentes React (cliente e servidor)
  lib/                 regras de negócio, Server Actions, acesso a dados, utilitários
docs/                  esta documentação
```

Arquivos de `src/lib` mais importantes:

| Arquivo | Responsabilidade |
| --- | --- |
| `auth.ts` | Sessão (token assinado), usuário atual, checagem de papel por arena |
| `login-throttle.ts` | Limite de tentativas de login |
| `bookings.ts` | Criação e edição de reservas com trava contra conflito |
| `weekly.ts` | Mensalistas: materialização e detecção de bloqueio |
| `classes.ts` / `class-actions.ts` | Turmas |
| `actions.ts` | Server Actions do painel da arena |
| `public-booking.ts` / `public-actions.ts` | Reserva pelo link |
| `pix.ts` | Validação de chave e geração do BR Code Pix |
| `performance.ts` | Cálculos do painel Desempenho |
| `modules.ts` / `venue-modules.ts` | Módulos liberáveis por arena |
| `subscription.ts` | Assinatura da arena (controle manual) |
| `system-actions.ts` | Ações do admin do sistema |
| `password-reset.ts` / `email.ts` | Redefinição de senha por e-mail |
| `validators.ts` | Schemas zod de todos os formulários |
| `time.ts` | Datas, fuso da arena e utilitários de horário |
| `features.ts` | Liberação gradual por variável de ambiente |

---

## 5. Modelo de dados

### Convenções

- **Datas de calendário** são `String` no formato `yyyy-MM-dd` (ex.: `Booking.date`). Isso evita problemas de fuso: o dia da reserva é o dia na arena, não um instante UTC.
- **Horários** são minutos desde a meia-noite (`startMinute`, `endMinute`). 19:30 = 1170.
- **Dinheiro** é inteiro em centavos (`priceCents`).
- **Enums** são `String` validados no código (ex.: `status`, `source`, `role`), não enums do Postgres.
- **Timestamps** (`createdAt`, `ownerConfirmedAt`) são `DateTime` em UTC.

### Entidades

```text
User ──< VenueMember >── Venue ──< Field ──< Booking
  │                        │        │
  │                        │        ├──< WeeklySeries (mensalistas) ──< Booking (seriesId)
  │                        │        └──< ClassGroup (turmas) ──< ClassStudent
  │                        │                     └──< Booking (classId)
  │                        ├── VenueLogo (imagens em bytes)
  │                        └──< VenueModule (módulos liberados)
  ├──< PasswordResetToken
  └──< AppUsageDay
LoginAttempt (sem relação; chave = hash do e-mail ou IP)
Field ── FieldPhoto (imagem em bytes)
```

| Modelo | Função | Campos-chave |
| --- | --- | --- |
| `User` | Pessoa que entra no sistema | `email` único, `passwordHash`, `isSystemAdmin`, `sessionVersion` |
| `VenueMember` | Vínculo usuário–arena com papel | `role` = `owner` ou `manager`; único por (usuário, arena) |
| `Venue` | A arena (tenant) | `slug` único, horário de funcionamento, regras do link, dados Pix, cor da marca, preço de aluguel de bola, assinatura |
| `Field` | Campo/quadra | `category` = `futebol` ou `areia`, `hourlyPriceCents`, `active`, `sortOrder` |
| `Booking` | Uma reserva concreta num dia | `date`, `startMinute`, `endMinute`, `status` (`confirmed`/`cancelled`), `source` (`panel`/`public`), `recurrence` (`none`/`weekly`/`class`), `seriesId`, `classId`, `paymentMethod`, `priceCents`, `ownerConfirmedAt`, `notRealizedAt`, `publicTokenHash` |
| `WeeklySeries` | Regra de mensalista | `weekday`, horário, `startDate`, `endDate`, dados do cliente, preço |
| `ClassGroup` | Regra de turma | `weekdays[]`, horário, campo, professor, capacidade, vagas preenchidas |
| `ClassStudent` | Aluno de uma turma | nome, telefone |
| `VenueModule` | Liga/desliga módulo por arena | `moduleId`, `enabled`; ausência = padrão do módulo |
| `VenueLogo` / `FieldPhoto` | Imagens já processadas | `webp` (e `jpeg` no logo, para prévia de link) em `Bytes` |
| `PasswordResetToken` | Link de redefinição | só o hash SHA-256 do token; validade de 1 hora; uso único |
| `LoginAttempt` | Tentativas de login recentes | `key` = `email:<sha256>` ou `ip:<endereço>` |
| `AppUsageDay` | Métrica de uso do app instalado | uma linha por usuário/dia/modo/aparelho |

### Restrições que sustentam regras de negócio

- `Booking @@unique([seriesId, date])` e `@@unique([classId, date])`: um mensalista ou uma turma gera no máximo uma reserva por dia, mesmo com materialização concorrente.
- `Booking.publicTokenHash @unique`: o código que o cliente guarda para consultar o status é único.
- Conflito de horário **não** é garantido por constraint do banco; é garantido pela trava descrita na seção 7.1.

---

## 6. Autenticação e autorização

### 6.1 Login e sessão

- O login é um `POST /api/auth/login` com e-mail e senha (`src/app/api/auth/login/route.ts`).
- A senha é comparada com bcrypt. Quando o e-mail não existe, o código compara contra um hash fictício para o tempo de resposta ser igual e não revelar quais e-mails têm conta.
- A sessão é um cookie `arenaops_user` (`httpOnly`, `SameSite=Lax`, `Secure` em produção, 14 dias).
- O conteúdo do cookie é `base64url(JSON{userId, exp, v}).assinatura`, com assinatura HMAC-SHA256 usando `SESSION_SECRET`. Não há sessão guardada no banco.
- **Revogação:** o campo `v` precisa ser igual a `User.sessionVersion`. O número é incrementado em logout (derruba todos os aparelhos), troca de senha (o aparelho atual recebe cookie novo) e redefinição por e-mail. Cookies antigos deixam de valer na hora.

### 6.2 Limite de tentativas de login

`src/lib/login-throttle.ts`, com a tabela `LoginAttempt`:

- 5 tentativas por e-mail e 20 por IP em 15 minutos. Acima disso, o login é recusado com "Muitas tentativas", mesmo com a senha certa.
- A tentativa é gravada **antes** de conferir a senha, para rajadas simultâneas não furarem o limite.
- Login certo zera as tentativas daquele e-mail. Registros com mais de 24 horas são apagados.
- O IP vem de `x-real-ip` / `x-forwarded-for`, que a Vercel preenche. Fora da Vercel esses headers podem ser forjados.
- Efeito colateral conhecido: quem sabe o e-mail de alguém consegue bloquear o login dessa pessoa por 15 minutos errando a senha de propósito.

### 6.3 Redefinição de senha

`src/lib/password-reset.ts`: gera um token aleatório de 32 bytes, guarda só o hash, envia o link por e-mail (Resend) e aceita o token uma única vez em até 1 hora. A resposta é a mesma para e-mail existente ou não (exceto quando o envio do e-mail falha; ver seção 14).

### 6.4 Papéis

| Papel | Onde | O que pode |
| --- | --- | --- |
| Admin do sistema | `User.isSystemAdmin` | Tudo em `/sistema`: criar arenas e usuários, vincular membros, mudar papéis, liberar módulos, editar assinatura. Entra em qualquer arena com poderes de dono. |
| Dono (`owner`) | `VenueMember.role` | Tudo dentro da própria arena: reservas, mensalistas, turmas, confirmar reservas do link, Pix, preços, campos, fotos, Desempenho, Ajustes. |
| Gerente (`manager`) | `VenueMember.role` | Visualiza a agenda e, se os módulos estiverem ligados, Mensalistas e Turmas, só em modo leitura. Não cria nem altera reservas, não vê Desempenho, Ajustes, a fila de confirmação nem os dados de Pix. |

As checagens ficam em `src/lib/auth.ts`:

- `getVenueAccess(slug)` resolve o papel do usuário naquela arena (admin do sistema conta como dono).
- `requireVenueAccess(slug, "owner" | "manager")` lança erro se o papel for insuficiente.
- `requireSystemAdmin()` protege as ações de `/sistema`.

Toda Server Action que recebe um ID (reserva, campo, série, turma) confere também que o objeto pertence à arena do `slug`. Isso impede que o dono de uma arena altere dados de outra informando IDs dela (IDOR); a auditoria de outubro de 2026 testou esse cenário (seção 15).

---

## 7. Regras de negócio e fluxos principais

### 7.1 Reservas e conflito de horário

`src/lib/bookings.ts`:

- `createBookingAtomic` abre uma transação, trava a linha do campo com `SELECT ... FOR UPDATE`, busca as reservas confirmadas do dia nesse campo e recusa se houver sobreposição (`CONFLICT`). Só então grava.
- A trava por campo serializa reservas simultâneas no mesmo campo: 10 tentativas concorrentes no mesmo horário resultam em exatamente 1 reserva.
- Erros transitórios de transação são repetidos até 5 vezes; `CONFLICT` nunca é repetido.
- `updateBookingAtomic` faz o mesmo para edição, travando o campo de origem e o de destino.
- `createWeeklySeriesWithFirstBookingAtomic` cria o mensalista e a primeira reserva na mesma transação: ou os dois são gravados, ou nenhum.
- Cancelar não apaga: muda `status` para `cancelled`. Cancelamento de mensalista pode ser "só este dia" ou "deste em diante".
- `notRealizedAt`: o dono marca que o cliente não veio ou não pagou; a reserva sai do faturamento realizado.

### 7.2 Mensalistas

`src/lib/weekly.ts`:

- `WeeklySeries` guarda a regra (dia da semana, horário, período, cliente, valor).
- `ensureWeeklyBookingsForDate(venueId, data)` cria as reservas do dia para cada série ativa, se ainda não existirem. É chamada ao abrir a agenda, a página pública e antes de cada reserva pelo link, para o link não "roubar" um horário fixo.
- Se o horário já estiver ocupado por uma reserva avulsa, a série não é materializada naquele dia e aparece como **mensalista bloqueado** (`getBlockedMensalistasForDate`), para o dono resolver.
- Editar a série atualiza as reservas futuras confirmadas. Encerrar a série para de gerar reservas a partir de hoje.

### 7.3 Turmas

`src/lib/classes.ts` e `class-actions.ts` (módulo `turmas`):

- Mesma lógica dos mensalistas, mas com vários dias da semana (`weekdays[]`), professor, capacidade e alunos.
- As reservas geradas têm `recurrence = "class"` e `classId`.
- A materialização acontece mesmo com o módulo desligado, para não liberar no link um horário que uma turma ativa ocupa.

### 7.4 Reserva pelo link (página pública)

`src/app/a/[slug]/reservar/page.tsx`, `src/lib/public-booking.ts` e `public-actions.ts`.

A página só funciona se as **duas** chaves estiverem ligadas:

1. a variável `FEATURE_PUBLIC_BOOKING` inclui o `slug` da arena (ou `*`);
2. o dono ativou o interruptor `Venue.publicBookingEnabled` em Ajustes.

Regras:

- Até 14 dias à frente; duração de 60, 90 ou 120 minutos; inícios de 30 em 30 minutos dentro do horário da arena.
- Antecedência mínima configurável pelo dono (30 min a 48 h).
- O preço é calculado no servidor a partir do valor/hora do campo e do aluguel de bola; valores enviados pelo navegador são ignorados.
- A disponibilidade pública só expõe livre/ocupado. Nomes e telefones de outros clientes nunca saem do servidor.
- A reserva nasce `confirmed` (ocupa o horário na hora) e aparece para o dono numa **fila de confirmação** (`ownerConfirmedAt = null`).
- Ao reservar, o cliente recebe um código secreto (`statusToken`). O navegador guarda o código em `localStorage` (`src/lib/saved-bookings.ts`) e consulta depois se a reserva está pendente, confirmada ou cancelada. O banco guarda só o hash.

Proteções contra abuso:

- Campo "honeypot" invisível: se preenchido, a reserva é recusada.
- No máximo 2 reservas futuras pelo link por telefone, por arena.
- No máximo 15 reservas pelo link por arena a cada 10 minutos.
- Essas contagens não são atômicas e o telefone é digitado pelo cliente; ver seção 14.

### 7.5 Pagamento no link (Pix estático XOR Mercado Pago)

`Venue.publicChargeMode`: `none` | `pix_static` | `mercadopago`.

**Pix estático** (`src/lib/pix.ts`):

- O dono cadastra tipo de chave, chave, titular e cidade.
- Depois da reserva, o sistema gera BR Code estático (EMV) com o valor. Não há confirmação automática.

**Mercado Pago** (`src/lib/mercadopago.ts`, `src/lib/mp-payment.ts`, `POST /api/webhooks/mercadopago`):

- O dono cola o Access Token da **conta da arena** (criptografado com `SESSION_SECRET`). O dinheiro vai para a arena; o ArenaOps não recebe split.
- Após reservar, o cliente é redirecionado ao Checkout Pro (Pix + cartão). A reserva já ocupa o horário (`status=confirmed`, `paymentStatus=awaiting_payment`, `ownerConfirmedAt=null`).
- Webhook e página de retorno consultam a API do MP. Em `approved`: `paymentStatus=paid` e `ownerConfirmedAt` preenchido (confirma sozinho).
- `notification_url` inclui `?venue=<slug>` para achar o token certo no multi-tenant.

### 7.6 Desempenho

`src/lib/performance.ts` (módulo `desempenho`, só dono):

- Períodos de semana ou mês, navegando até 24 para trás e 6 para frente.
- Recorte por arena inteira, por campo ou por modalidade.
- Indicadores: reservas, horas vendidas, faturamento previsto e realizado, comparação com o período anterior cortada no mesmo dia (comparação justa), ocupação por faixa do dia, mapa de calor de 28 dias, receita por origem (painel x link), principais clientes e clientes "sumidos" (jogaram ao menos 3 vezes, último jogo entre 14 e 60 dias atrás, nada marcado).
- Mensalistas futuros entram no previsto mesmo antes de materializados, com a mesma regra da agenda.

### 7.7 Módulos por arena

`src/lib/modules.ts`: o admin do sistema liga e desliga, por arena, os módulos `mensalistas` (padrão ligado), `desempenho` (padrão ligado) e `turmas` (padrão desligado). A Agenda é o núcleo e não é um módulo. A checagem acontece no servidor, nas próprias Server Actions, e não só escondendo abas.

### 7.8 Assinatura

`src/lib/subscription.ts`: cada arena tem plano (mensal, trimestral, semestral, anual), status (trial, ativa, em atraso, suspensa, cancelada) e data de fim do período. Arena nova nasce em trial de 30 dias. Há um cálculo de situação com 3 dias de carência.

Hoje a assinatura é **só informativa**: o admin edita manualmente em `/sistema` e vê o status na lista. Não há cobrança automática nem bloqueio do painel quando vence.

### 7.9 Logo, fotos e cor da marca

- Upload pelo dono (até 900 KB). O servidor usa `sharp` para recusar formatos fora de JPG/PNG/WebP, limitar o total de pixels de entrada (contra bomba de descompressão), redimensionar (logo até 512 px, foto até 1280 px) e regravar a imagem. Isso descarta metadados e conteúdo embutido malicioso.
- As imagens ficam no Postgres (`VenueLogo`, `FieldPhoto`) e são servidas por route handlers com `Content-Type` fixo, `nosniff` e CSP restritiva.
- O logo pode sugerir a cor da página de reserva (cor dominante). A cor é validada como hexadecimal antes de virar CSS.

### 7.10 App instalável (PWA) e métrica de uso

- `src/app/manifest.ts`, ícones gerados por rota e `public/sw.js` (service worker mínimo, sem cache offline) permitem instalar o painel na tela inicial do celular.
- `recordAppUsageAction` grava uma linha por usuário/dia/modo (app ou navegador)/aparelho, para medir adoção. O admin do sistema não entra na métrica.

### 7.11 Datas e fuso horário

A Vercel roda em UTC; as arenas, em `America/Sao_Paulo`. `nowInArenaTimeZone()` em `time.ts` calcula data e minuto atuais no fuso da arena, e é usado nas regras sensíveis (antecedência, "já terminou", Desempenho, reserva pelo link). Algumas telas ainda usam `todayISO()`, que usa o fuso do servidor (ver seção 14).

---

## 8. Inventário de Server Actions

Todas exigem sessão, exceto as da reserva pública e da redefinição de senha.

| Arquivo | Ações | Papel exigido |
| --- | --- | --- |
| `actions.ts` | reservas: criar, editar, cancelar, confirmar reserva do link, marcar não realizada | dono |
| `actions.ts` | mensalistas: criar, editar, encerrar | dono + módulo `mensalistas` |
| `actions.ts` | Desempenho (`getVenuePerformanceAction`) | dono + módulo `desempenho` |
| `actions.ts` | arena: dados, horário, regras e interruptor do link, Pix, logo, cor, preços | dono |
| `actions.ts` | campos: criar, ativar/desativar, editar, foto, excluir | dono |
| `actions.ts` | `ensureDayAction` (materializar dia) | gerente ou dono |
| `actions.ts` | `changePasswordAction`, `logoutAction` | usuário logado |
| `class-actions.ts` | turmas e alunos | dono + módulo `turmas` |
| `system-actions.ts` | usuários, arenas, membros, papéis, assinatura, módulos | admin do sistema |
| `public-actions.ts` | criar reserva pelo link, consultar status | público (com as regras da 7.4) |
| `password-reset.ts` | pedir e aplicar redefinição de senha | público |
| `usage-actions.ts` | registrar uso do app | usuário logado |

Padrão de resposta: `{ ok: true, ... }` ou `{ ok: false, error: "mensagem para a tela" }`. Erros inesperados são registrados com `console.error` no servidor e a tela recebe uma mensagem genérica; detalhes internos (Prisma, SQL) não chegam ao navegador.

---

## 9. Rotas

| Rota | Acesso | Função |
| --- | --- | --- |
| `/` | público | página de marketing |
| `/entrar` | público | login; quem já tem sessão vai direto ao painel |
| `/esqueci-senha`, `/redefinir-senha` | público | redefinição de senha |
| `/minhas-arenas` | logado | escolher arena quando o usuário tem mais de uma |
| `/a/[slug]` | — | redireciona para `/a/[slug]/admin` |
| `/a/[slug]/admin` | dono/gerente | painel: abas Agenda, Desempenho, Mensalistas, Turmas, Ajustes (`?date=` e `?tab=`) |
| `/a/[slug]/admin/login` | — | tela antiga; na prática o middleware manda para `/entrar` |
| `/a/[slug]/reservar` | público | reserva pelo link (`?date=`) |
| `/a/[slug]/logo.webp`, `logo.jpg`, `campos/[fieldId]/foto.webp` | público | imagens |
| `/sistema`, `/sistema/arenas/[id]` | admin do sistema | gestão da plataforma |
| `/criar` | — | desativado; redireciona para `/` |
| `POST /api/auth/login` | público | login |

---

## 10. Configuração (variáveis de ambiente)

| Variável | Obrigatória | Uso |
| --- | --- | --- |
| `DATABASE_URL` | sim | Postgres com pooler (conexões da aplicação) |
| `DIRECT_URL` | sim | Postgres direto (comandos do Prisma) |
| `SESSION_SECRET` | sim | assinatura dos cookies; mínimo de 32 caracteres em produção. Trocar desloga todo mundo. |
| `APP_URL` | recomendada | URL base dos links de e-mail |
| `FEATURE_PUBLIC_BOOKING` | não | slugs com reserva pelo link liberada, separados por vírgula, ou `*`. Mudou na Vercel, precisa de redeploy. |
| `NEXT_PUBLIC_FOUNDER_WHATSAPP` | não | número do botão de contato da página inicial |
| `RESEND_API_KEY`, `EMAIL_FROM` | só para "esqueci a senha" | envio de e-mail |
| `COOKIE_INSECURE` | só local | `"1"` permite cookie sem HTTPS em `localhost`. Nunca em produção. |
| `DEV_DATABASE_HOST` | só local | host do banco de desenvolvimento; libera seed, `db:setup`, `db:schema-push` e `db:push` |
| `CONFIRM_DATABASE_HOST` | só ao aplicar SQL em produção | precisa ser igual ao host de destino para o `db:push` aceitar um banco que não é o de desenvolvimento |

Ambientes de banco (branches do Neon):

| Onde | Banco |
| --- | --- |
| Vercel Production | branch de produção (dados reais) |
| Vercel Preview e Development | branch `dev`, criada só com a estrutura e preenchida pelo seed |
| `.env` local | branch `dev` |

A branch `dev` tem senha própria: a senha de produção não fica no computador do desenvolvedor. Quando for preciso aplicar SQL em produção, pegue a URL no Neon (Connect, branch de produção) e use só na sessão do terminal, com `CONFIRM_DATABASE_HOST`, sem gravar no `.env`.

Na Vercel, Production, Preview e Development têm `SESSION_SECRET` diferentes. `.env` e `.env.local` não vão para o Git.

---

## 11. Banco de dados: como evoluir o schema

O projeto **não usa migrations do Prisma**. O processo é:

1. Alterar `prisma/schema.prisma`.
2. Criar um `.sql` idempotente em `prisma/sql/` (com `IF NOT EXISTS` / `IF EXISTS`), nomeado pela data para manter a ordem.
3. Rodar `pnpm db:push`, que aplica todos os `.sql` em ordem e regera o Prisma Client.

Comandos:

| Comando | O que faz | Usar em produção? |
| --- | --- | --- |
| `pnpm db:push` | aplica `prisma/sql/*.sql` + `prisma generate` | sim, com `CONFIRM_DATABASE_HOST` (sem ele, recusa qualquer banco que não seja o de desenvolvimento) |
| `pnpm db:apply` | só aplica os `.sql` | idem |
| `pnpm db:schema-push` | `prisma db push` direto | **não**: pode apagar colunas; a trava só deixa rodar no banco de desenvolvimento |
| `pnpm db:setup` | `prisma db push` + seed | **nunca**: a trava só deixa rodar no banco de desenvolvimento |
| `pnpm db:seed` | seed | **nunca**: o seed recusa qualquer banco que não seja o de desenvolvimento |

Antes de aplicar qualquer mudança em produção, é recomendável gerar a diferença real com `prisma migrate diff --from-schema-datasource prisma/schema.prisma --to-schema-datamodel prisma/schema.prisma --script` e revisar o SQL.

---

## 12. Desenvolvimento, build e deploy

Local:

```bash
pnpm install
# criar .env a partir de .env.example, apontando para um banco de DESENVOLVIMENTO
# COOKIE_INSECURE="1" para http://localhost
pnpm db:setup   # só em banco de desenvolvimento vazio
pnpm dev
```

O seed cria um admin do sistema, uma arena de exemplo com dono e gerente e reservas de exemplo, com senha padrão definida em `prisma/seed.ts`.

Build: `pnpm build` (`prisma generate && next build`).

Deploy:

- `main` = produção. Todo commit que chega ao `main` é publicado automaticamente pela integração Git da Vercel.
- `dev` = trabalho do dia a dia. Cada push gera um deploy de Preview, ligado à branch `dev` do Neon (dados de exemplo).
- Para publicar: Pull Request de `dev` para `main` no GitHub e merge.
- O hook `.githooks/pre-push` recusa `git push` direto no `main`. Ele vale em cada clone depois de `git config core.hooksPath .githooks`. Emergência: `ALLOW_PUSH_MAIN=1 git push origin main`.
- Se o código depende de coluna ou tabela nova, aplique o SQL no banco de **produção antes** do merge (snapshot manual no Neon, URL de produção só na sessão do terminal e `CONFIRM_DATABASE_HOST`). O `pnpm db:push` local só atualiza o banco `dev`.

Rollback: no painel da Vercel, promover o deploy anterior. Mudanças aditivas no banco não atrapalham o código antigo.

Backup: histórico nativo do Neon (6 horas no plano Free) e backup diário criptografado fora do Neon, pelo workflow `.github/workflows/backup-db.yml`. Configuração e restauração em [`docs/BACKUP.md`](BACKUP.md).

Não há testes automatizados nem pipeline de CI no repositório (ver seção 14).

---

## 13. Decisões técnicas e motivos

- **Datas como texto e horários em minutos:** elimina erros de fuso nas regras de agenda; a comparação de strings `yyyy-MM-dd` é ordenação correta.
- **Trava por campo (`FOR UPDATE`) em vez de constraint de exclusão:** simples e suficiente para o volume de uma arena; resolve o caso de dois clientes reservando o mesmo horário ao mesmo tempo.
- **Materialização preguiçosa de mensalistas e turmas:** dispensa job agendado e mantém a agenda editável dia a dia. O custo é processar a regra a cada abertura de dia.
- **Sessão sem estado com versão no usuário:** sem tabela de sessões, mas com revogação imediata.
- **Imagens no Postgres:** sem dependência de storage externo; aceitável pelo tamanho limitado (logo e uma foto por campo, já comprimidos).
- **Pix estático:** zero custo e zero integração; a contrapartida é a confirmação manual.
- **Liberação gradual por variável de ambiente + interruptor do dono:** permite testar funcionalidades em arenas específicas.

---

## 14. Limitações conhecidas e dívida técnica

Lista honesta do que um novo responsável deve saber. Itens de segurança vêm da auditoria de outubro de 2026.

### Operação

- **Proteção do `main` só local.** O hook bloqueia push direto no `main` em quem o configurou, mas o GitHub não exige Pull Request (proteção de branch em repositório privado pede GitHub Pro) e não há checagem automática no Pull Request.
- **Sem migrations formais nem histórico de schema aplicado.** O controle é pelos `.sql` idempotentes.
- **Sem testes automatizados e sem CI.** Existem scripts de teste manuais usados na auditoria, fora do repositório.
- **Sem monitoramento de erros** (Sentry ou similar) nem logs estruturados; só os logs da Vercel.
- **README desatualizado:** ainda descreve o produto como "sem reserva pública".

### Segurança (pendências da auditoria)

- **Dependências:** `next@16.2.12` e `sharp@0.34.5` têm advisories publicados. Atualizar para versões corrigidas.
- **Reserva pelo link sujeita a abuso:** os limites por telefone e por arena são contados fora da transação (requisições simultâneas furam o limite), e o telefone é digitado pelo cliente. Um robô consegue ocupar horários e esgotar o limite por arena, bloqueando clientes reais. Sugestões: contagem dentro da transação, captcha (ex.: Turnstile), teto de reservas pendentes.
- **Login sem checagem de `Origin`** (login CSRF, impacto baixo).
- **Redefinição de senha sem limite de pedidos;** quando o envio falha, a mensagem difere para e-mail existente.
- **Headers de segurança ausentes** (CSP, `X-Frame-Options`, `X-Content-Type-Options`, `Referrer-Policy`) e `X-Powered-By` exposto. HSTS está ativo.
- **Troca da chave Pix sem aviso ao dono.** Quem tomar a conta do dono pode trocar a chave e desviar pagamentos sem o dono ser notificado.
- **Sem MFA.**

### Funcional

- **`todayISO()` usa o fuso do servidor (UTC).** Entre 21h e meia-noite em Brasília, a agenda abre por padrão no dia seguinte, e algumas regras de mensalistas e turmas usam essa data como "hoje".
- **Assinatura não bloqueia nada** e não há cobrança automática.
- **`ensureDayAction` aceita qualquer data válida**, inclusive muito distante, materializando reservas.
- **Dados de demonstração com data de criação no futuro** já causaram bloqueio do link na arena de teste; o limite foi corrigido para ignorá-los, mas outras métricas que usam `createdAt` podem ficar distorcidas por dados assim.

---

## 15. Histórico de segurança

Em outubro de 2026 foi feita uma auditoria em quatro etapas (modelagem de ameaças, análise estática, testes dinâmicos em cópia isolada com banco descartável, revisão adversarial).

Controles testados que resistiram:

- isolamento entre arenas (14 ações tentadas por um dono contra IDs de outra arena, todas bloqueadas);
- escalada de papel (gerente para dono, dono para admin do sistema);
- cookie de sessão adulterado;
- CSRF em Server Actions (bloqueio por `Origin` do próprio Next.js);
- open redirect pós-login (7 variantes);
- corrida no mesmo horário (10 simultâneas resultam em 1 reserva);
- manipulação de preço pelo navegador;
- upload malicioso (SVG, imagem com HTML embutido, bomba de descompressão, limite de tamanho);
- vazamento de dados pessoais na página pública;
- XSS (sem HTML não escapado vindo do usuário).

Corrigido e publicado depois da auditoria:

| Item | Correção |
| --- | --- |
| Sessão não revogável | `sessionVersion`; logout, troca e redefinição de senha invalidam cookies |
| Login sem limite e com enumeração por tempo | `LoginAttempt` + hash fictício |
| Mensalista órfão quando o horário estava ocupado | série e primeira reserva na mesma transação |
| Erro interno do Prisma na tela e datas impossíveis aceitas | mensagens genéricas + validação de calendário |
| Segredo de sessão exposto durante a auditoria | rotacionado em todos os ambientes |
| Bloqueio do link por dados com data futura | limite por arena só conta até "agora" |

As pendências estão na seção 14.
