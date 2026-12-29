# v3.1-fidelidade — Agência igual ao interno + Descartados em ordem

Status: publicada após liberação explícita de Hard para esta leva
(29/12/2026). Depois desta versão, volta o fluxo de versões:
testar antes, liberar para subir.

## Divergências encontradas (interno/referências x v3.0)
1. Câmera longe e alta: funcionários pequenos, cena "maquete distante";
   referência é diorama frontal levemente elevado, personagens grandes.
2. Cabeça/tronco/gato em caixa arredondada lisa (boneco), enquanto a
   ilustração de Hard é voxel de verdade: cubinhos com tons variados,
   cabelo em camadas finas, cabeça ~1/3, olhos verticais grandes com
   brilho, sobrancelha marcada, bochecha e boca em arco.
3. Luz estourada (hemisfério+sol+fill+point+ACES 1,12) lavando a
   paleta creme/madeira; Lambert chapado, sem âncora de sombra de
   contato — objetos flutuando sobre o piso.
4. Movimento tímido: respiração/digitação quase imperceptíveis.
5. Notificações empilhadas (2 visíveis) cobrindo o lado direito da cena.
6. Descartados sem ordem nem data do descarte.

## Correções
- Câmera mais perto e baixa nos 3 enquadramentos (desktop fov 37,
  y 7,3, z 18,4); frente escala 1,13–1,15, fundo 1,03.
- voxelBlock: cabeça, tronco e gato (corpo/peito/cabeça) em grade de
  cubinhos 0,155 com 3 tons; cabelo com cubinhos 0,152 (antes 0,215)
  em camadas; olhos 0,27x0,44 com brilho maior; sobrancelhas mais
  marcadas. Piscada 180/360/180 e arco de olho fechado mantidos.
- Material MeshStandardMaterial fosco (roughness ~0,94), luz quente
  rebalanceada (hemisfério 0,58, sol 1,12, exposição 1,02), sombras
  PCFSoft com normalBias e sombras de contato suaves sob mesas, sofá,
  café e gato. Parede creme com xadrez mais sutil.
- Movimento mais perceptível: respiração 0,045 + balanço de tronco,
  olhar mais amplo, digitação 0,075; comportamentos por setor,
  conversas-arco, gato (dormindo ❤️/💤 + ronrono real; sentado miado
  real, nunca sono) e tela cheia nativa mantidos.
- Notificação: 1 visível por vez, resto na fila (+n).
- Descartados filtrados na ordem do descarte, MAIS RECENTE PRIMEIRO,
  com data/hora em cada card. Carimbo novo payload.discarded_at ao
  descartar/excluir/mover para descartada (Reabrir limpa). Registros
  antigos sem carimbo: payload.interno.updatedAt (última atualização
  no interno), rotulado "última atualização"; depois updated_at.
  Mesma regra vale para o espelho interno quando aplicado lá.
- Cache-busting v=20261229-1400.

## Check
- node --check em app/agencia/agentes/config: OK.
- Servido local: página, JS, CSS, vendor e seed 200.
- Ordem dos 5 descartados do seed conferida por updatedAt desc.
- Limite honesto: WebGL bloqueado neste ambiente (Chromium por
  política) e artifact.inspect do interno estourou o tempo; cena
  renderizada, som do gato e tela cheia confirmam no navegador de
  Hard. Fidelidade fina de tom/proporção: ajuste com ele olhando.
