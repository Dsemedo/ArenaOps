# Backup e restauração do banco

O banco de produção (Neon, Postgres 18) é protegido em duas camadas:

| Camada | Onde fica | Cobre | Até quando |
| --- | --- | --- | --- |
| Histórico do Neon (instant restore) | conta do Neon | erro recente: seed rodado por engano, SQL errado, exclusão acidental | 6 horas no plano Free (1 a 7 dias no Launch, até 30 no Scale) |
| Backup diário criptografado | Cloudflare R2 (outro provedor) | erro descoberto tarde, projeto do Neon apagado, conta do Neon comprometida | 30 dias de cópias diárias + 12 meses de cópias mensais + 5 anos de cópias anuais |

O backup diário roda pelo GitHub Actions (`.github/workflows/backup-db.yml`) às 03:00 de Brasília:

1. gera um `pg_dump` completo com um usuário **só de leitura**;
2. restaura o dump num Postgres temporário e confere o número de tabelas e de reservas — se não bater, o backup falha;
3. criptografa com a chave pública do `age` (o GitHub nunca tem a chave para abrir);
4. envia para o R2 em `daily/`; a primeira execução bem-sucedida de cada mês também guarda uma cópia em `monthly/`, e a de cada ano, em `yearly/`.

O prazo de 5 anos para as cópias anuais segue o prazo fiscal mais comum no Brasil. Ele deve constar da política de privacidade: os backups contêm dados pessoais de clientes das arenas (LGPD).

Se o workflow falhar, o GitHub manda e-mail para quem configurou o agendamento.

O arquivo de backup contém dados pessoais de clientes (nomes, telefones), hashes de senha e chaves Pix. Ele só pode ser aberto com a chave privada, que fica **fora** do GitHub e do R2.

---

## Configuração inicial (uma vez)

### 1. Chave de criptografia (no seu computador)

```powershell
winget install --id FiloSottile.age
age-keygen -o arenaops-backup-key.txt
```

O comando mostra a chave pública (`age1...`). O arquivo `arenaops-backup-key.txt` contém a chave **privada**:

- guarde o conteúdo do arquivo no seu gerenciador de senhas e numa segunda cópia offline (pen drive guardado);
- depois apague o arquivo do computador;
- sem essa chave, nenhum backup pode ser aberto — nem por você.

### 2. Usuário só de leitura no Neon

No Neon, selecione a **branch de produção** (não a `dev`), abra o **SQL Editor** do banco `neondb` e rode, trocando a senha por uma gerada na hora:

```sql
CREATE ROLE backup_reader WITH LOGIN PASSWORD 'COLE_A_SENHA_AQUI';
GRANT CONNECT ON DATABASE neondb TO backup_reader;
GRANT USAGE ON SCHEMA public TO backup_reader;
GRANT SELECT ON ALL TABLES IN SCHEMA public TO backup_reader;
GRANT SELECT ON ALL SEQUENCES IN SCHEMA public TO backup_reader;
ALTER DEFAULT PRIVILEGES FOR ROLE neondb_owner IN SCHEMA public GRANT SELECT ON TABLES TO backup_reader;
ALTER DEFAULT PRIVILEGES FOR ROLE neondb_owner IN SCHEMA public GRANT SELECT ON SEQUENCES TO backup_reader;
```

Não crie esse usuário pela tela "Roles" do Neon: usuários criados por lá ganham permissão total.

A URL de conexão do backup usa o host **direto** (sem `-pooler`) da **branch de produção** — pegue no Neon em Connect, com a branch de produção selecionada. Não é o host do `.env` local, que aponta para a branch `dev`:

```text
postgresql://backup_reader:<senha>@<host-direto>/neondb?sslmode=require
```

### 3. Cloudflare R2

1. Ative o R2 na conta da Cloudflare (pede um cartão, mas os primeiros 10 GB são gratuitos).
2. Crie o bucket `arenaops-backups`, sem acesso público.
3. Em **Settings → Object lifecycle rules** do bucket:
   - prefixo `daily/`: apagar objetos depois de 30 dias;
   - prefixo `monthly/`: apagar objetos depois de 365 dias;
   - prefixo `yearly/`: apagar objetos depois de 1825 dias (5 anos).
