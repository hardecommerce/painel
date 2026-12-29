# v3.0-espelho — painel externo igual ao interno (NÃO PUBLICADA)

Status: pronta localmente, aguardando teste e liberação explícita de Hard.
Regra de versionamento (29/12/2026): só sobe para hardecommerce.github.io/painel após liberação dele.

## Por que esta versão existe
Hard rejeitou a v2.0-agencia: a Agência externa tinha sido refeita em canvas 2D
imitando voxel e "não está nem de longe perto" do painel interno. Pedido:
instalar exatamente o que está no painel interno, em vez de refazer.

## Limite honesto sobre "exatamente o código interno"
O código-fonte do artefato interno (React/TS: App.tsx, Agencia3D.tsx,
agencyChat.ts, theme.css + assets) não é extraível pelas ferramentas
disponíveis: o builder do artefato é fechado, não há exportação de um
web_fullstack e a inspeção só lê/renderiza, sem entregar os arquivos.
Portanto esta versão NÃO é transplante literal de código. É reconstrução
fiel a partir da inspeção completa do interno (estrutura, cena, timings,
regras e dados conferidos: 62 pautas, 52 itens, 15 edições, 28 leituras,
25 stories, 17 conteúdos), com a mesma tecnologia da cena (Three.js/WebGL
real) e a camada de dados trocada para Supabase + login Google + papéis +
Acessos Liberar/Bloquear, que só existem no externo.

## O que muda vs v2.0-agencia
- Agência refeita em 3D WebGL real (Three.js r149 vendorizado em
  js/vendor/three.min.js, sem CDN): geometria voxel mesclada (~57 mil
  triângulos, 113 meshes), caixas arredondadas, sombras PCFSoft, ACES,
  pixelRatio adaptativo. Canvas 2D só para texturas (plaquinhas/logo/
  madeira/dashboard), nunca para desenhar a cena.
- Dois modos como no interno: login abre direto na Agência (creme
  #f6e3c8, cartão 28px 16/9 desktop e 4/3 mobile, controles circulares
  creme/madeira 44px); Painel preto liquid-glass com cabeçalho sticky
  (logo, Agência, Sino, Atualizar agora com trava de 15 min, + Nova pauta)
  e abas Hoje · Pautas · Agentes · Calendário · Estatísticas · Boletim ·
  Acessos (extra do externo, só admin). Agência não é mais aba.
- Cena: frente Social/Comercial/Gestão de Ads, fundo Publicitário/Dados
  um degrau acima; plaquinhas SOCIAL MEDIA, PUBLICITÁRIO, COMERCIAL,
  DADOS, GESTÃO ADS; headset grafite com espumas #DA0C18; parede com logo
  original, gráfico, coração voxel, relógio real, quadro 9 post-its,
  dashboard, prateleiras, trepadeiras, lambris sálvia; café com 1 máquina,
  lounge, estantes, cavalete, caixas, cactos. Sem bandeirinhas,
  micro-ondas ou luminárias.
- Vida: comportamentos por setor dessincronizados, piscada 180/360/180,
  câmera em 3 enquadramentos por aspect, conversas WhatsApp como arcos de
  dados reais (1ª ~6,2s, digitando até 4s, mensagem ~8s, pausa
  18,5–30,8s, balão cargo+texto+✓✓), notificações creme 300px no canto
  inferior direito com clique abrindo o card destacado, faixa pílula
  alternando 7s com redes ▲▼ e Última atualização (America/Sao_Paulo).
- Gato: só dormindo (barriguinha respirando, ronrono real 5s ganho 0,95,
  alterna ❤️/💤) e sentado (rabo balançando, miado real ganho 0,65,
  emojis variados, nunca sono); alterna 16–25s, clique sem botão, som
  recomeça a cada clique, ♪ subindo.
- Abas espelhadas: Hoje (hero Decisão do dia, Instagram 6 scores,
  próximos 7 dias, aprovação, travados, stories, leitura 24h/72h/7d),
  Pautas (Central com filtros, fluxo 4 colunas Postada só da semana,
  sugestão seg/qua/sex sem feriado nem após prazo, excluir nas colunas do
  meio, editor modal completo com checklist), Agentes (crachás
  HARD-SM-01…GA-05, conselho com divergência e síntese), Calendário
  (grade, agenda, alertas, saídos, stories, sem data), Estatísticas
  (semana x semana 9 métricas, ranking por views, histórico sparklines),
  Boletim (acervo, itens com Leitura para a HARD), Acessos
  (Liberar/Bloquear um clique, admin não se remove).
- Vermelho oficial #DA0C18 mantido (interno ainda usa #fe0411 no código;
  decisão declarada, trocar é uma variável).
- Cache-busting v=20261229-1320.

## Adaptações declaradas (interno → externo)
1. Dados: banco do artefato → Supabase (sessão do usuário, RLS por papel);
   importação automática idempotente do seed na primeira entrada do admin.
2. Login Google + papéis admin/editor/leitor + aba Acessos: só no externo.
3. PDFs do boletim ainda não migrados: sem pdf_url, a aba mostra aviso
   honesto; com pdf_url, Baixar + visualizador 70vh funcionam.
4. "Abrir conversa do criativo" copia o briefing (externo não abre chat).
5. Agentes: motor local determinístico sobre dados reais (sem IA externa).
6. Fallback sem WebGL: cena estática DOM + selo, em vez da imagem
   agencia-bg.webp do interno.
7. Assets staff-*.png/cat.png do interno não transplantados; crachás e
   gato desenhados no mesmo estilo voxel.

## Check feito antes de entregar
- Sintaxe JS (node --check) em app/agencia/agentes/config/three: OK.
- Simulação jsdom + Supabase mockado + seed real: 39 verificações
  (admin/editor/leitor/negado, importação idempotente, aprovar/mover/
  excluir, checklist, crachás, abas, Acessos liberar/bloquear): todas OK.
- Lógica da Agência em Node com seed: 44 arcos de dados reais,
  notificações com pautaId, faixa sem número inventado, piscada e diff OK.
- Rasterização estrutural da geometria real (z-buffer) 16/9 e 4/3:
  planos, headset, óculos, oclusão das mãos e plaquinhas conferidos;
  correções aplicadas a partir dela.
- Servido local: página, CSS, JS, vendor, áudio, logo e seed todos 200.

## Limites que só o navegador de Hard confirma
- Cena renderizada com texturas/sombras/ACES reais (WebGL bloqueado no
  ambiente de teste), som do gato, tela cheia cobrindo o monitor,
  legibilidade das plaquinhas no celular e login real no Supabase.
- Fidelidade fina de proporções/tons reconstruída da especificação e das
  folhas de personagens; ajuste de gosto só com Hard olhando a versão.

## Como liberar
Hard testa e, liberando explicitamente, é um único push desta pasta para
hardecommerce/painel (branch main) com cache-busting novo. Nada foi
publicado nesta versão.
