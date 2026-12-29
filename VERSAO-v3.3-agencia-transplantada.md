# v3.3-agencia-transplantada — exatamente a Agência daqui, lá

Status: liberada por Hard em 29/12/2026 e publicada no link externo.
Fluxo de versões: só sobe com liberação de Hard.
Cache-busting: v=20261229-1530.

## A forma encontrada (rota 2 de ROTA-AGENCIA-EXATA.md)
Não é reconstrução nem imitação: é o **mesmo código** da Agência
interna compilado para o externo.

- Interno: a tela Agência saiu de `App.tsx` para
  `client/src/AgenciaScreen.tsx` (casca + tela cheia + cena 3D +
  faixa de dados + notificações no canto + conversas WhatsApp +
  gato clicável com os áudios reais), sem mudar comportamento;
  tipos/ajudantes compartilhados em `client/src/painelShared.tsx`.
  O painel interno renderiza esse componente.
- Externo: `client/src/agenciaExternaEntry.tsx` compila o mesmo
  `AgenciaScreen` (React + Three.js da mesma versão do interno)
  num bundle único. A única adaptação é o adaptador de dados:
  linhas do Supabase (colunas do externo + `payload.interno`, que
  já guardava a linha interna completa) viram o mesmo formato
  `Data` do `getDashboard` interno. Nenhum dado embutido no bundle;
  os números vêm do Supabase atrás do login, como antes.
- CSS: utilitários Tailwind das classes da tela (sem preflight
  global) + regras da Agência do `theme.css` interno, escopados em
  `.hard-agencia-interna` para não vazar para o resto do painel.
  Correção incluída: o `.hidden !important` do CSS externo matava
  os itens responsivos da faixa (métricas extras e pontinhos);
  dentro da Agência vale o comportamento do Tailwind interno.
- Saíram a reconstrução antiga inteira: `js/agencia.js`,
  `css/agencia.css`, `js/vendor/three.min.js`, `js/gato-audio.js`.
- Entram: `js/agencia-interna.js` e `css/agencia-interna.css`.
  Logo original, fundo de reserva e áudios reais do gato vão
  embutidos no bundle como data URL (plugin em `build-agencia.mjs`),
  porque o conector GitHub só publica texto e binário solto não sobe.
- Atualizar a Agência lá no futuro = rodar `bun build-agencia.mjs`
  nesta pasta (recompila da fonte interna), testar e publicar com
  liberação. Nunca editar o bundle à mão.

## Check local (antes de subir)
- Interno: `tsc` limpo após a extração; auditoria do painel interno
  na entrega desta versão.
- Externo local (Chromium headless, dados reais do seed só no teste,
  página de teste fora da publicação): cena 3D abre no desktop e no
  celular idêntica à captura interna (personagens, plaquinhas, logo,
  gato, controles, faixa com métricas e pontinhos, notificação
  urgente no canto com fila), clique no gato responde (emoji +
  som recomeçando), fechar aviso avança a fila, botão Painel navega,
  sair e voltar (unmount/remount) libera e reconstrói o WebGL sem
  erro de página.
- Limites honestos: login real, tela cheia nativa e som do gato só
  confirmam no navegador de Hard após publicar (no teste local via
  arquivo, o fetch dos MP3 é bloqueado por CORS de `file://`; no
  GitHub Pages é mesma origem). Se algo falhar lá, a tela mostra o
  motivo com botão para o painel — nunca tela morta.
- Publicação: index.html, css/, js/ e este changelog; **nunca**
  `sql/seed-dados.json`
  (continua só local, fora do repositório, como na limpeza de
  29/12/2026) nem página de teste.
