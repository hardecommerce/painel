# v3.2-efeitos — Agência abre sempre + efeitos

Status: liberada por Hard e publicada em 29/12/2026.
Fluxo de versões: só sobe com liberação de Hard.
Cache-busting: v=20261229-1500.

## Diagnóstico "a agência não abre"
Sem erro de rota/cache no código publicado (assets 200, login cai
no modo Agência). Causas prováveis no navegador de Hard, corrigidas:
1. Cena pesada (sombra 2048, pixelRatio até 1,5) travando a
   abertura — mesmo defeito corrigido no painel interno.
2. Sem watchdog: se o WebGL travasse/perdesse contexto, ficava
   tela creme morta ("Montando a Agência…" para sempre).
3. Cada render do app remontava a Agência inteira (destruir e
   reconstruir a cena), e sair para outra aba não liberava
   WebGL/RAF — vazamento de contexto a cada ida e volta.

## Correções de abertura
- Watchdog de 7s: cena não abriu → fallback legível com motivo,
  botão "Tentar abrir a cena de novo" e "Ir para o painel".
- webglcontextlost e erro de render → mesmo fallback, nunca
  tela morta.
- Mais leve: sombra 1024, pixelRatio até 1,25; qualidade cai
  para 1 e 0,85 e desliga sombra no extremo se o FPS não
  sustentar.
- app.js não remonta a Agência a cada render (setData no módulo
  já montado) e libera WebGL/RAF ao sair para outra aba.

## Fidelidade
- Fundo da cena no creme aprovado #f6e3c8, névoa mais longe,
  vinheta quente sutil sobre o stage.
- Movimento: balanço lateral de tronco (cadeira) somado a
  respiração, olhar, digitação, comportamentos por setor,
  piscada 180/360/180, gato e conversas-arco mantidos.

## Efeitos (liquid glass preto/vermelho #DA0C18)
- Botões: hover com elevação + brilho vermelho, press com
  escala, foco visível com anel vermelho; primário com glow.
- Abas: hover eleva, ativa com sublinhado vermelho animado.
- Transição Agência↔Painel e entre abas: entrada suave
  (fade + subida) a cada render; cards entram em cascata.
- Cards/pautas/scores: hover com elevação e sombra; modal com
  pop, backdrop com fade, toast desliza, logo e telas de
  acesso com entrada suave, inputs com anel de foco.
- Agência: cartão entra suave, controles circulares com hover
  escala+brilho e press, notificação e faixa elevam no hover.
- prefers-reduced-motion: efeitos de UI desligados (a vida da
  cena segue a definição de Hard).

## Check
- node --check em app/agencia/agentes/config: OK.
- Servido local: página, CSS, JS e vendor 200.
- Varredura: nenhum número de rede embutido nos arquivos.
- Limites honestos: WebGL e login real só confirmam no
  navegador de Hard; se a Agência ainda não abrir para ele,
  o fallback agora mostra o motivo na tela — foto disso fecha
  o diagnóstico. Fidelidade fina segue ajuste com ele olhando.
