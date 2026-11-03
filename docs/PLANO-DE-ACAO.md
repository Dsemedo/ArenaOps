# Plano de ação · ArenaOps

Atualizado em 29/10/2026. Cópia em texto do canvas "Plano de ação ArenaOps", para acompanhar as pendências em qualquer computador.

Só o que está pendente, em ordem de prioridade: pendências da auditoria de segurança e o planejamento para crescer até 100 arenas. Itens concluídos não aparecem aqui.

**Já feito:** sessões revogáveis e limite de tentativas de login; segredo de sessão rotacionado; banco de desenvolvimento separado (branch `dev` do Neon para o `.env` e os deploys de Preview); travas contra comandos destrutivos no banco; publicação no `main` só por Pull Request, com push direto bloqueado pelo hook; backup diário criptografado no Cloudflare R2, rodando desde 22/10.

**Em cada computador novo:** `git config core.hooksPath .githooks` e um `.env` apontando para a branch `dev` do Neon — nunca para produção.

## Resumo por prioridade

| # | O que fazer | Prazo | Quem | Esforço | Origem |
| --- | --- | --- | --- | --- | --- |
| 1 | Criar um snapshot manual no Neon | Esta semana (até 25/10) | Você | 2 minutos | Auditoria F13 |
| 2 | Fechar o backup diário: confirmar as execuções e testar a restauração | Esta semana (até 25/10) | Juntos | 20 minutos | Auditoria F13 |
| 3 | Atualizar `next` e `sharp` | 2 semanas (até 04/11) | Agente | 2 a 4 horas | Auditoria F2 |
| 4 | Cache de CDN nas imagens e limite de acessos na página pública | 2 semanas (até 04/11) | Juntos | 1 hora | Auditoria F14 |
| 5 | Checagem automática a cada Pull Request | 30 dias (até 20/11) | Agente | 2 horas | Escala, fase 1 |
| 6 | Monitoramento de erros e alertas | 30 dias (até 20/11) | Juntos | 2 a 3 horas | Escala, fase 1 |
| 7 | Aviso ao dono quando a chave Pix mudar | 30 dias (até 20/11) | Agente | 2 horas | Auditoria, cadeia de ataque |
| 8 | Refazer os limites da reserva pelo link | 30 dias (até 20/11) | Agente | 1 dia | Auditoria F5 |
| 9 | Revisão de segurança das funcionalidades novas | 30 dias (até 20/11) | Agente | meio dia | Mudanças pós-auditoria |
| 10 | Fuso horário por arena | 30 dias (até 20/11) | Agente | 1 a 2 dias | Escala, fase 1 |
| 11 | Proteção do `main` também no GitHub | 1 a 3 meses (até 21/01/2027) | Você | configuração | Auditoria F1 |
| 12 | Planos pagos da Vercel e do Neon | 1 a 3 meses (até 21/01/2027) | Você | configuração | Escala, fase 2 |
| 13 | Endurecimento de segurança | 1 a 3 meses (até 21/01/2027) | Agente | 1 dia | Auditoria F8, F9, F10, F11 |
| 14 | Testes automatizados dos pontos críticos | 1 a 3 meses (até 21/01/2027) | Agente | 2 a 3 dias | Escala, fase 2 |
| 15 | Histórico de alterações | 1 a 3 meses (até 21/01/2027) | Agente | 1 a 2 dias | Escala, fase 2 |
| 16 | Job noturno para mensalistas e turmas | 1 a 3 meses (até 21/01/2027) | Agente | 2 dias | Auditoria F14 / Escala, fase 2 |
| 17 | Pagamento online com Mercado Pago (Fase 1) | 1 a 3 meses (até 21/01/2027) | Agente | cerca de 2 semanas | Produto (concorrência) |
| 18 | Cobrança automática e bloqueio por atraso | 3 a 6 meses (até 21/04/2027) | Juntos | 1 a 2 semanas | Escala, fase 3 |
| 19 | LGPD formal | 3 a 6 meses (até 21/04/2027) | Você | com apoio jurídico | Escala, fase 3 |
| 20 | Login em duas etapas (MFA) para donos e admin | 3 a 6 meses (até 21/04/2027) | Agente | 2 a 3 dias | Auditoria, longo prazo |
| 21 | Controle formal das mudanças de banco | 3 a 6 meses (até 21/04/2027) | Agente | 1 dia | Auditoria, longo prazo |
| 22 | Cadastro de arena sem depender de você | 3 a 6 meses (até 21/04/2027) | Agente | 3 a 5 dias | Escala, fase 3 |
| 23 | Teste de carga | Gatilho | Agente | meio dia | Escala, fase 3 |
| 24 | Desempenho pré-calculado | Gatilho | Agente | 2 dias | Escala, fase 3 |
| 25 | Estrutura para mais de 100 arenas | Gatilho | Juntos | semanas | Escala, acima de 100 |

"Gatilho" são itens que só fazem sentido quando algo acontece (número de arenas, lentidão, arena em outro fuso).

## Detalhe de cada item

