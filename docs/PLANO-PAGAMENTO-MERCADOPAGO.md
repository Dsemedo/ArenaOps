# Pagamento online com Mercado Pago — Fase 1

Plano técnico. Nada foi implementado ainda.

## Objetivo

A arena conecta a própria conta do Mercado Pago ao ArenaOps. O cliente que reserva pelo link paga com Pix ou cartão numa página do Mercado Pago, e a reserva é confirmada sozinha quando o pagamento é aprovado. O dinheiro vai direto para a conta da arena; o ArenaOps nunca guarda dinheiro.

Fora da Fase 1: comissão do ArenaOps, reembolso parcial e política de cancelamento configurável, link de pagamento para reserva do balcão, checkout dentro da página do ArenaOps, mensalistas recorrentes.

## Decisões de desenho

1. **Checkout Pro** (página do Mercado Pago). O ArenaOps nunca recebe dados de cartão, o que elimina a parte mais pesada de segurança (PCI).
2. **A reserva continua `status = "confirmed"` enquanto espera o pagamento.** É o comportamento atual da reserva pelo link: ela já ocupa o horário e espera a confirmação do dono (`ownerConfirmedAt = null`). O estado do pagamento fica em campos novos. Com isso, a lógica de conflito de horário (`createBookingInTx`, disponibilidade, fechamentos, mensalistas, turmas, eventos) não muda — o status `"confirmed"` aparece em mais de 90 pontos do código, e um status novo criaria risco de reserva dupla.
3. **Pagamento aprovado = confirmação automática:** `ownerConfirmedAt` é preenchido pelo sistema.
4. **Reserva não paga expira** (sugestão: 15 minutos) e vira `status = "cancelled"`, `cancelledBy = "system"`, liberando o horário. A expiração é aplicada sob demanda — antes de checar conflito, ao montar a disponibilidade e ao abrir a agenda —, como já acontece com mensalistas e turmas, mais uma rotina diária de limpeza. Não depende de cron por minuto, que o plano gratuito da Vercel não oferece.
5. **A confirmação só vale pelo aviso do Mercado Pago (webhook) conferido na API.** Os parâmetros que voltam na URL de retorno (`status=approved`) podem ser forjados e servem só para a tela.
6. **Sem conta conectada, nada muda:** a arena continua com o Pix estático atual.

## Fluxos

### Conectar a conta (dono)

1. Ajustes → "Pagamento online" → **Conectar Mercado Pago** (só dono).
2. `GET /api/mercadopago/connect?slug=...` confere a sessão e o papel de dono, gera um `state` aleatório de uso único (ligado à arena, ao usuário e com validade de 10 minutos) e, se o Mercado Pago aceitar, PKCE. Redireciona para a autorização do Mercado Pago.
3. `GET /api/mercadopago/callback?code=...&state=...` valida o `state` e a sessão do mesmo usuário, troca o `code` por `access_token` e `refresh_token` no servidor (`POST /oauth/token`, com o `client_secret`), guarda os tokens **criptografados** e registra quem conectou.
4. E-mail ao dono: "A conta Mercado Pago X foi conectada à sua arena". Mesmo aviso ao desconectar.
5. Desconectar: apaga os tokens e marca a conta como revogada. O Mercado Pago também avisa (tópico `mp-connect`) quando a arena desvincula pelo lado dele.
6. Renovação: o token vale 6 meses. Renovar sob demanda quando faltar menos de 30 dias, mais a rotina diária. Se a renovação falhar, a arena volta ao Pix estático e o dono recebe aviso.

### Reservar e pagar (cliente)

1. `createPublicBookingAction` faz tudo o que faz hoje (validações, limites, preço calculado no servidor, trava de horário). Se a arena tiver pagamento online ativo:
   - grava a reserva com `paymentStatus = "pending"` e `paymentDueAt = agora + 15 min`;
   - cria um registro `Payment` com o valor esperado;
   - cria a preferência no Mercado Pago **com o token da arena**: item ("Reserva Campo 2 — 27/10 19:00"), valor do servidor, `external_reference = Payment.id`, `notification_url` fixa de produção, `back_urls` para a página de reserva, `auto_return`, expiração igual a `paymentDueAt`, `binary_mode` (aprovado ou recusado, sem "em análise"), sem boleto (não compensa a tempo), só os meios que a arena ligou (Pix e/ou cartão), à vista (`installments = 1`).
   - Pagamento **opcional**: o cliente escolhe "pagar agora" ou "pagar na arena"; na segunda opção, segue o fluxo atual (sem `Payment`, `paymentStatus = null`).