4. Opcional, recomendado: em **Bucket lock rules**, trave o prefixo `daily/` por 30 dias. Assim nem quem roubar o token consegue apagar os backups.
5. Em **Manage API tokens → Create API token**: permissão **Object Read & Write**, limitada ao bucket `arenaops-backups`. Anote o Access Key ID, o Secret Access Key e o endpoint S3 (`https://<account-id>.r2.cloudflarestorage.com`).

### 4. GitHub

No repositório: **Settings → Secrets and variables → Actions**.

| Tipo | Nome | Valor |
| --- | --- | --- |
| Secret | `BACKUP_DATABASE_URL` | URL do passo 2 |
| Secret | `R2_ACCESS_KEY_ID` | do passo 3 |
| Secret | `R2_SECRET_ACCESS_KEY` | do passo 3 |
| Secret | `R2_ENDPOINT` | `https://<account-id>.r2.cloudflarestorage.com` |
| Variable | `R2_BUCKET` | `arenaops-backups` |
| Variable | `BACKUP_AGE_PUBLIC_KEY` | a chave pública `age1...` do passo 1 |

### 5. Primeiro backup

Aba **Actions → Backup do banco → Run workflow**. O passo "Provar que o dump restaura" mostra quantas tabelas e reservas voltaram. Depois confira o arquivo em `daily/` no bucket.

---

## Como restaurar

### Cenário A — erro recente (dentro da janela do Neon)

Use quando o problema aconteceu há menos de 6 horas (plano Free).

1. Neon → projeto → **Backup & restore → Restore from history**.
2. Escolha um horário **anterior** ao incidente. O Time Travel permite conferir os dados daquele momento antes de restaurar.
3. Confirme. O Neon sobrescreve o banco e cria automaticamente uma branch de segurança com o estado atual, caso o horário escolhido esteja errado.
4. Abra o painel de uma arena e confira a agenda.

A aplicação continua usando as mesmas URLs; não precisa mexer na Vercel.

### Cenário B — erro antigo, Neon perdido ou conta comprometida

Precisa do cliente do Postgres 18 (`pg_restore`) e do `age` no computador.

1. Baixe o backup desejado do R2 (`daily/` ou `monthly/`).
2. Decifre com a chave privada:

   ```powershell
   age --decrypt --identity arenaops-backup-key.txt --output backup.dump arenaops-AAAA-MM-DDTHHMMZ.dump.age
   ```

3. Crie um banco novo e vazio (projeto novo no Neon ou uma branch nova) e pegue a URL **direta** dele.
4. Restaure:

   ```powershell
   pg_restore --no-owner --no-privileges --exit-on-error --dbname "<URL do banco novo>" backup.dump
   ```

5. Confira tabelas e contagens no banco novo.
6. Na Vercel, troque `DATABASE_URL` (pooler) e `DIRECT_URL` (direto) de **Production** para o banco novo e faça **Redeploy**.
7. Apague `backup.dump` e a chave do computador.

Reservas feitas depois do horário do backup se perdem nesse cenário (até 24 horas).

---

## Rotina

- **Antes de qualquer mudança de schema ou script em produção:** criar um snapshot manual no Neon (**Backup & restore → Create snapshot**). O plano Free permite 1.
- **Todo mês:** ver se os últimos backups do workflow passaram (aba Actions) e se os arquivos estão no R2.
- **A cada 3 meses:** fazer o cenário B de verdade, restaurando num banco temporário. Isso prova que a chave privada está guardada e funciona.
- **Tabela nova criada por outro usuário de banco:** o workflow falha com "O backup tem N tabelas, mas o banco tem M". Rode de novo o `GRANT SELECT ON ALL TABLES ...` do passo 2.
- **Se a chave privada vazar:** gere uma nova, troque `BACKUP_AGE_PUBLIC_KEY` e trate os backups antigos como expostos.