### 1. Criar um snapshot manual no Neon
**Risco se não fizer:** hoje a única volta possível é de 6 horas (plano Free). Um snapshot é um ponto de restauração que não expira.
**Como fazer:**
- Neon → projeto → Backup & restore → Create snapshot (na branch de produção).
- Refazer antes de qualquer mudança arriscada no banco.

### 2. Fechar o backup diário: confirmar as execuções e testar a restauração
**Risco se não fizer:** o backup já funciona (primeiro em 22/10: 19 tabelas e 601 reservas restauradas), mas um backup só está garantido depois de aberto com a chave que você guardou.
**Como fazer:**
- GitHub → Actions → Backup do banco: as execuções noturnas devem estar com ✅.
- Cloudflare → bucket `arenaops-backups`: arquivos em `daily/`, `monthly/` e `yearly/`; criar as 3 regras de retenção (30, 365 e 1825 dias) se faltarem.
- Baixar um backup e abri-lo com a chave privada guardada (roteiro em `docs/BACKUP.md`); depois apagar o arquivo da chave do computador.

### 3. Atualizar `next` e `sharp`
**Risco se não fizer:** as versões atuais (16.2.12 e 0.34.5) têm falhas de segurança publicadas; o `sharp` processa os uploads.
**Como fazer:**
- Atualizar para `next` 16.3.8+ e `sharp` 0.35.5+.
- Rodar a regressão completa no ambiente isolado antes de publicar.

### 4. Cache de CDN nas imagens e limite de acessos na página pública
**Risco se não fizer:** cada visitante novo lê as imagens do banco, e a página pública não tem limite: um robô ou link viral sobrecarrega o banco.
**Como fazer:**
- `s-maxage=31536000, immutable` nas rotas de logo e foto.
- Regra de limite de acessos no Firewall da Vercel para `/a/*/reservar` e a reserva.

### 5. Checagem automática a cada Pull Request
**Risco se não fizer:** nada impede que código que nem compila chegue à produção.
**Como fazer:**
- GitHub Actions com `tsc`, lint e build em todo Pull Request para `main`.

### 6. Monitoramento de erros e alertas
**Risco se não fizer:** hoje você só descobre que algo quebrou quando uma arena reclama.
**Como fazer:**
- Sentry no app (plano gratuito no começo).
- Alertas de uso e erro no Neon e na Vercel.

### 7. Aviso ao dono quando a chave Pix mudar
**Risco se não fizer:** quem tomar a conta do dono troca a chave e desvia os pagamentos dos clientes sem ninguém perceber.
**Como fazer:**
- E-mail ao dono a cada troca da chave Pix.
- Registro de quem mudou e quando.

### 8. Refazer os limites da reserva pelo link
**Risco se não fizer:** robô burla o limite por telefone e esgota o teto da arena; num pico legítimo, o teto de 15 em 10 minutos recusa clientes reais.
**Como fazer:**
- Contagem dentro da transação, para requisições simultâneas não furarem o limite.
- Limites por IP e por telefone no lugar do teto fixo por arena.
- Captcha leve (Turnstile) e teto de reservas pendentes.

### 9. Revisão de segurança das funcionalidades novas
**Risco se não fizer:** antecedência por turno, espaços de evento, eventos, comandas e clientes entraram depois da auditoria e não foram revisados.
**Como fazer:**
- Mesma revisão de permissão por arena e de entradas usada na auditoria.

### 10. Fuso horário por arena
**Risco se não fizer:** o sistema assume o horário de Brasília para todas as arenas; em Cuiabá, Manaus ou Rio Branco, antecedência e horários ficam errados em 1 ou 2 horas. Quanto mais funcionalidades, mais caro corrigir.
**Gatilho:** obrigatório antes da primeira arena fora do horário de Brasília.
**Como fazer:**
- Campo `timeZone` em `Venue`, usado no lugar da constante `ARENA_TIME_ZONE`.
- Trocar os usos de `todayISO()`, que hoje dependem do fuso do servidor.

### 11. Proteção do `main` também no GitHub
**Risco se não fizer:** o hook bloqueia push direto no `main` só nos computadores em que foi configurado. Outra cópia do projeto, ou uma ferramenta que faça push sem o hook, ainda consegue publicar direto.
**Como fazer:**
- GitHub Pro (cerca de US$ 4 por mês) para exigir Pull Request no `main` em repositório privado.
- Na Vercel, desligar a promoção automática do deploy de produção, se o plano permitir.
- Em cada clone novo do projeto: `git config core.hooksPath .githooks`.

### 12. Planos pagos da Vercel e do Neon
**Risco se não fizer:** o plano gratuito da Vercel não permite uso comercial; no Neon gratuito o banco suspende, é pequeno e só volta 6 horas.
**Gatilho:** antes de cobrar a primeira arena, ou ao passar de 10 arenas.
**Como fazer:**
- Vercel Pro.
- Neon pago com ajuste automático de capacidade, sem suspensão em produção, histórico de 7 dias e snapshots diários.

