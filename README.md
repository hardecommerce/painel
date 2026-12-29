# Painel de Pautas Hard — externo

GitHub Pages (vitrine) + Supabase gratuito (login Google, banco, papéis).
Custo zero. Fase 1: login + papéis, aba Hoje resumida, aba Pautas funcional.
As demais abas (Calendário, Boletim, Estatísticas, Agentes, Agência) entram
nas fases seguintes.

## Passo a passo para o Hard (uma vez só, ~15 min)

### 1. Criar o projeto Supabase (grátis, sem cartão)
1. Acesse https://supabase.com e entre com a conta Google do escritório.
2. **New project** → nome `painel-hard`, senha do banco forte (guarde no
   cofre de senhas; não cole no chat), região **South America (São Paulo)**.
3. Espere o projeto subir.

### 2. Rodar o schema
1. No projeto: **SQL Editor → New query**.
2. Cole o conteúdo inteiro de `sql/schema.sql` e clique **Run**.
3. Isso cria tabelas, RLS, papéis e já deixa `escritorio@hardads.com.br`
   como **admin**. Para liberar a equipe depois:
   **Table Editor → profiles → Insert row** com e-mail e papel
   (`editor` ou `leitor`).

### 3. Criar o login Google (OAuth)
1. Acesse https://console.cloud.google.com → crie/selecione um projeto
   (ex.: `painel-hard`).
2. **APIs e serviços → Tela de consentimento OAuth**: tipo **Externo**,
   nome do app `Painel Hard`, e-mail de suporte do escritório. Salve.
3. **Credenciais → Criar credenciais → ID do cliente OAuth → Aplicativo da Web**:
   - Origens JavaScript autorizadas: `https://hardecommerce.github.io`
   - URIs de redirecionamento autorizados:
     `https://SEU-PROJETO.supabase.co/auth/v1/callback`
     (troque SEU-PROJETO pelo identificador do seu projeto Supabase,
     visível em **Settings → API → Project URL**)
4. Copie **Client ID** e **Client Secret**.

### 4. Ligar o Google no Supabase
1. No Supabase: **Authentication → Providers → Google** → ative e cole
   Client ID e Client Secret do passo anterior. Salve.
2. **Authentication → URL Configuration**:
   - Site URL: `https://hardecommerce.github.io/painel/`
   - Redirect URLs: adicione `https://hardecommerce.github.io/painel/`
     e, para teste local, `http://localhost:8080/`

### 5. Me passar as chaves públicas
Em **Settings → API**, copie **Project URL** e **anon public key** e me
passe aqui no chat (são públicas por desenho; quem protege os dados é o
RLS). **Nunca** passe a `service_role key` nem a senha do banco no chat —
essas ficam no cofre e eu peço pelo fluxo seguro quando as rotinas forem
ligadas.

## Publicação (eu faço)
Com URL + anon key em mãos:
1. Preencho `js/config.js`.
2. Crio o repositório `hardecommerce/painel` e publico esta pasta no
   GitHub Pages → `https://hardecommerce.github.io/painel/`.
3. Migro os dados atuais do painel interno (pautas, boletins, leituras).
4. Ligo as rotinas (boletim 9h, varreduras 13h/15h, refresh 30 min) para
   gravarem no Supabase com a service_role guardada no cofre.

## Papéis
- **admin** — tudo, inclusive gerenciar acessos e apagar de vez.
- **editor** — lê, cria, edita e move pautas; exclui nas colunas do meio
  (vira descartada, não reoferecida).
- **leitor** — só lê.
Toda ação de pauta fica no `audit_log` (quem fez o quê).

## Vigia do plano gratuito
O Supabase free pausa o projeto após ~7 dias sem atividade. As rotinas
diárias gravando nele mantêm o projeto acordado; além disso deixo uma
checagem periódica. Se pausar, basta **Resume project** no painel do
Supabase — dados e configurações voltam como estavam.

## Teste local
```
cd painel-externo && python3 -m http.server 8080
```
Abra http://localhost:8080 — sem `config.js` preenchido, mostra
"Configuração pendente" (não quebra).

## Acessos e solicitações

- Quem loga com Google sem estar autorizado gera automaticamente uma
  **solicitação pendente** (tabela `access_requests`) e vê
  "Solicitação enviada, aguarde liberação".
- O admin decide na aba **Acessos** do painel: **Liberar** (escolhendo
  admin/editor/leitor, padrão editor) ou **Bloquear**, um clique cada.
  Bloqueado não gera solicitação nova a cada login; só volta se o admin
  liberar na seção Bloqueados.
- Na mesma aba o admin libera um e-mail direto, troca papel,
  ativa/desativa e remove acessos. O admin não consegue se desativar,
  se remover nem mudar o próprio papel.
- Para ativar as solicitações num banco já existente, rode uma vez
  `sql/acessos-solicitacoes.sql` no SQL Editor do Supabase
  (idempotente). Instalações novas já ganham pelo `sql/schema.sql`.