2. O cliente é levado para o `init_point` do Mercado Pago e paga.
3. Na volta, a página de reserva mostra "pagamento em processamento" e consulta o status pelo código que o aparelho já guarda hoje (`getPublicBookingStatusesAction`) até virar "Confirmada".

### Aviso do Mercado Pago (webhook)

`POST /api/webhooks/mercadopago`:

1. Valida `x-signature` (HMAC-SHA256 com o segredo do webhook sobre `id`, `x-request-id` e `ts`), com tolerância de 5 minutos no `ts`. Inválido → 401, nada é processado.
2. Registra o aviso em `PaymentWebhookEvent` (único por `x-request-id`/notificação). Repetido → 200 sem reprocessar.
3. Busca o pagamento **na API do Mercado Pago** (`GET /v1/payments/{id}`) com o token da conta dona do pagamento (`user_id` do aviso).
4. Confere: `external_reference` existe e é dessa arena; `collector` é a conta conectada da arena; valor e moeda iguais ao esperado. Qualquer divergência → não confirma e registra alerta.
5. Aplica a transição de forma idempotente e só para a frente (`pending → approved`, `approved → refunded/charged_back`; nunca volta).
6. Aprovado e reserva ainda válida → `paymentStatus = "paid"`, `ownerConfirmedAt = agora`, `paymentMethod = pix | card`.
7. **Aprovado mas a reserva já expirou ou foi cancelada** (cliente pagou atrasado) → reembolso total automático pela API e aviso ao dono. O horário não é "ressuscitado": pode já ter outro cliente.
8. Responde 200 em poucos segundos (o Mercado Pago espera até 22 s e reenvia a cada 15 min se não receber).

### Lado da arena

- Agenda: selo "Pago online (Pix/cartão)" ou "Aguardando pagamento — expira 19:42". O gerente vê o status; ações financeiras são só do dono.
- Cancelar uma reserva paga online: o dono escolhe "cancelar e reembolsar" (reembolso total pela API) ou "cancelar sem reembolso". Reembolso parcial e política configurável ficam para a Fase 2.
- Contestação no cartão (tópico `chargebacks`): o pagamento é marcado e o dono recebe aviso.

## Mudanças no banco

Novas tabelas:

| Tabela | Campos principais |
| --- | --- |
| `PaymentAccount` | `venueId` (único), `provider` (`mercadopago`), `providerUserId`, `accessTokenEnc`, `refreshTokenEnc`, `expiresAt`, `status` (`active`/`revoked`/`error`), `connectedByUserId`, `connectedAt` |
| `Payment` | `bookingId`, `venueId`, `provider`, `preferenceId`, `providerPaymentId` (único), `status`, `method`, `amountCents`, `paidAt`, `refundedAt`, `statusDetail` |
| `PaymentWebhookEvent` | `provider`, `requestId` (único), `topic`, `resourceId`, `receivedAt`, `processedAt`, `result` |
| `PaymentOAuthState` | `state` (hash, único), `venueId`, `userId`, `codeVerifier`, `expiresAt`, `usedAt` |

Novos campos:

- `Booking.paymentStatus` (`null` = sem pagamento online; `pending`, `paid`, `expired`, `refunded`, `charged_back`) e `Booking.paymentDueAt`.
- `Venue.onlinePaymentEnabled`, `Venue.onlinePaymentRequired`, `Venue.onlinePaymentPix`, `Venue.onlinePaymentCard`.

Tudo aditivo, num SQL idempotente em `prisma/sql/`, aplicado no banco de produção antes do merge.

## Segurança

