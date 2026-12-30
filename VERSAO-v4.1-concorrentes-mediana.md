# v4.1 — Concorrentes hoje, mediana e retenção (30/12/2026)

Status: liberada por Hard em 30/12/2026 ("Corrija tudo") e publicada
no mesmo dia. Cache-busting: v=20261230-1610.

## O que muda

Mesmo método da v4.0: bundle compilado do `App.tsx` real do painel
interno (`build-painel.mjs`), só a camada de dados muda
(`src/apiExterna.ts` → Supabase atrás do login). Entram os itens 1 e
2 aprovados por Hard e as correções da conferência:

1. **Estatísticas**: snapshots 24h/72h/7 dias com múltiplo da mediana
   da própria Hard na mesma janela (verde acima de 1,0×, n da base
   declarado, mediana excluindo o próprio post) e cadeia de retenção
   por post (skip 3s → tempo assistido → saves+shares → novos
   seguidores) com elo fraco destacado, só com dado real.
2. **Hoje**: box "Concorrentes hoje" com posts dos 14 Tier 1 de
   hoje/ontem, formato, engajamento público e outlier destacado;
   empresa/fundador/collab em linhas separadas, nunca somados;
   cobertura parcial declarada (Tier 1 sem registro e ausência de
   fundador/collab ditas na tela, sem afirmar que não postou).
3. **Dedupe reforçado** de virais e concorrentes no adaptador
   externo, igual ao interno: link normalizado ou perfil + data +
   núcleo do título (sufixo ignorado); descartado não é reoferecido.
4. **Tabela nova** `competitor_posts`: `sql/v4.1-concorrentes.sql`.
   Sem rodar o SQL, o painel abre normal com o box vazio e avisa o
   passo que falta ao tentar registrar. O sincronizador
   (`sync/sync_dados.py`) passou a levar `competitor_posts` do
   snapshot, com dedupe por source_ref, sem derrubar o resto se a
   tabela ainda não existir.

## O que Hard precisa fazer

1. Rodar `sql/v4.1-concorrentes.sql` uma vez no Supabase (projeto
   **painel** → SQL Editor → New query → colar → Run). Conferência
   mostra a tabela com `rls = true`.
2. Conferir no navegador: login na Agência, box Concorrentes hoje
   na Hoje, múltiplo da mediana e cadeia de retenção em Estatísticas.

## Check local (antes de subir)

- Build da fonte única; textos novos presentes no bundle
  ("Concorrentes hoje", mediana com n, elo fraco, cobertura/sem
  registro); sem seed, sem título de pauta, sem chave secreta.
- Sintaxe do shell conferida; cache-busting novo no index.html.
- Limites: login real, cena, som do gato, tela cheia e PDF assinado
  só confirmam no navegador de Hard. Nunca publicar
  `sql/seed-dados.json` (só local).