### 13. Endurecimento de segurança
**Risco se não fizer:** pendências de severidade baixa da auditoria que, somadas, reduzem bastante a superfície de ataque.
**Como fazer:**
- Headers de segurança: CSP, `frame-ancestors`, `nosniff`, `Referrer-Policy`, `poweredByHeader: false` (F10).
- Validar o `Origin` no login (F8).
- Limite de pedidos e resposta sempre igual em "esqueci a senha" (F9).
- Limitar a janela de datas do `ensureDay` e uniformizar o redirect de arena inexistente (F11).

### 14. Testes automatizados dos pontos críticos
**Risco se não fizer:** com mais clientes, um bug de permissão vira vazamento de dados entre arenas; hoje nada testa isso automaticamente.
**Como fazer:**
- Isolamento entre arenas, conflito de horário, limites do link e sessão, a partir dos scripts da auditoria.
- Rodar junto com a checagem do Pull Request.

### 15. Histórico de alterações
**Risco se não fizer:** quando uma arena disser "minha reserva sumiu", hoje não há como saber quem cancelou ou alterou.
**Como fazer:**
- Tabela que registra quem criou, editou ou cancelou reservas e quem mudou Pix, preços e membros.

### 16. Job noturno para mensalistas e turmas
**Risco se não fizer:** as páginas criam reservas no banco a cada abertura de um dia; com 400 quadras isso é o que mais pesa no banco.
**Como fazer:**
- Vercel Cron cria as reservas dos próximos dias; as páginas passam só a ler.
- Cache curto da disponibilidade na página pública.

### 17. Pagamento online com Mercado Pago (Fase 1)
**Risco se não fizer:** concorrentes já oferecem: a arena conecta a conta do Mercado Pago e o cliente paga a reserva pelo link com Pix ou cartão, com confirmação automática. Sem isso, o dono confere cada Pix à mão.
**Gatilho:** começar depois dos pré-requisitos abaixo.
**Como fazer:**
- Plano técnico pronto em `docs/PLANO-PAGAMENTO-MERCADOPAGO.md` (Checkout Pro, webhook conferido na API, reserva expira em 15 minutos, reembolso automático de pagamento atrasado).
- Decidido: a arena escolhe se é obrigatório ou opcional; Pix e cartão à vista; sem comissão do ArenaOps na Fase 1.
- Pré-requisitos: atualizar `next`/`sharp`, checagem no Pull Request, testes automatizados, histórico de alterações e Vercel Pro.
- Falta decidir: texto da política de cancelamento e reembolso (com advogado).

### 18. Cobrança automática e bloqueio por atraso
**Risco se não fizer:** com dezenas de arenas, editar a assinatura à mão todo mês é trabalho pesado e cheio de erro.
**Gatilho:** ao passar de 20 a 30 arenas pagantes.
**Como fazer:**
- Provedor com Pix e boleto recorrentes (Asaas, Iugu, Pagar.me ou Stripe).
- Aviso e bloqueio de arenas em atraso, usando a carência que já existe.

### 19. LGPD formal
**Risco se não fizer:** o sistema guarda nomes e telefones dos clientes das arenas; a arena é a controladora e o ArenaOps o operador.
**Como fazer:**
- Termos de uso e política de privacidade.
- Regra de quanto tempo guardar os dados (os backups anuais ficam 5 anos) e fluxo para apagar quando alguém pedir.

### 20. Login em duas etapas (MFA) para donos e admin
**Risco se não fizer:** a conta do dono controla a chave Pix e os dados da arena; senha sozinha é a principal porta de entrada.
**Como fazer:**
- Código por aplicativo autenticador, obrigatório para o admin do sistema e opcional para donos.

### 21. Controle formal das mudanças de banco
**Risco se não fizer:** os SQLs de `prisma/sql/` são reaplicados toda vez e não há registro do que já rodou em cada banco.
**Como fazer:**
- Tabela de controle dos SQLs aplicados, ou migrar para as migrations do Prisma.

### 22. Cadastro de arena sem depender de você
**Risco se não fizer:** hoje toda arena nova passa por você em `/sistema`; isso trava o crescimento.
**Como fazer:**
- Onboarding guiado: criar conta, arena, campos e horários.

### 23. Teste de carga
**Risco se não fizer:** sem números, não se sabe até onde o sistema aguenta antes de uma leva grande de arenas novas.
**Gatilho:** antes de cada leva grande de arenas novas.
**Como fazer:**
- 100 usuários simultâneos no ambiente isolado, nunca em produção.

### 24. Desempenho pré-calculado
**Risco se não fizer:** o painel recalcula tudo a cada abertura; com anos de histórico, pode ficar lento.
**Gatilho:** quando o Desempenho levar mais de 2 segundos para abrir.
**Como fazer:**
- Guardar totais diários já calculados.

### 25. Estrutura para mais de 100 arenas
**Risco se não fizer:** proteções e capacidade que só compensam em escala maior.
**Gatilho:** ao passar de 100 arenas ou de dezenas de milhões de reservas.
**Como fazer:**
- Réplica só de leitura do banco para relatórios.
- Proteção por arena também no banco (Row Level Security).
- Particionar reservas por data, revisão de código obrigatória.
