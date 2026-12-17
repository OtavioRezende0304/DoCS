# Vencimentos de veículos

MVP para cadastrar veículos e prazos, acompanhar o status por cores e receber notificações push.

## Requisitos

- Conta no Supabase
- Conta na Vercel
- Node.js 20 ou mais novo

## Instalação

```bash
npm install
npm run dev
```

Abra http://localhost:3000.

## Testes

```bash
npm test
npm run lint
npm run build
```

## Configurar o Supabase

1. Crie um projeto em https://supabase.com.
2. Em **Authentication > URL Configuration**, adicione `http://localhost:3000/auth/callback` e o domínio final da Vercel.
3. Para login Google, configure o provedor Google no painel de autenticação.
4. Execute, em ordem, as migrações `202612160001_initial.sql`, `202612170001_grant_api_table_privileges.sql`, `202612170002_vehicle_documents.sql` e `202612170003_tag_monthly_notification.sql` no SQL Editor do Supabase.
5. Copie a URL do projeto e a chave publicável (anon) para `.env.local`.

### Erro de login PKCE

Se aparecer "PKCE code verifier not found", solicite um novo link na mesma aba e abra-o no mesmo navegador e perfil. Se o Outlook abrir outro navegador ou perfil, copie o endereço do link e cole no navegador em que o pedido foi iniciado. Não use janela anônima nem limpe os cookies entre solicitar e abrir o link.

## Chaves VAPID

```bash
npx web-push generate-vapid-keys
```

Preencha `.env.local` com base em `.env.example`.

## Deploy na Vercel

1. Importe o projeto na Vercel.
2. Configure as variáveis públicas e privadas necessárias.
3. Faça o deploy por HTTPS.
4. Teste a instalação e o push em Android, iPhone instalado na Tela de Início e Chrome/Edge no notebook.
5. Configure `CRON_SECRET` e mantenha o agendador `/api/notifications/run` ativo pela configuração de Cron da Vercel.
6. Para o canal de e-mail da Fase 2, configure `RESEND_API_KEY` e `EMAIL_FROM` e preserve o endpoint `/api/email/daily`.

Sem Supabase configurado, os cadastros ficam apenas neste navegador e os avisos automáticos não são enviados.

## Checklist para colocar em funcionamento

### 1. Supabase

1. Crie um projeto gratuito no Supabase.
2. Abra **SQL Editor** e execute, nesta ordem, `supabase/migrations/202612160001_initial.sql`, `supabase/migrations/202612170001_grant_api_table_privileges.sql`, `supabase/migrations/202612170002_vehicle_documents.sql` e `supabase/migrations/202612170003_tag_monthly_notification.sql`. Se as migrações iniciais já foram executadas, execute somente as migrações novas necessárias.
3. Em **Authentication > Providers**, habilite E-mail e, se desejar, Google.
4. Em **Authentication > URL Configuration**, adicione:
   - `http://localhost:3000/auth/callback`
   - `https://SEU-DOMINIO.vercel.app/auth/callback`
5. Em **Project Settings > API Keys**, copie a URL, a chave publicável para o navegador e uma chave secreta para o servidor. A chave secreta deve ficar somente em `SUPABASE_SERVICE_ROLE_KEY` e nunca pode usar o prefixo `NEXT_PUBLIC_`.

### 2. Chaves VAPID

1. Execute `npx web-push generate-vapid-keys`.
2. Guarde a chave pública em `NEXT_PUBLIC_VAPID_PUBLIC_KEY`.
3. Guarde a chave privada somente em `VAPID_PRIVATE_KEY`.
4. Preencha `VAPID_SUBJECT=mailto:seu-email@example.com`.

### 3. Resend (e-mail de reserva da Fase 2)

1. Crie uma conta no Resend.
2. Gere uma chave de API.
3. Configure um remetente verificado.
4. Preencha `RESEND_API_KEY` e `EMAIL_FROM`.

### 4. Variáveis locais

Copie `.env.example` para `.env.local` e preencha os valores. Reinicie o servidor após alterar as variáveis.

### 5. Vercel

1. Importe o projeto no GitHub/GitLab ou use a integração disponível no ambiente.
2. Configure todas as variáveis em **Settings > Environment Variables**. Use uma chave publicável em `NEXT_PUBLIC_SUPABASE_ANON_KEY` e a chave secreta em `SUPABASE_SERVICE_ROLE_KEY`.
3. Faça o deploy por HTTPS.
4. Mantenha `CRON_SECRET` igual nos dois ambientes. Os avisos push são agendados diariamente às 08:00 e o resumo por e-mail às 08:05 (horário de Brasília); esse horário é fixo na configuração atual.

### 6. Teste real

1. Abra o app pelo HTTPS no Chrome ou Edge do notebook.
2. Vá em Configurações e toque em **Ativar notificações**.
3. Envie um teste.
4. Cadastre um prazo com vencimento no marco atual.
5. Confirme que o agendador cria apenas um log por documento, vencimento, marco e canal.
6. No Android, use Chrome e instale pela opção “Instalar app”.
7. No iPhone/iPad, abra no Safari, use “Adicionar à Tela de Início” e ative notificações dentro do app instalado.
