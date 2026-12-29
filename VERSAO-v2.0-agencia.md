# v2.0-agencia — pronta localmente, NÃO publicada

Status: aguardando teste no painel interno e liberação explícita de Hard.
O link externo (hardecommerce.github.io/painel) segue na versão anterior até a liberação; ao liberar, é um único push desta pasta para hardecommerce/painel.

## O que muda
- Estrutura das abas espelhada do painel interno: Hoje com hero Decisão do dia; Pautas Central + fluxo 5 colunas + Leitura de resultados + Descartados/Reabrir + sugestão de dia seg/qua/sex; Calendário navegável; Estatísticas com box 24h/72h/7d, ranking por views, sparklines e barras verde/vermelha; Boletim acervo sem destaque após aberta. Posições de botões, Archivo, liquid glass, vermelho oficial #DA0C18.
- Login autorizado abre direto na Agência.
- Agência voxel completa: 5 funcionários com comportamentos próprios, plaquinhas creme/madeira, logo oficial sem bandeirinhas, decoração rica, notebooks só com H, headset do Comercial preto/chumbo com espumas vermelhas, gato só dormindo/sentado com áudios reais (ronronar 5s ❤️/💤 só dormindo; miado suave, nunca sono sentado; som recomeça a cada clique, sem botão), conversas WhatsApp em arcos de dados reais (digitando, cargo+texto+✓✓), notificações por setor no canto inferior direito, faixa de dados + Última atualização, Painel e Tela cheia nativa.
- Agentes: crachás voxel dos 5 + conselho com posição/recomendação/risco/evidência, divergência e síntese; ninguém aprova/cria/publica.

## Check feito
Sintaxe de todo JS; simulações locais com Supabase mockado + seed real (login→Agência, abas, aprovar com sugestão de data, agentes 6 cenários, 44 arcos de conversa, notificações, gato base64 idêntico aos MP3); rasterização da cena corrigindo plaquinhas/profundidades.

## Falta confirmar no navegador de Hard (antes de liberar)
Visual renderizado da Agência/Agentes, som do gato, tela cheia nativa cobrindo o monitor, login real contra Supabase.
