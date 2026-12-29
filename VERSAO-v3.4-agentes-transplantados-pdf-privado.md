# v3.4 — Agentes transplantados, botão de importação fora, PDF do boletim privado

Status: liberada por Hard e publicada em 29/12/2026.
Cache-busting: v=20261229-1600.

## O que muda

1. **Aba Agentes exatamente como a interna.** A tela saiu de
   `App.tsx` para `client/src/AgentesScreen.tsx` (fonte única, sem
   mudar comportamento: crachás com as fotos voxel corretas dos 5
   funcionários, conselho de planejamento, síntese). O bundle do
   externo compila esse mesmo arquivo — a reimplementação antiga
   (`js/agentes.js` com avatares SVG desenhados + `css/agentes.css`)
   foi apagada. A consulta do conselho no externo continua sendo o
   motor local de regras (sem IA externa, sem custo), agora só motor:
   `js/agentes-motor.js`, adaptado ao mesmo formato da consulta
   interna. Nenhum dado embutido no bundle; os dados vêm do Supabase
   atrás do login.
2. **Agência recompilada da fonte atual**: entram os eventos raros
   (1 a cada 15–20 min: música, espreguiçar, bocejo, celular, assobio,
   fumacinha do café, avião de papel) e as gavetas das mesas viradas
   para o funcionário. Bundle renomeado: `js/interno.js` +
   `css/interno.css` (Agência + Agentes).
3. **Botão "Atualizar com o painel interno" removido**, com todo o
   caminho de importação do seed (botão, importação automática com
   banco vazio e textos que apontavam para ele). Não tinha mais
   usabilidade: o arquivo de importação saiu do ar por segurança em
   29/12/2026 e os dados vivos estão no Supabase.
4. **PDF do boletim atrás do login.** Bucket privado `boletins` no
   Supabase Storage + coluna `pdf_path` na edição. Na aba Boletim,
   quem está logado e autorizado abre o PDF embutido e baixa por URL
   assinada temporária (1h), gerada na hora; sem login o arquivo não
   existe para a internet. Editor/admin tem botão "Enviar PDF desta
   edição" / "Trocar PDF" na própria aba. Saiu qualquer uso de
   `pdf_url` público. SQL em `sql/boletins-pdf-storage.sql` (e já
   incorporado ao `sql/schema.sql` para instalação nova).

## O que Hard precisa fazer (passo a passo)

1. **Rodar o SQL uma vez** (cria o armazenamento privado):
   Supabase → projeto do painel → **SQL Editor** → **New query** →
   colar o conteúdo de `sql/boletins-pdf-storage.sql` → **Run**.
   Esperado: sem erro; a conferência no fim do arquivo mostra
   `boletins | false` (bucket privado).
2. **Liberar a v3.4** para subir ao link externo (publicação é do
   Muse, só com a liberação).
3. **Enviar os PDFs das edições antigas** (opcional, quando quiser):
   logado no painel externo → aba **Boletim** → escolher a edição →
   **Enviar PDF desta edição** → selecionar o arquivo. Repete por
   edição; daí em diante a rotina do boletim pode gravar direto no
   bucket ao sincronizar.
   - Sem esse passo, a edição mostra os itens e o aviso de PDF ainda
     não enviado — nada quebra.

## Check local (antes de subir)

- Interno: build limpo após extrair AgentesScreen e mudar a leitura
  de resultados para a de hoje; auditoria na entrega.
- Externo: `bun build-agencia.mjs` recompilou Agência + Agentes da
  fonte interna; sintaxe de `js/interno.js`, `js/app.js` e
  `js/agentes-motor.js` conferida; motor do conselho executado em
  Node com dados vazios respondendo os 5 agentes; bundle sem seed,
  sem título de pauta e sem chave secreta (só a chave pública do
  config, por desenho); classes da aba Agentes presentes no CSS
  compilado; referências do index.html apontando para arquivos que
  existem.
- Limites honestos: login real, abertura do PDF assinado e upload
  só confirmam no navegador de Hard após o SQL e a publicação —
  localmente não há sessão do Supabase nem Chromium disponível.
  Se o bucket ainda não existir, a aba mostra o motivo e o arquivo
  SQL a rodar, sem tela morta.
- Publicação: index.html, css/, js/ e este changelog; **nunca**
  `sql/seed-dados.json` (continua só local, fora do repositório).
