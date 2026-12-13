# Homologação (staging) do produto — passo a passo

Ambiente com login, empresas reais e sem simulados (contrato §16, decisão G5). A demo de produção continua como está.
Ordem: **1. Vercel** (para ter a URL do site) → **2. Railway** → **3. ligar os dois** → **4. primeiro acesso** → **5. backup**.

## 1. Vercel: projeto do site de staging

1. vercel.com → **Add New… → Project** → importe o repositório `agroflux` (o mesmo da demo).
2. **Project Name:** `agroflux-staging`. **Root Directory:** `frontend`. O framework (Next.js) é detectado sozinho.
3. Em **Environment Variables**, adicione:
   - `NEXT_PUBLIC_APP_ENV` = `staging`
   - `NEXT_PUBLIC_API_URL` = `https://exemplo.invalid/api/v1` (provisório; trocado no passo 3)
4. **Deploy**. Anote a URL do projeto (algo como `https://agroflux-staging.vercel.app`).

## 2. Railway: backend e banco de staging

1. Abra o projeto da AgroFlux. No seletor de ambiente (topo, mostra `production`) → **New Environment** → nome
   `staging` → **Empty Environment**. Confira que o seletor mostra `staging` antes de seguir.
2. **+ Create → Database → PostgreSQL**. Espere ficar verde.
3. **+ Create → GitHub Repo → agroflux**. No serviço criado: **Settings → Source → Root Directory** = `backend`.
   (O comando de início já é `npm start`, como na demo.) Em **Settings → Networking → Generate Domain**: anote a URL.
4. No serviço do backend → **Variables → Raw Editor**, cole e complete:

   ```
   APP_ENV=staging
   DATABASE_URL=${{Postgres.DATABASE_URL}}
   FRONTEND_ORIGIN=https://agroflux-staging.vercel.app
   SOLANA_RPC_URL=<a mesma do ambiente production>
   SOLANA_FEE_PAYER_SECRET=<carteira nova, veja abaixo>
   AUTH_ENCRYPTION_KEY=<chave nova, veja abaixo>
   BOOTSTRAP_ADMIN_EMAIL=<seu e-mail>
   ```

   Gere os dois valores **no seu terminal** (não no chat), dentro de `backend/`:
   - Carteira: `npm run wallet:new -- --print` → copie a linha `SOLANA_FEE_PAYER_SECRET=…`. Depois mande SOL de teste
     para a **chave pública** mostrada em https://faucet.solana.com (Devnet).
   - Chave: `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"`.
   Guarde a chave num cofre de senhas: sem ela, os 2FA já ativados deixam de funcionar.
   **Não** crie `DEMO_RESET_ENABLED` nem `ASSIGNMENT_ENABLED` (o servidor recusa subir com elas ligadas).
5. **Deploy**. Em **Deployments → View Logs**, procure `Ambiente: staging. Dados: Postgres` e a linha
   `Convite do primeiro administrador da AgroFlux …: https://…/convite/…`. Teste `https://<url-do-backend>/api/v1/health`.

## 3. Ligar o site ao backend

Na Vercel, projeto `agroflux-staging` → **Settings → Environment Variables** → edite `NEXT_PUBLIC_API_URL` para
`https://<url-do-backend>/api/v1` → **Deployments → … → Redeploy** (variáveis `NEXT_PUBLIC_` só valem depois de um novo build).

## 4. Primeiro acesso

1. Abra o link do convite do log. Crie nome e senha e ative o 2FA com o app autenticador.
2. No Railway, apague `BOOTSTRAP_ADMIN_EMAIL` (o servidor já não gera convites depois do primeiro aceite).
3. No site: menu da conta → **Empresas → Nova empresa** → **Convidar administrador**. Envie o link à pessoa.

## 5. Backup (fecha a pendência 10)

No Postgres de staging → **Backups**: ligue o backup diário (pode exigir plano pago). Faça um teste: restaure um backup
num banco novo e confira se as empresas e os recebíveis estão lá.