| Risco | Controle |
| --- | --- |
| Vazamento do token da arena (permite operar a conta de recebimento) | AES-256-GCM com chave própria (`PAYMENT_TOKEN_KEY`, só na Vercel, diferente do `SESSION_SECRET`); nunca vai ao navegador nem a logs; backups levam só o valor criptografado |
| Conectar a conta de outra pessoa a uma arena (CSRF no OAuth) | `state` de uso único ligado à sessão e à arena, PKCE, `redirect_uri` fixo cadastrado no Mercado Pago |
| Aviso falso de "pagamento aprovado" | assinatura `x-signature` + consulta obrigatória na API + conferência de arena, conta recebedora e valor |
| Avisos repetidos ou fora de ordem | registro único por aviso e transições só para a frente |
| Valor manipulado | preço calculado no servidor (já é assim) e conferido contra o valor pago |
| Robôs segurando horários | expiração de 15 minutos, limites do link (item F5 do plano) e captcha |
| Pagamento atrasado depois de o horário ser reaproveitado | reembolso automático |
| Dono não percebe conexão, desconexão ou reembolso | e-mail ao dono e histórico de alterações |

Segredos novos na Vercel, por ambiente: `MP_CLIENT_ID`, `MP_CLIENT_SECRET`, `MP_WEBHOOK_SECRET`, `PAYMENT_TOKEN_KEY`. Development e Preview usam a aplicação de **teste** do Mercado Pago (credenciais e usuários de teste); só Production usa a aplicação real.

Observação: os deploys de Preview da Vercel têm URL variável e proteção de acesso, então o Mercado Pago não alcança o webhook deles. Teste de ponta a ponta com webhook real: ambiente de teste com domínio fixo, ou túnel a partir do computador.

## Testes antes de publicar

Automatizados:

- assinatura do webhook: válida, inválida, sem assinatura, `ts` vencido;
- `state` do OAuth: válido, reutilizado, de outra arena, de outro usuário, vencido;
- conferência do pagamento: valor diferente, outra conta recebedora, `external_reference` de outra arena → não confirma;
- idempotência: o mesmo aviso duas vezes; avisos fora de ordem;
- expiração: reserva vencida libera o horário; pagamento atrasado gera reembolso;
- concorrência: dois clientes no mesmo horário, um pago e outro pendente;
- regressão completa já existente (autorização entre arenas, conflito, limites, sessão).

Manual, no sandbox do Mercado Pago: Pix aprovado, cartão aprovado e recusado, expiração, cancelamento com reembolso, desconexão da conta pelo lado do Mercado Pago.

## Pré-requisitos (do plano de ação)

1. Atualizar `next` e `sharp`.
2. Checagem automática no Pull Request e testes automatizados das partes críticas.
3. Histórico de alterações (quem conectou, cancelou, reembolsou).
4. Aviso ao dono quando dados de recebimento mudam (já planejado para a chave Pix; vale igual para a conta conectada).
5. Vercel Pro antes de cobrar arenas (uso comercial).

## Estimativa

| Parte | Esforço |
| --- | --- |
| Conectar e desconectar a conta (OAuth, tokens, renovação) | 2 dias |
| Reserva com pagamento: preferência, estado pendente, expiração | 3 dias |
| Webhook com verificações, idempotência e reembolso automático | 2 dias |
| Telas do dono e do cliente | 1 a 2 dias |
| Testes automatizados e sandbox | 2 a 3 dias |
| **Total** | **cerca de 2 semanas** |

## Decisões de negócio

Tomadas em 27/10/2026:

1. **Obrigatório ou opcional:** a arena escolhe. Obrigatório = a reserva pelo link só vale depois de paga. Opcional = o cliente pode pagar online ou reservar e pagar na arena (fluxo atual, com confirmação manual do dono). Campo novo: `Venue.onlinePaymentRequired`.
2. **Meios:** Pix e cartão de crédito, cada um ligado ou desligado pela arena. Sem parcelamento na Fase 1 (`installments = 1`).
3. **Prazo para pagar:** 15 minutos.
4. **Comissão do ArenaOps:** nenhuma na Fase 1 (`marketplace_fee` não é enviado). Decidir na Fase 2.

Em aberto:

5. Texto da política de cancelamento e reembolso mostrado ao cliente antes de pagar (validar com advogado — Código de Defesa do Consumidor).
