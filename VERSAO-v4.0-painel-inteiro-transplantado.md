# v4.0 — Painel interno inteiro transplantado (todas as atualizações de 30/12/2026)

Status: liberada por Hard em 30/12/2026 ("Já sobe tudo até aqui para o
externo") e publicada no mesmo dia.
Cache-busting: v=20261230-1600.

## O que muda

1. **O externo virou o interno exatamente.** Até a v3.4 só a Agência e
   a aba Agentes eram transplante; Hoje, Pautas, Calendário,
   Estatísticas e Boletim eram um espelho refeito (`js/app.js`), que
   não acompanhava as mudanças do interno. Agora o bundle
   (`js/interno.js` + `css/interno.css`) compila o `App.tsx` real do
   painel interno, da fonte única, com `build-painel.mjs`. Login abre
   direto na Agência, como no interno.
2. **Entram todas as atualizações estruturais de 30/12/2026**: passo 1
   (boxes sem valor fora), reorganização (leituras só em Estatísticas,
   ranking Top 10, histórico por rede, histórico do conselho, box
   "Viralizou ontem"), snapshots fixos 24h/72h/7 dias congelados,
   abas por rede em Estatísticas, pacote 1 de cortes seguros, pacote 2
   (só botão Descartar, descartados agrupados por mês colapsado,
   busca local menor), Diagnóstico removido do editor, busca global
   minimalista ao lado da aba Boletim, lixeira branca, fim do cinza
   com letra vermelha e PDF do boletim exibido igual ao download
   (mesmo arquivo, visualizador real do interno).
3. **Só a camada de dados muda** (`src/apiExterna.ts`): as mesmas
   chamadas que no interno vão ao servidor leem/gravam no Supabase
   atrás do login, com papéis admin/editor/leitor travados por RLS.
   Leitor vê tudo e não altera; excluir pauta de oportunidade registra
   o descarte (não reoferece); janela de snapshot registrada nunca é
   sobrescrita. A consulta do conselho continua o motor local de
   regras (`js/agentes-motor.js`, sem IA externa e sem custo) e agora
   grava no histórico.
4. **Shell do externo enxuto** (`js/app.js` + `index.html`): login
   Google, solicitação de acesso, chip discreto com usuário/papel,
   Acessos (só admin, com badge de solicitações) e envio/troca do PDF
   do boletim para o bucket privado. O PDF abre e baixa por URL
   assinada temporária, só para logado autorizado — nunca público.
5. **Tabelas novas** para o box Viralizou ontem e o histórico do
   conselho: `sql/v4-virais-conselho.sql`. Sem rodar o SQL, o painel
   abre normal com esses dois lugares vazios e avisa o passo que
   falta ao tentar registrar. O sincronizador de dados
   (`sync/sync_dados.py`) passou a levar virais e histórico do
   conselho do snapshot, com dedupe, sem derrubar o resto se a tabela
   ainda não existir.

## O que Hard precisa fazer (passo a passo)

1. **Rodar o SQL uma vez** (cria as tabelas de virais e do conselho):
   Supabase → projeto do painel → **SQL Editor** → **New query** →
   colar o conteúdo de `sql/v4-virais-conselho.sql` → **Run**.
   Esperado: sem erro; a conferência no fim mostra as duas tabelas
   com `rls = true`. (Os SQLs anteriores continuam valendo:
   `sql/acessos-solicitacoes.sql` e `sql/boletins-pdf-storage.sql`,
   se ainda não foram rodados.)
2. **Conferir no seu navegador**: login caindo na Agência, cena igual
   à interna, gato com som, tela cheia, abas Hoje/Pautas/Agentes/
   Calendário/Estatísticas/Boletim iguais às do interno, busca ao
   lado de Boletim, descartados por mês e PDF do boletim abrindo.
3. **Reconectar a credencial do Supabase no cofre** (pendência já
   conhecida, separada desta versão): placement `custom_header:apikey`,
   reentrando a chave só no cofre. Sem isso, os dados novos do interno
   (boletim de 30/12, pautas do Hub, virais) não sobem sozinhos — a
   estrutura nova já está no ar, os dados são os que já estavam no
   Supabase.

## Check local (antes de subir)

- Build da fonte única com `bun build-painel.mjs`: bundle sem seed,
  sem título de pauta, sem chave secreta (só a publishable do config,
  por desenho); classes e textos das telas novas presentes no bundle
  e no CSS compilados.
- Adaptador testado com Supabase simulado: pauta descartada com data,
  snapshot congelado não sobrescreve, reabrir limpa o descarte, PDF
  por URL assinada, virais/conselho vazios sem tabela, conselho
  respondendo pelo motor local.
- Shell conferido por sintaxe; referências do index.html apontando
  para arquivos que existem, com cache-busting novo.
- Limites honestos: sem Chromium/sessão Supabase neste ambiente —
  login real, cena, som do gato, tela cheia e PDF assinado só
  confirmam no navegador de Hard. Publicação: index.html, css/, js/,
  src/, build-painel.mjs, sql/ (sem seed) e este changelog; **nunca**
  `sql/seed-dados.json` (continua só local, fora do repositório).
