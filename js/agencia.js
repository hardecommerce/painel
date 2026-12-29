/* ============================================================
   Agência Hard — cena 3D voxel REAL (WebGL / Three.js)
   ------------------------------------------------------------
   Reconstrução da Agência interna aprovada para o painel
   externo. Nada de canvas 2D fingindo voxel: geometria 3D de
   verdade (caixas voxel mescladas em BufferGeometry, luz e
   sombra reais, profundidade real — mãos atrás do notebook,
   plaquinhas inclinadas, gato clicável por raycast).

   Three.js r149 vendorizado em js/vendor/three.min.js
   (baixado do CDN oficial jsDelivr, pacote three@0.149.0) e
   carregado SOB DEMANDA no mount — index.html/app.js não
   precisam de <script> novo. O áudio do gato
   (js/gato-audio.js, base64) só carrega no clique no gato.
   Se WebGL falhar, cai para um fallback DOM legível.

   Integração:
     HardAgencia.mount(el, ctx)   // idempotente: remontar no
                                  // mesmo/novo elemento cancela
                                  // RAF/listeners/WebGL anteriores
     HardAgencia.setData(ctx)
     HardAgencia.unmount()
   ctx = { pautas, readings, bulletinEditions, bulletinItems,
           stories, profiles, accessRequests, lastUpdate,
           onNavigate(tab), role }
   ============================================================ */
(function (global) {
  'use strict';

  var SECTORS = {
    social:       { label: 'Social Media',       color: '#ec5f8f' },
    publicitario: { label: 'Publicitário',       color: '#e8b34b' },
    comercial:    { label: 'Comercial',          color: '#3ecf8e' },
    dados:        { label: 'Consultor de Dados', color: '#5aa2e8' },
    ads:          { label: 'Gestão de Ads',      color: '#DA0C18' }
  };

  function arr(v) { return Array.isArray(v) ? v : []; }
  function str(v) { return v == null ? '' : String(v); }
  function trunc(s, n) {
    s = str(s).replace(/\s+/g, ' ').trim();
    return s.length > n ? s.slice(0, n - 1).trim() + '…' : s;
  }
  function fmtNum(v) {
    if (v == null || v === '' || isNaN(Number(v))) return null;
    return Number(v).toLocaleString('pt-BR');
  }
  function hash(s) {
    var h = 0; s = str(s);
    for (var i = 0; i < s.length; i++) h = ((h << 5) - h + s.charCodeAt(i)) | 0;
    return Math.abs(h);
  }
  function pick(list, seed) { return list[hash(seed) % list.length]; }
  function stageLabel(s) {
    return { materiais: 'na Central', aprovadas: 'aprovada',
      em_producao: 'em produção', pronta: 'pronta para postar',
      postada: 'postada', descartada: 'descartada',
      stand_by: 'em stand by' }[s] || str(s);
  }
  function priorityLabel(p) {
    return { urgente: 'urgente', alta: 'alta', media: 'média',
      baixa: 'baixa' }[p] || str(p);
  }
  function networkLabel(n) {
    var k = str(n).toLowerCase();
    return { instagram: 'Instagram', tiktok: 'TikTok', youtube: 'YouTube',
      facebook: 'Facebook', x: 'X', twitter: 'X', linkedin: 'LinkedIn',
      whatsapp: 'WhatsApp' }[k] || (k ? k[0].toUpperCase() + k.slice(1) : 'Rede');
  }
  function networkColor(n) {
    return { instagram: '#d62976', tiktok: '#161616', youtube: '#ff0000',
      facebook: '#1877f2', x: '#161616', linkedin: '#0a66c2',
      whatsapp: '#25d366' }[str(n).toLowerCase()] || '#DA0C18';
  }
  function pautaKey(p) {
    return str(p && (p.id != null ? p.id : p.source_ref || p.title));
  }
  function isActivePauta(p) {
    return p && p.stage !== 'postada' && p.stage !== 'descartada';
  }
  function latestReadings(readings) {
    var byNet = {};
    arr(readings).forEach(function (r) {
      if (!r || !r.network) return;
      /* LinkedIn/WhatsApp retirados das redes acompanhadas */
      if (/^(linkedin|whatsapp)$/.test(str(r.network).toLowerCase())) return;
      var k = str(r.network).toLowerCase();
      var cur = byNet[k];
      var t = str(r.period_end || r.created_at || '');
      if (!cur || t > str(cur.period_end || cur.created_at || '')) byNet[k] = r;
    });
    return Object.keys(byNet).sort(function (a, b) {
      if (a === 'instagram') return -1;
      if (b === 'instagram') return 1;
      return a < b ? -1 : 1;
    }).map(function (k) { return byNet[k]; });
  }
  function readingDelta(readings, latest) {
    var prev = null;
    arr(readings).forEach(function (r) {
      if (!r || str(r.network).toLowerCase() !==
          str(latest.network).toLowerCase()) return;
      if (r === latest) return;
      var t = str(r.period_end || r.created_at || '');
      if (t && t < str(latest.period_end || latest.created_at || '') &&
          (!prev || t > str(prev.period_end || prev.created_at || ''))) prev = r;
    });
    if (!prev) return null;
    var d = {};
    ['followers', 'views', 'interactions', 'net_followers'].forEach(function (f) {
      if (latest[f] != null && prev[f] != null) {
        d[f] = Number(latest[f]) - Number(prev[f]);
      }
    });
    return Object.keys(d).length ? d : null;
  }

  /* Conversas: arcos começo/meio/fim nascidos de dados reais.
     Nenhum número inventado (só campos do ctx), título real
     citado, divergência por setor, conclusão própria de quem
     fecha. Sem dado real, sem conversa. */
  function arc(id, topic, msgs) {
    return { id: id, topic: topic,
      messages: msgs.map(function (m) {
        return { sector: m[0], text: m[1] };
      }) };
  }
  function buildArcs(ctx) {
    ctx = ctx || {};
    var arcs = [];
    var pautas = arr(ctx.pautas), items = arr(ctx.bulletinItems);
    var editions = arr(ctx.bulletinEditions), readings = arr(ctx.readings);
    var stories = arr(ctx.stories);

    items.slice(0, 14).forEach(function (it) {
      if (!it || !it.title) return;
      var t = trunc(it.title, 78);
      var id = 'boletim:' + (it.id != null ? it.id : it.title);
      var open = str(it.kind).toLowerCase() === 'descoberta'
        ? pick(['Olha o que apareceu no radar: “' + t + '”.',
                'Descoberta nova no boletim: “' + t + '”.'], id)
        : pick(['Saiu no boletim: “' + t + '”.',
                'Pauta do boletim na mesa: “' + t + '”.'], id);
      arcs.push(arc(id, 'boletim', [
        ['ads', open],
        ['dados', pick([
          'Antes de empolgar: isso tem número conferido ou é só manchete?',
          'Eu seguro a empolgação até ver a fonte primária disso.',
          'Vale, mas sem conferir taxa e prazo eu não assino embaixo.'], id + 'b')],
        ['social', pick([
          'Fechado: confiro a fonte primeiro e só vira criativo se o Hard aprovar.',
          'Então fica na Central aguardando a escolha do Hard, sem produzir antes.',
          'Combinado: nada de número sem conferência, e a decisão é do Hard.'], id + 'c')]
      ]));
    });

    pautas.filter(function (p) {
      return isActivePauta(p) &&
        (p.priority === 'urgente' || p.priority === 'alta');
    }).slice(0, 10).forEach(function (p) {
      var t = trunc(p.title, 74), id = 'pauta-prio:' + pautaKey(p);
      arcs.push(arc(id, 'pauta', [
        ['social', '“' + t + '” está ' + stageLabel(p.stage) +
          ', prioridade ' + priorityLabel(p.priority) + '.'],
        ['publicitario', pick([
          'Prioridade alta não é desculpa pra gancho fraco. O começo segura?',
          'Eu só empurro se a capa prender nos dois primeiros segundos.',
          'Urgência sem retenção vira view que não converte.'], id + 'b')],
        ['ads', pick([
          'Então a ordem é gancho forte, conta conferida e aprovação do Hard.',
          'Fechado: tratamos como ' + priorityLabel(p.priority) +
            ', mas quem libera a produção é o Hard.',
          'Seguimos a fila sem atropelar a aprovação.'], id + 'c')]
      ]));
    });

    pautas.filter(function (p) {
      return p && (p.stage === 'pronta' || p.stage === 'em_producao');
    }).slice(0, 8).forEach(function (p) {
      var t = trunc(p.title, 74), id = 'pauta-fluxo:' + pautaKey(p);
      arcs.push(arc(id, 'pauta', [
        ['publicitario', p.stage === 'pronta'
          ? '“' + t + '” está pronta para postar.'
          : '“' + t + '” está em produção.'],
        ['comercial', pick([
          'Pronta pra postar é ótimo, mas o CTA leva pra onde exatamente?',
          'Se o seller comentar, quem responde e com o quê?',
          'Beleza, mas eu quero o caminho do comentário até o diagnóstico claro.'], id + 'b')],
        ['social', pick([
          'Um CTA só, palavra-chave clara e resposta pronta antes de sair.',
          'Confiro legenda e CTA antes de qualquer publicação.',
          'Sai só com aprovação do Hard, sem inventar promessa no texto.'], id + 'c')]
      ]));
    });

    pautas.filter(function (p) {
      return p && p.stage === 'postada' && p.title;
    }).slice(0, 10).forEach(function (p) {
      var t = trunc(p.title, 70), id = 'postada:' + pautaKey(p);
      var r = (p.readings && (p.readings['7d'] || p.readings['72h'] ||
        p.readings['24h'])) || null;
      var views = r ? fmtNum(r.views != null ? r.views : r.Views) : null;
      arcs.push(arc(id, 'postagem', [
        ['dados', views
          ? '“' + t + '” fechou a leitura com ' + views + ' views.'
          : '“' + t + '” já saiu e está no calendário.'],
        ['social', pick([
          'View sozinha não me convence: salvou, compartilhou, comentou?',
          'Descoberta é uma coisa, conversão é outra. O que o resto diz?',
          'Eu olho retenção e comentário de seller antes de comemorar.'], id + 'b')],
        ['dados', pick([
          'Leitura completa em 24h, 72h e 7 dias antes de qualquer veredito.',
          'Sem fechar a janela, eu não cravo conclusão nenhuma.',
          'O aprendizado entra no próximo criativo, não no achismo.'], id + 'c')]
      ]));
    });

    latestReadings(readings).slice(0, 5).forEach(function (r) {
      var net = networkLabel(r.network);
      var id = 'leitura:' + str(r.network).toLowerCase() + ':' +
        str(r.period_end || r.id || '');
      var fol = fmtNum(r.followers), views = fmtNum(r.views);
      var d = readingDelta(readings, r), fact = null;
      if (d && d.followers != null && d.followers !== 0) {
        fact = net + ': ' + (fol ? fol + ' seguidores, ' : '') +
          (d.followers > 0 ? '+' : '') + fmtNum(d.followers) +
          ' na última leitura.';
      } else if (fol && views) {
        fact = net + ' na última leitura: ' + fol + ' seguidores e ' +
          views + ' views.';
      } else if (fol) {
        fact = net + ' está com ' + fol + ' seguidores na última leitura.';
      }
      if (!fact) return;
      arcs.push(arc(id, 'leitura', [
        ['dados', fact],
        ['ads', pick([
          'Seguidor que não vira conversa com seller é só número bonito.',
          'Eu quero saber quantos desses são lojistas de verdade.',
          'Alcance sem clique na bio não paga a conta do mês.'], id + 'b')],
        ['comercial', pick([
          'Então o próximo conteúdo precisa puxar comentário de quem vende.',
          'Conta com ferramenta entregue é o que traz seller pra conversa.',
          'Foco em retenção qualificada, não em view bruta.'], id + 'c')]
      ]));
    });

    if (editions.length && editions[0] && editions[0].title) {
      var ed = editions[0];
      arcs.push(arc('edicao:' + (ed.id != null ? ed.id : ed.edition_date),
        'boletim', [
          ['ads', 'Edição nova na mesa: ' + trunc(ed.title, 70) + '.'],
          ['dados', 'Oportunidade do ranking só vira pauta se fortalecer o planejamento.'],
          ['social', 'E uma por vez, na escolha do Hard. Nada de abrir frente nova.']
        ]));
    }

    stories.filter(function (s) { return s && s.title; }).slice(0, 4)
      .forEach(function (s) {
        var v = fmtNum(s.views);
        arcs.push(arc('story:' + (s.id != null ? s.id : s.title), 'postagem', [
          ['social', 'Story no ar: “' + trunc(s.title, 70) + '”' +
            (v ? ', com ' + v + ' views.' : '.')],
          ['comercial', 'Story bom é o que puxa resposta, não só o que passa na tela.'],
          ['social', 'Bastidor e gente real seguram a presença entre um post e outro.']
        ]));
      });

    return arcs;
  }

  /* Memória anti-repetição: não repete arco até esgotar o
     repertório; ao esgotar, zera evitando repetir o último. */
  function pickArc(arcs, memory, rand) {
    if (!arcs || !arcs.length) return null;
    rand = rand || Math.random;
    var fresh = arcs.filter(function (a) { return !memory.used[a.id]; });
    if (!fresh.length) {
      memory.used = {};
      fresh = arcs.filter(function (a) { return a.id !== memory.last; });
      if (!fresh.length) fresh = arcs;
    }
    var chosen = fresh[Math.floor(rand() * fresh.length) % fresh.length];
    memory.used[chosen.id] = true;
    memory.last = chosen.id;
    return chosen;
  }

  /* Notificações por setor — gatilhos reais do ctx. */
  function notif(id, sector, icon, text, tab, pautaId) {
    return { id: id, sector: sector, icon: icon, text: text, tab: tab,
      pautaId: pautaId != null ? pautaId : null,
      urgent: /^(urgente|acesso|teste):/.test(id) };
  }
  function todayStr(now) {
    var d = now ? new Date(now) : new Date();
    return d.getFullYear() + '-' +
      String(d.getMonth() + 1).padStart(2, '0') + '-' +
      String(d.getDate()).padStart(2, '0');
  }
  function pautaNotifs(pautas, onlyIds) {
    var out = [];
    arr(pautas).forEach(function (p) {
      if (!p || !p.title) return;
      var key = pautaKey(p);
      if (onlyIds && !onlyIds[key]) return;
      if (/TESTE\s*[—-]\s*notifica/i.test(p.title)) {
        out.push(notif('teste:' + key, 'publicitario', 'flag',
          trunc(p.title, 64), 'pautas', p.id));
        return;
      }
      if (isActivePauta(p) && p.priority === 'urgente') {
        out.push(notif('urgente:' + key, 'social', 'alert',
          'Pauta urgente: ' + trunc(p.title, 64), 'pautas', p.id));
      } else if (isActivePauta(p) && p.priority === 'alta') {
        out.push(notif('alta:' + key, 'social', 'flag',
          'Pauta de prioridade alta: ' + trunc(p.title, 60), 'pautas', p.id));
      }
      if (p.stage === 'pronta') {
        out.push(notif('pronta:' + key, 'publicitario', 'check',
          'Pronta para postar: ' + trunc(p.title, 60), 'pautas', p.id));
      }
    });
    return out;
  }
  function accessNotifs(ctx, onlyEmails) {
    if (!ctx || ctx.role !== 'admin') return [];
    return arr(ctx.accessRequests)
      .filter(function (r) {
        return r && r.status === 'pending' &&
          (!onlyEmails || onlyEmails[str(r.email).toLowerCase()]);
      })
      .map(function (r) {
        return notif('acesso:' + str(r.email).toLowerCase(), 'comercial',
          'user', 'Solicitação de acesso pendente: ' +
            trunc(r.name || r.email, 48), 'acessos');
      });
  }
  function bulletinNotif(ctx, today) {
    var ed = arr(ctx && ctx.bulletinEditions).filter(function (e) {
      return e && str(e.edition_date).slice(0, 10) === today;
    })[0];
    if (!ed) return null;
    return notif('boletim:' + today, 'ads', 'news',
      'Boletim de hoje já saiu: ' + trunc(ed.title, 56), 'boletim');
  }
  function readingNotifs(ctx, prevCtx, today) {
    var out = [];
    latestReadings(ctx && ctx.readings).forEach(function (r) {
      var net = networkLabel(r.network);
      var key = str(r.network).toLowerCase() + ':' +
        str(r.period_end || r.id || '');
      if (prevCtx) {
        var known = arr(prevCtx.readings).some(function (x) {
          return x && str(x.network).toLowerCase() ===
              str(r.network).toLowerCase() &&
            str(x.period_end || x.id || '') ===
              str(r.period_end || r.id || '');
        });
        if (known) return;
      } else if (r.period_end) {
        var diff = (new Date(today) -
          new Date(str(r.period_end).slice(0, 10))) / 864e5;
        if (!(diff >= -1 && diff <= 8)) return;
      }
      var d = readingDelta(ctx.readings, r), fol = fmtNum(r.followers);
      out.push(notif('leitura:' + key, 'dados', 'chart',
        'Leitura nova do ' + net +
        (fol ? ': ' + fol + ' seguidores' : '') +
        (d && d.followers ? ' (' + (d.followers > 0 ? '+' : '') +
          fmtNum(d.followers) + ')' : '') + '.', 'estatisticas'));
    });
    return out;
  }
  function initialNotifications(ctx, today) {
    today = today || todayStr();
    var all = accessNotifs(ctx)
      .concat(pautaNotifs(ctx && ctx.pautas))
      .concat(bulletinNotif(ctx, today) || [])
      .concat(readingNotifs(ctx, null, today));
    var rank = { teste: 0, acesso: 0, urgente: 1, boletim: 2, pronta: 3, alta: 4, leitura: 5 };
    all.sort(function (a, b) {
      return rank[a.id.split(':')[0]] - rank[b.id.split(':')[0]];
    });
    var seen = {}, out = [];
    all.forEach(function (n) {
      if (!seen[n.id] && out.length < 4) { seen[n.id] = 1; out.push(n); }
    });
    return out;
  }
  function diffNotifications(prev, next, today) {
    today = today || todayStr();
    prev = prev || {}; next = next || {};
    var prevPautas = {}, changed = {};
    arr(prev.pautas).forEach(function (p) { prevPautas[pautaKey(p)] = p; });
    arr(next.pautas).forEach(function (p) {
      var old = prevPautas[pautaKey(p)];
      if (!old || old.priority !== p.priority || old.stage !== p.stage) {
        changed[pautaKey(p)] = 1;
      }
    });
    var prevEmails = {}, newEmails = {};
    arr(prev.accessRequests).forEach(function (r) {
      if (r && r.status === 'pending') {
        prevEmails[str(r.email).toLowerCase()] = 1;
      }
    });
    arr(next.accessRequests).forEach(function (r) {
      if (r && r.status === 'pending' &&
          !prevEmails[str(r.email).toLowerCase()]) {
        newEmails[str(r.email).toLowerCase()] = 1;
      }
    });
    var out = accessNotifs(next, newEmails)
      .concat(pautaNotifs(next.pautas, changed))
      .concat(readingNotifs(next, prev, today));
    var b = bulletinNotif(next, today);
    var hadB = arr(prev.bulletinEditions).some(function (e) {
      return e && str(e.edition_date).slice(0, 10) === today;
    });
    if (b && !hadB) out.push(b);
    return out;
  }

  function stripItems(ctx) {
    ctx = ctx || {};
    var items = latestReadings(ctx.readings).map(function (r) {
      var parts = [];
      if (r.followers != null) parts.push(fmtNum(r.followers) + ' seguidores');
      if (r.views != null) parts.push(fmtNum(r.views) + ' views');
      if (r.interactions != null) {
        parts.push(fmtNum(r.interactions) + ' interações');
      }
      if (r.net_followers != null && Number(r.net_followers) !== 0) {
        parts.push((Number(r.net_followers) > 0 ? '+' : '') +
          fmtNum(r.net_followers) + ' no período');
      }
      if (!parts.length) return null;
      return { network: r.network, label: networkLabel(r.network),
        color: networkColor(r.network), text: parts.join(' · ') };
    }).filter(Boolean);
    if (ctx.lastUpdate) {
      var d = new Date(ctx.lastUpdate);
      if (!isNaN(d)) {
        items.push({ network: null, label: null, color: '#DA0C18',
          text: 'Última atualização às ' +
            String(d.getHours()).padStart(2, '0') + ':' +
            String(d.getMinutes()).padStart(2, '0') });
      }
    }
    return items;
  }
  /* piscada 180/360/180 ms, dessincronizada por fase */
  function blinkFactor(t, phase) {
    var cycle = 2.6 + (phase % 1.9);         /* 2,6s a 4,5s */
    var p = ((t + phase * 1.37) % cycle);
    var close = 0.18, hold = 0.36, open = 0.18;
    if (p < close) return 1 - p / close;
    if (p < close + hold) return 0.06;
    if (p < close + hold + open) return 0.06 + 0.94 * (p - close - hold) / open;
    return 1;
  }
  /* janela do gesto-assinatura: ~2,4s a cada 11–16s, por pessoa */
  function gestureAmt(t, phase) {
    var cycle = 11 + (phase % 5);
    var p = (t + phase * 3.1) % cycle;
    if (p > 2.4) return 0;
    return Math.sin(Math.PI * p / 2.4); /* sobe e desce suave */
  }


  /* ============================================================
     Cena 3D voxel (WebGL / Three.js r149 vendorizado)
     - Geometria voxel mesclada: milhares de cubinhos viram poucas
       BufferGeometry com vertex colors (draw calls baixos).
     - Formas grandes (cabeça, tronco, sofá, almofadas) usam caixa
       arredondada própria (equivalente ao RoundedBoxGeometry do
       interno; o examples/jsm é module-only, então a projeção
       caixa->caixa-arredondada vai inline aqui).
     - Sombras PCFSoft, ACES tone mapping, pixelRatio <= 1,5
       adaptativo até 1 conforme o FPS.
     ============================================================ */
  var PEOPLE = [
    /* frente */
    { key: 'social', x: -7.35, z: 1.55, y: 0, s: 1.13, phase: 0.4,
      plaque: 'SOCIAL MEDIA', plaqueSide: 'right',
      skin: '#f2c9a4', hair: ['#159a9c', '#0f7d80', '#25b8ba'],
      hairStyle: 'long', plaid: true,
      shirt: '#ec5f8f', shirtDark: '#c94a78', mug: '#ec5f8f',
      signature: 'pencils' },
    { key: 'comercial', x: 0, z: 1.95, y: 0, s: 1.15, phase: 5.3,
      plaque: 'COMERCIAL', plaqueSide: 'right',
      skin: '#eebd93', hair: ['#232327', '#141416', '#34343a'],
      hairStyle: 'bob', headset: true,
      shirt: '#2f9e63', shirtDark: '#247a4c', mug: '#2f9e63',
      signature: 'headsetStand' },
    { key: 'ads', x: 7.35, z: 1.55, y: 0, s: 1.13, phase: 2.6,
      plaque: 'GESTÃO ADS', plaqueSide: 'left',
      skin: '#f0c297', hair: ['#26221f', '#171412', '#3a332c'],
      hairStyle: 'short', hoodie: true,
      shirt: '#DA0C18', shirtDark: '#b30a14', mug: '#DA0C18',
      signature: 'calendar' },
    /* fundo, um degrau acima */
    { key: 'publicitario', x: -4.55, z: -3.45, y: 0.58, s: 1.03, phase: 1.7,
      plaque: 'PUBLICITÁRIO', plaqueSide: 'right',
      skin: '#e8b48c', hair: ['#7a4a28', '#5d3719', '#96603a'],
      hairStyle: 'short',
      shirt: '#f2c230', shirtDark: '#d9a91c', mug: '#e8b34b',
      signature: 'notebooks' },
    { key: 'dados', x: 4.55, z: -3.45, y: 0.58, s: 1.03, phase: 4.1,
      plaque: 'DADOS', plaqueSide: 'left',
      skin: '#eec39c', hair: ['#6b4226', '#4f2f18', '#855634'],
      hairStyle: 'short', glasses: true,
      shirt: '#3f7fd0', shirtDark: '#3268ad', mug: '#5aa2e8',
      signature: 'books' }
  ];
  var CAT_POS = { x: 0, z: 5.15 };

  function rng(seed) {
    var a = seed >>> 0;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  var colorCache = {};
  function colOf(THREE, hex) {
    if (!colorCache[hex]) colorCache[hex] = new THREE.Color(hex);
    return colorCache[hex];
  }

  /* Construtor voxel: acumula caixas (com rotação opcional) numa
     única geometria com cores por vértice. Coordenadas = centro. */
  function VB(THREE) {
    this.THREE = THREE;
    this.pos = []; this.nor = []; this.col = []; this.idx = [];
    this.count = 0;
  }
  var VB_FACES = [
    /* normal, 4 cantos (sinais x,y,z) */
    [[0, 0, 1], [-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]],
    [[0, 0, -1], [1, -1, -1], [-1, -1, -1], [-1, 1, -1], [1, 1, -1]],
    [[1, 0, 0], [1, -1, 1], [1, -1, -1], [1, 1, -1], [1, 1, 1]],
    [[-1, 0, 0], [-1, -1, -1], [-1, -1, 1], [-1, 1, 1], [-1, 1, -1]],
    [[0, 1, 0], [-1, 1, 1], [1, 1, 1], [1, 1, -1], [-1, 1, -1]],
    [[0, -1, 0], [-1, -1, -1], [1, -1, -1], [1, -1, 1], [-1, -1, 1]]
  ];
  VB.prototype.box = function (x, y, z, w, h, d, color, rx, ry, rz) {
    var c = colOf(this.THREE, color);
    var cx = Math.cos(rx || 0), sx = Math.sin(rx || 0);
    var cy = Math.cos(ry || 0), sy = Math.sin(ry || 0);
    var cz = Math.cos(rz || 0), sz = Math.sin(rz || 0);
    function rot(px, py, pz) {
      var y1 = py * cx - pz * sx, z1 = py * sx + pz * cx;
      var x2 = px * cy + z1 * sy, z2 = -px * sy + z1 * cy;
      return [x2 * cz - y1 * sz, x2 * sz + y1 * cz, z2];
    }
    var base = this.count;
    for (var f = 0; f < 6; f++) {
      var face = VB_FACES[f], n = rot(face[0][0], face[0][1], face[0][2]);
      for (var v = 1; v <= 4; v++) {
        var s = face[v];
        var p = rot(s[0] * w / 2, s[1] * h / 2, s[2] * d / 2);
        this.pos.push(x + p[0], y + p[1], z + p[2]);
        this.nor.push(n[0], n[1], n[2]);
        this.col.push(c.r, c.g, c.b);
      }
      var b = base + f * 4;
      this.idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
    }
    this.count += 24;
    return this;
  };
  /* cubinho voxel com leve variação de tom (3 tons do cabelo etc.) */
  VB.prototype.cube = function (x, y, z, s, colors, rand) {
    var c = colors[Math.floor(rand() * colors.length) % colors.length];
    return this.box(x, y, z, s, s, s, c);
  };
  VB.prototype.build = function (material) {
    var THREE = this.THREE;
    var g = new THREE.BufferGeometry();
    g.setAttribute('position',
      new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal',
      new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('color',
      new THREE.Float32BufferAttribute(this.col, 3));
    g.setIndex(this.idx);
    var mesh = new THREE.Mesh(g, material);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
  };

  /* Caixa arredondada (RoundedBox equivalente): projeta os vértices
     de uma caixa segmentada sobre a caixa interna + raio. */
  function roundedBoxMesh(THREE, w, h, d, r, color, material) {
    r = Math.min(r, w / 2 - 0.01, h / 2 - 0.01, d / 2 - 0.01);
    r = Math.max(0.01, r);
    var seg = Math.max(4, Math.min(12,
      Math.round(Math.max(w, h, d) / 0.17)));
    var g = new THREE.BoxGeometry(w, h, d, seg, seg, seg);
    var pos = g.attributes.position;
    var ix = Math.max(0.001, w / 2 - r), iy = Math.max(0.001, h / 2 - r),
        iz = Math.max(0.001, d / 2 - r);
    var normals = new Float32Array(pos.count * 3);
    for (var i = 0; i < pos.count; i++) {
      var px = pos.getX(i), py = pos.getY(i), pz = pos.getZ(i);
      var qx = Math.max(-ix, Math.min(ix, px));
      var qy = Math.max(-iy, Math.min(iy, py));
      var qz = Math.max(-iz, Math.min(iz, pz));
      var dx = px - qx, dy = py - qy, dz = pz - qz;
      var len = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1;
      pos.setXYZ(i, qx + dx / len * r, qy + dy / len * r,
        qz + dz / len * r);
      normals[i * 3] = dx / len;
      normals[i * 3 + 1] = dy / len;
      normals[i * 3 + 2] = dz / len;
    }
    g.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
    var mat = material.clone();
    mat.vertexColors = false;
    mat.color = new THREE.Color(color);
    var mesh = new THREE.Mesh(g, mat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
  }

  function canvasTexture(THREE, w, h, draw) {
    var cv = document.createElement('canvas');
    cv.width = w; cv.height = h;
    draw(cv.getContext('2d'), w, h);
    var tex = new THREE.CanvasTexture(cv);
    tex.encoding = THREE.sRGBEncoding;
    tex.anisotropy = 4;
    return tex;
  }
  function texPlane(THREE, w, h, tex, transparent) {
    var m = new THREE.Mesh(
      new THREE.PlaneGeometry(w, h),
      new THREE.MeshStandardMaterial({ roughness: 0.92, metalness: 0,
        map: tex, transparent: !!transparent,
        alphaTest: transparent ? 0.05 : 0
      }));
    m.receiveShadow = true;
    return m;
  }

  /* ---------- texturas desenhadas (madeira, piso, parede...) --- */
  function woodTexture(THREE, base, dark) {
    return canvasTexture(THREE, 512, 256, function (c, w, h) {
      c.fillStyle = base; c.fillRect(0, 0, w, h);
      var r = rng(42);
      for (var i = 0; i < 46; i++) {
        c.strokeStyle = 'rgba(' + dark + ',' + (0.10 + r() * 0.22) + ')';
        c.lineWidth = 1 + r() * 3;
        c.beginPath();
        var y = r() * h;
        c.moveTo(0, y);
        for (var x = 0; x <= w; x += 32) {
          c.lineTo(x, y + Math.sin(x / 60 + i) * 4 + (r() - 0.5) * 3);
        }
        c.stroke();
      }
      for (var k = 0; k < 5; k++) {
        var kx = r() * w, ky = r() * h;
        c.strokeStyle = 'rgba(' + dark + ',0.35)';
        for (var ring = 2; ring < 12; ring += 3) {
          c.beginPath(); c.ellipse(kx, ky, ring * 1.6, ring, 0, 0, 7);
          c.stroke();
        }
      }
    });
  }
  function floorTexture(THREE) {
    return canvasTexture(THREE, 1024, 512, function (c, w, h) {
      var tones = ['#e8cfa5', '#e2c294', '#eed6ae', '#dfbd8c'];
      var r = rng(7), rows = 8, rh = h / rows;
      for (var i = 0; i < rows; i++) {
        var x = -r() * 200;
        while (x < w) {
          var len = 220 + r() * 260;
          c.fillStyle = tones[Math.floor(r() * tones.length)];
          c.fillRect(x, i * rh, len, rh);
          c.strokeStyle = 'rgba(140,100,55,0.35)';
          c.lineWidth = 2;
          c.strokeRect(x, i * rh, len, rh);
          c.strokeStyle = 'rgba(140,100,55,0.14)';
          for (var g = 0; g < 4; g++) {
            var gy = i * rh + r() * rh;
            c.beginPath(); c.moveTo(x + 6, gy);
            c.lineTo(x + len - 6, gy + (r() - 0.5) * 5); c.stroke();
          }
          x += len;
        }
      }
    });
  }
  function wallTexture(THREE) {
    /* xadrez voxel sutil da parede creme */
    return canvasTexture(THREE, 512, 512, function (c, w, h) {
      var s = 32;
      for (var y = 0; y < h / s; y++) {
        for (var x = 0; x < w / s; x++) {
          c.fillStyle = (x + y) % 2 ? '#f6e7cb' : '#f4e3c6';
          c.fillRect(x * s, y * s, s, s);
          c.fillStyle = 'rgba(255,255,255,0.20)';
          c.fillRect(x * s, y * s, s, 3);
          c.fillRect(x * s, y * s, 3, s);
          c.fillStyle = 'rgba(160,120,70,0.10)';
          c.fillRect(x * s, y * s + s - 3, s, 3);
        }
      }
    });
  }
  function rugTexture(THREE) {
    return canvasTexture(THREE, 512, 384, function (c, w, h) {
      c.fillStyle = '#f3e3d3'; c.fillRect(0, 0, w, h);
      c.strokeStyle = '#e3b7a4'; c.lineWidth = 14;
      c.beginPath(); c.ellipse(w / 2, h / 2, w / 2 - 18, h / 2 - 18,
        0, 0, 7); c.stroke();
      c.strokeStyle = '#eccabd'; c.lineWidth = 5;
      c.beginPath(); c.ellipse(w / 2, h / 2, w / 2 - 44, h / 2 - 44,
        0, 0, 7); c.stroke();
      var dots = ['#DA0C18', '#159a9c', '#e8b34b', '#3f7fd0', '#2f9e63',
        '#ec5f8f'];
      var r = rng(99);
      for (var i = 0; i < 130; i++) {
        var a = r() * Math.PI * 2, rad = Math.sqrt(r()) * 0.82;
        c.fillStyle = dots[Math.floor(r() * dots.length)];
        c.globalAlpha = 0.5;
        c.beginPath();
        c.arc(w / 2 + Math.cos(a) * rad * w / 2,
          h / 2 + Math.sin(a) * rad * h / 2, 3 + r() * 4, 0, 7);
        c.fill();
      }
      c.globalAlpha = 1;
    });
  }
  function plaqueTexture(THREE, label) {
    return canvasTexture(THREE, 512, 144, function (c, w, h) {
      c.fillStyle = '#fbf3df'; c.fillRect(0, 0, w, h);
      c.strokeStyle = '#b98a52'; c.lineWidth = 10;
      c.strokeRect(5, 5, w - 10, h - 10);
      c.fillStyle = '#DA0C18';
      c.fillRect(28, h / 2 - 26, 10, 52);
      c.fillStyle = '#3a2a18';
      c.font = '900 ' + (label.length > 11 ? 52 : 62) +
        'px Archivo, Arial, sans-serif';
      c.textAlign = 'center'; c.textBaseline = 'middle';
      c.fillText(label, w / 2 + 14, h / 2 + 3);
    });
  }
  function hTexture(THREE) {
    return canvasTexture(THREE, 256, 256, function (c, w, h) {
      c.clearRect(0, 0, w, h);
      c.fillStyle = '#DA0C18';
      c.font = '900 190px Archivo, Arial, sans-serif';
      c.textAlign = 'center'; c.textBaseline = 'middle';
      c.fillText('H', w / 2, h / 2 + 8);
    });
  }
  function dashboardTexture(THREE) {
    return canvasTexture(THREE, 512, 320, function (c, w, h) {
      c.fillStyle = '#20242c'; c.fillRect(0, 0, w, h);
      c.fillStyle = '#f7f5f1';
      c.font = '800 30px Archivo, Arial, sans-serif';
      c.fillText('RESULTADOS', 28, 46);
      /* donut */
      var cols = ['#DA0C18', '#e8b34b', '#2f9e63', '#5aa2e8'];
      var parts = [0.42, 0.26, 0.19, 0.13], a0 = -Math.PI / 2;
      parts.forEach(function (p, i) {
        c.strokeStyle = cols[i]; c.lineWidth = 34;
        c.beginPath();
        c.arc(120, 180, 74, a0, a0 + p * Math.PI * 2 - 0.04);
        c.stroke();
        a0 += p * Math.PI * 2;
      });
      /* barras */
      var bars = [0.45, 0.7, 0.55, 0.9, 0.78, 1];
      bars.forEach(function (v, i) {
        c.fillStyle = i === 5 ? '#DA0C18' : '#8fa3b8';
        var bh = v * 170;
        c.fillRect(250 + i * 42, 280 - bh, 28, bh);
      });
      c.strokeStyle = 'rgba(255,255,255,0.25)'; c.lineWidth = 2;
      c.beginPath(); c.moveTo(240, 280); c.lineTo(492, 280); c.stroke();
    });
  }
  function checklistTexture(THREE) {
    return canvasTexture(THREE, 384, 480, function (c, w, h) {
      c.fillStyle = '#fdfaf2'; c.fillRect(0, 0, w, h);
      c.fillStyle = '#DA0C18'; c.fillRect(0, 0, w, 64);
      c.fillStyle = '#fff';
      c.font = '900 34px Archivo, Arial, sans-serif';
      c.textAlign = 'center';
      c.fillText('CHECKLIST', w / 2, 44);
      for (var i = 0; i < 6; i++) {
        var y = 110 + i * 58;
        c.strokeStyle = '#b98a52'; c.lineWidth = 4;
        c.strokeRect(36, y - 22, 30, 30);
        if (i < 4) {
          c.strokeStyle = '#2f9e63'; c.lineWidth = 7;
          c.beginPath();
          c.moveTo(40, y - 8); c.lineTo(50, y + 4); c.lineTo(66, y - 20);
          c.stroke();
        }
        c.fillStyle = i < 4 ? '#c9bda6' : '#8a7a5f';
        c.fillRect(86, y - 16, 200 - (i % 3) * 34, 15);
      }
    });
  }
  function calendarTexture(THREE) {
    return canvasTexture(THREE, 256, 256, function (c, w, h) {
      c.fillStyle = '#fdfaf2'; c.fillRect(0, 0, w, h);
      c.fillStyle = '#DA0C18'; c.fillRect(0, 0, w, 52);
      c.fillStyle = '#fff';
      c.font = '900 30px Archivo, Arial, sans-serif';
      c.textAlign = 'center'; c.fillText('MÊS', w / 2, 38);
      var r = rng(5);
      for (var y = 0; y < 5; y++) {
        for (var x = 0; x < 7; x++) {
          c.fillStyle = r() > 0.72 ? '#f6c9cd' : '#eee3cd';
          c.fillRect(16 + x * 32, 68 + y * 36, 26, 29);
        }
      }
    });
  }

  /* ---------- cenário: sala, parede, decoração ---------- */
  var BOOK_COLORS = ['#DA0C18', '#159a9c', '#e8b34b', '#3f7fd0',
    '#2f9e63', '#ec5f8f', '#7a4a28', '#f3e3d3', '#20242c'];
  function booksRow(vb, x, y, z, n, rand, dir) {
    var cx = x;
    for (var i = 0; i < n; i++) {
      var bw = 0.13 + rand() * 0.1, bh = 0.52 + rand() * 0.3;
      var lean = rand() > 0.86 ? 0.16 : 0;
      vb.box(cx + dir * bw / 2, y + bh / 2, z, bw, bh, 0.42,
        BOOK_COLORS[Math.floor(rand() * BOOK_COLORS.length)], 0, 0,
        lean * dir);
      cx += dir * (bw + 0.025);
    }
    return cx;
  }
  function plantInPot(vb, x, y, z, s, rand, potColor) {
    vb.box(x, y + 0.22 * s, z, 0.52 * s, 0.44 * s, 0.52 * s,
      potColor || '#c96f4a');
    vb.box(x, y + 0.46 * s, z, 0.58 * s, 0.1 * s, 0.58 * s, '#a85638');
    vb.box(x, y + 0.62 * s, z, 0.12 * s, 0.34 * s, 0.12 * s, '#5d7a45');
    var greens = ['#3e7d44', '#4c9950', '#65b45e', '#2f6636'];
    for (var i = 0; i < 16; i++) {
      var a = rand() * Math.PI * 2, rad = rand() * 0.34 * s;
      vb.box(x + Math.cos(a) * rad,
        y + (0.82 + rand() * 0.55) * s,
        z + Math.sin(a) * rad,
        0.2 * s, 0.3 * s, 0.09 * s,
        greens[Math.floor(rand() * greens.length)],
        (rand() - 0.5) * 0.9, a, (rand() - 0.5) * 0.9);
    }
  }
  function cactus(vb, x, y, z, s) {
    vb.box(x, y + 0.2 * s, z, 0.56 * s, 0.4 * s, 0.56 * s, '#d9c7a7');
    vb.box(x, y + 0.42 * s, z, 0.62 * s, 0.09 * s, 0.62 * s, '#b98a52');
    vb.box(x, y + 1.0 * s, z, 0.4 * s, 1.15 * s, 0.4 * s, '#3e7d44');
    vb.box(x - 0.36 * s, y + 1.05 * s, z, 0.24 * s, 0.55 * s, 0.24 * s,
      '#4c9950');
    vb.box(x - 0.28 * s, y + 0.82 * s, z, 0.34 * s, 0.2 * s, 0.24 * s,
      '#4c9950');
    vb.box(x + 0.34 * s, y + 1.28 * s, z, 0.22 * s, 0.44 * s, 0.22 * s,
      '#35703c');
    vb.box(x + 0.27 * s, y + 1.08 * s, z, 0.3 * s, 0.18 * s, 0.22 * s,
      '#35703c');
    vb.box(x, y + 1.66 * s, z, 0.2 * s, 0.16 * s, 0.2 * s, '#ec5f8f');
  }
  function vine(vb, x, y, z, len, rand) {
    var greens = ['#3e7d44', '#4c9950', '#65b45e'];
    var cx = x;
    for (var i = 0; i < len; i++) {
      cx += (rand() - 0.5) * 0.16;
      var yy = y - i * 0.24;
      vb.box(cx, yy, z, 0.07, 0.24, 0.07, '#5d7a45');
      vb.box(cx + (i % 2 ? 0.17 : -0.17), yy - 0.05, z + 0.05,
        0.26, 0.17, 0.08, greens[i % 3], 0, 0, (i % 2 ? -0.5 : 0.5));
    }
  }
  function cardboardBox(vb, x, y, z, s, ry) {
    vb.box(x, y + 0.42 * s, z, 1.05 * s, 0.84 * s, 0.85 * s,
      '#c99a63', 0, ry || 0, 0);
    vb.box(x, y + 0.86 * s, z, 1.07 * s, 0.07 * s, 0.3 * s,
      '#b98a52', 0, ry || 0, 0);
    var fx = Math.sin(ry || 0) * 0.44 * s, fz = Math.cos(ry || 0) * 0.44 * s;
    vb.box(x + fx, y + 0.5 * s, z + fz, 0.42 * s, 0.3 * s, 0.03,
      '#fdfaf2', 0, ry || 0, 0);
    vb.box(x + fx, y + 0.55 * s, z + fz + 0.012, 0.3 * s, 0.07 * s,
      0.032, '#DA0C18', 0, ry || 0, 0);
  }

  function buildRoom(S) {
    var THREE = S.THREE, scene = S.scene;
    var rand = rng(20261229);
    var vb = new VB(THREE);
    var W2 = 13.2, WALL_Z = -6.6, WALL_H = 10.4;

    /* piso de tábuas claras + plataforma do fundo (um degrau) */
    var floorTex = floorTexture(THREE);
    floorTex.wrapS = floorTex.wrapT = THREE.RepeatWrapping;
    floorTex.repeat.set(2.2, 1.4);
    var floor = new THREE.Mesh(new THREE.BoxGeometry(W2 * 2, 0.24, 17),
      new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.95 }));
    floor.position.set(0, -0.12, 1.2);
    floor.receiveShadow = true;
    scene.add(floor);
    var platTex = woodTexture(THREE, '#dcb98a', '120,80,40');
    var plat = new THREE.Mesh(new THREE.BoxGeometry(15.6, 0.58, 4.6),
      new THREE.MeshStandardMaterial({ map: platTex, roughness: 0.95 }));
    plat.position.set(0, 0.29, -3.9);
    plat.receiveShadow = true; plat.castShadow = true;
    scene.add(plat);
    vb.box(0, 0.1, -1.52, 15.6, 0.2, 0.18, '#b98a52'); /* borda degrau */
    /* degrauzinhos laterais */
    vb.box(-8.35, 0.15, -2.2, 1.1, 0.3, 1.6, '#c9a06b');
    vb.box(8.35, 0.15, -2.2, 1.1, 0.3, 1.6, '#c9a06b');

    /* tapete oval creme/rosé com pontinhos */
    var rug = new THREE.Mesh(new THREE.CircleGeometry(1, 48),
      new THREE.MeshStandardMaterial({ map: rugTexture(THREE), roughness: 1 }));
    rug.rotation.x = -Math.PI / 2;
    rug.scale.set(4.6, 3.1, 1);
    rug.position.set(CAT_POS.x, 0.015, CAT_POS.z - 0.3);
    rug.receiveShadow = true;
    scene.add(rug);

    /* parede creme xadrez voxel + retornos laterais */
    var wallTex = wallTexture(THREE);
    wallTex.wrapS = wallTex.wrapT = THREE.RepeatWrapping;
    wallTex.repeat.set(7, 2.8);
    var wall = new THREE.Mesh(new THREE.BoxGeometry(W2 * 2, WALL_H, 0.3),
      new THREE.MeshStandardMaterial({ map: wallTex, roughness: 0.98 }));
    wall.position.set(0, WALL_H / 2, WALL_Z - 0.15);
    wall.receiveShadow = true;
    scene.add(wall);
    [-1, 1].forEach(function (side) {
      var sw = new THREE.Mesh(new THREE.BoxGeometry(0.3, WALL_H, 17),
        new THREE.MeshStandardMaterial({ color: 0xf1dfc2, roughness: 0.98 }));
      sw.position.set(side * W2, WALL_H / 2, 1.2);
      sw.receiveShadow = true;
      scene.add(sw);
    });
    /* lambris verde-sálvia: ripas verticais + trilho de madeira */
    for (var lx = -W2 + 0.35; lx < W2; lx += 0.62) {
      vb.box(lx, 1.15, WALL_Z + 0.06, 0.42, 2.3, 0.1,
        Math.round(lx * 10) % 2 ? '#a8bfa5' : '#9db59b');
    }
    vb.box(0, 2.38, WALL_Z + 0.1, W2 * 2, 0.18, 0.2, '#a9763f');
    vb.box(0, 0.12, WALL_Z + 0.08, W2 * 2, 0.24, 0.16, '#8a5a2e');

    /* placa de madeira centro alto com a logo original */
    vb.box(0, 8.55, WALL_Z + 0.16, 6.4, 2.15, 0.22, '#8a5a2e');
    vb.box(0, 8.55, WALL_Z + 0.24, 6.05, 1.82, 0.14, '#20242c');
    var logoPlane = texPlane(THREE, 4.9, 1.82, null, true);
    logoPlane.material = new THREE.MeshBasicMaterial({
      transparent: true, alphaTest: 0.03 });
    logoPlane.position.set(0, 8.55, WALL_Z + 0.34);
    scene.add(logoPlane);
    S.logoPlane = logoPlane;
    loadLogoTexture(S, logoPlane);

    /* quadro de pautas com 9 post-its (esquerda) */
    vb.box(-8.6, 6.7, WALL_Z + 0.14, 4.5, 3.1, 0.18, '#a9763f');
    vb.box(-8.6, 6.7, WALL_Z + 0.22, 4.18, 2.78, 0.1, '#fdf6e3');
    var postCols = ['#ffd94d', '#ffb3c7', '#a8e6cf', '#ffd94d',
      '#a3c8f0', '#ffb3c7', '#a8e6cf', '#ffd94d', '#f6c9cd'];
    for (var pi = 0; pi < 9; pi++) {
      var px = -9.85 + (pi % 3) * 1.28, py = 7.55 - Math.floor(pi / 3) * 0.92;
      vb.box(px, py, WALL_Z + 0.32, 1.02, 0.74, 0.06, postCols[pi],
        0, 0, (rand() - 0.5) * 0.09);
      vb.box(px, py + 0.42, WALL_Z + 0.36, 0.16, 0.16, 0.1, '#DA0C18');
      for (var ln = 0; ln < 3; ln++) {
        vb.box(px, py + 0.16 - ln * 0.17, WALL_Z + 0.36,
          0.72 - ln * 0.14, 0.07, 0.03, '#8a7a5f');
      }
    }
    /* dashboard donut + barras (direita) */
    vb.box(8.6, 6.7, WALL_Z + 0.14, 4.5, 3.1, 0.18, '#20242c');
    var dash = texPlane(THREE, 4.18, 2.78, dashboardTexture(THREE));
    dash.position.set(8.6, 6.7, WALL_Z + 0.26);
    scene.add(dash);

    /* gráfico de barras voxel + coração voxel + relógio */
    vb.box(-4.35, 6.55, WALL_Z + 0.12, 2.3, 2.5, 0.14, '#fdf6e3');
    [0.7, 1.15, 0.95, 1.6].forEach(function (bh, i) {
      vb.box(-5.05 + i * 0.47, 5.62 + bh / 2, WALL_Z + 0.24,
        0.34, bh, 0.12, i === 3 ? '#DA0C18' : '#8fa3b8');
    });
    vb.box(-4.35, 5.55, WALL_Z + 0.24, 1.95, 0.08, 0.12, '#8a7a5f');
    var heartRows = ['.XX.XX.', 'XXXXXXX', 'XXXXXXX', '.XXXXX.',
      '..XXX..', '...X...'];
    heartRows.forEach(function (row, ry2) {
      for (var hx = 0; hx < row.length; hx++) {
        if (row[hx] === 'X') {
          vb.box(4.05 + (hx - 3) * 0.27, 7.45 - ry2 * 0.27,
            WALL_Z + 0.22, 0.26, 0.26, 0.2, '#DA0C18');
        }
      }
    });
    /* relógio de parede */
    var clockG = new THREE.Group();
    clockG.position.set(4.05, 5.55, WALL_Z + 0.24);
    var cvb = new VB(THREE);
    for (var ci = 0; ci < 16; ci++) {
      var ca = ci / 16 * Math.PI * 2;
      cvb.box(Math.cos(ca) * 0.62, Math.sin(ca) * 0.62, 0,
        0.2, 0.2, 0.14, '#8a5a2e');
    }
    cvb.box(0, 0, 0.02, 1.05, 1.05, 0.08, '#fdfaf2');
    clockG.add(cvb.build(S.matVoxel));
    var hourHand = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.42, 0.05),
      new THREE.MeshLambertMaterial({ color: 0x20242c }));
    hourHand.geometry.translate(0, 0.16, 0);
    hourHand.position.z = 0.1;
    var minHand = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.58, 0.05),
      new THREE.MeshLambertMaterial({ color: 0xDA0C18 }));
    minHand.geometry.translate(0, 0.22, 0);
    minHand.position.z = 0.13;
    clockG.add(hourHand); clockG.add(minHand);
    scene.add(clockG);
    S.clock = { hour: hourHand, min: minHand };

    /* prateleiras flutuantes duplas com livros/caixas/plantas */
    [-11.35, 11.35].forEach(function (sx) {
      [7.6, 6.35].forEach(function (sy, row) {
        vb.box(sx, sy, WALL_Z + 0.5, 3.1, 0.16, 0.95, '#a9763f');
        if (row === 0) {
          booksRow(vb, sx - 1.4, sy + 0.08, WALL_Z + 0.5, 6, rand, 1);
          plantInPot(vb, sx + 1.05, sy + 0.08, WALL_Z + 0.5, 0.72, rand);
        } else {
          vb.box(sx - 0.95, sy + 0.38, WALL_Z + 0.5, 0.95, 0.6, 0.7,
            '#c99a63');
          vb.box(sx - 0.95, sy + 0.7, WALL_Z + 0.5, 0.97, 0.08, 0.72,
            '#b98a52');
          booksRow(vb, sx + 0.15, sy + 0.08, WALL_Z + 0.5, 5, rand, 1);
        }
      });
      vine(vb, sx - 1.45, 7.55, WALL_Z + 0.85, 7, rand);
      vine(vb, sx + 1.45, 6.3, WALL_Z + 0.85, 5, rand);
    });
    vine(vb, -3.35, 9.5, WALL_Z + 0.4, 6, rand);
    vine(vb, 3.35, 9.5, WALL_Z + 0.4, 5, rand);

    /* 2 estantes (cantos do fundo) */
    [-11.5, 11.5].forEach(function (sx) {
      vb.box(sx, 2.5, -5.2, 2.6, 5.0, 0.18, '#8a5a2e');
      [-1.22, 1.22].forEach(function (dx) {
        vb.box(sx + dx, 2.5, -4.85, 0.16, 5.0, 0.9, '#a9763f');
      });
      [0.35, 1.75, 3.15, 4.55].forEach(function (sy, row) {
        vb.box(sx, sy, -4.85, 2.6, 0.15, 0.95, '#a9763f');
        if (row === 1) {
          vb.box(sx - 0.55, sy + 0.42, -4.85, 1.05, 0.68, 0.72, '#c99a63');
          plantInPot(vb, sx + 0.75, sy + 0.08, -4.85, 0.8, rand);
        } else if (row === 3) {
          plantInPot(vb, sx - 0.8, sy + 0.08, -4.85, 0.85, rand);
          booksRow(vb, sx - 0.1, sy + 0.08, -4.85, 5, rand, 1);
        } else {
          booksRow(vb, sx - 1.12, sy + 0.08, -4.85, 9, rand, 1);
        }
      });
      vb.box(sx, 5.08, -4.85, 2.7, 0.16, 1.0, '#8a5a2e');
    });

    /* estação de café (direita): UMA máquina creme, pacote
       vermelho, pote de grãos, xícaras, chaleira. Sem micro-ondas. */
    var coffee = new THREE.Group();
    coffee.position.set(11.25, 0, 1.5);
    coffee.rotation.y = -Math.PI / 2;
    var kb = new VB(THREE);
    kb.box(0, 0.75, 0, 3.4, 1.5, 1.15, '#a8bfa5');
    kb.box(0, 1.56, 0, 3.55, 0.14, 1.3, '#8a5a2e');
    [-0.85, 0.85].forEach(function (dx) {
      kb.box(dx, 0.78, 0.6, 1.45, 1.25, 0.06, '#9db59b');
      kb.box(dx + (dx < 0 ? 0.55 : -0.55), 0.78, 0.66, 0.22, 0.08, 0.08,
        '#8a5a2e');
    });
    /* máquina de café creme */
    kb.box(-0.95, 2.25, -0.08, 1.05, 1.25, 0.95, '#f3e3d3');
    kb.box(-0.95, 2.95, -0.08, 1.1, 0.16, 1.0, '#d9c7a7');
    kb.box(-0.95, 2.42, 0.42, 0.7, 0.5, 0.1, '#20242c');
    kb.box(-0.95, 1.98, 0.46, 0.24, 0.22, 0.18, '#8a8f98');
    kb.box(-0.95, 1.7, 0.46, 0.42, 0.14, 0.42, '#fdfaf2'); /* xícara */
    kb.box(-1.28, 2.72, 0.44, 0.14, 0.14, 0.06, '#DA0C18');
    kb.box(-0.62, 2.72, 0.44, 0.14, 0.14, 0.06, '#2f9e63');
    /* pacote vermelho + pote de grãos */
    kb.box(0.15, 2.05, -0.25, 0.55, 0.85, 0.4, '#DA0C18');
    kb.box(0.15, 2.52, -0.25, 0.57, 0.12, 0.42, '#b30a14');
    kb.box(0.15, 2.05, -0.03, 0.36, 0.42, 0.04, '#fdfaf2');
    kb.box(0.85, 1.98, -0.28, 0.52, 0.7, 0.52, '#e8dcc4');
    kb.box(0.85, 2.38, -0.28, 0.56, 0.12, 0.56, '#8a5a2e');
    kb.box(0.85, 1.95, -0.0, 0.34, 0.4, 0.04, '#6b4226');
    /* chaleira + xícaras */
    kb.box(1.45, 1.95, 0.05, 0.55, 0.65, 0.55, '#c8ccd2');
    kb.box(1.45, 2.34, 0.05, 0.3, 0.14, 0.3, '#20242c');
    kb.box(1.78, 2.05, 0.05, 0.28, 0.14, 0.14, '#c8ccd2', 0, 0, 0.5);
    kb.box(1.18, 2.0, 0.05, 0.12, 0.4, 0.12, '#20242c');
    [[0.35, 0.38, '#ec5f8f'], [0.85, 0.42, '#5aa2e8']].forEach(
      function (cup) {
        kb.box(cup[0], 1.74, cup[1], 0.34, 0.22, 0.34, cup[2]);
        kb.box(cup[0] + 0.24, 1.74, cup[1], 0.1, 0.14, 0.08, cup[2]);
      });
    coffee.add(kb.build(S.matVoxel));
    /* vapor do café (animado) */
    S.steam = [];
    for (var si = 0; si < 3; si++) {
      var steamMesh = new THREE.Mesh(
        new THREE.BoxGeometry(0.09, 0.22, 0.09),
        new THREE.MeshLambertMaterial({
          color: 0xffffff, transparent: true, opacity: 0.35 }));
      steamMesh.position.set(-0.95 + (si - 1) * 0.13, 2.0, 0.46);
      coffee.add(steamMesh);
      S.steam.push(steamMesh);
    }
    scene.add(coffee);

    /* lounge sálvia (esquerda): sofá, 3 almofadas, manta, mesinha */
    var lounge = new THREE.Group();
    lounge.position.set(-10.7, 0, 3.2);
    lounge.rotation.y = Math.PI / 2.6;
    var lb = new VB(THREE);
    var sofaBase = roundedBoxMesh(THREE, 3.3, 0.85, 1.5, 0.28,
      '#a8bfa5', S.matVoxel);
    sofaBase.position.y = 0.62;
    lounge.add(sofaBase);
    var sofaBack = roundedBoxMesh(THREE, 3.3, 1.5, 0.55, 0.26,
      '#9db59b', S.matVoxel);
    sofaBack.position.set(0, 1.45, -0.55);
    lounge.add(sofaBack);
    [-1.62, 1.62].forEach(function (dx) {
      var arm = roundedBoxMesh(THREE, 0.55, 1.05, 1.5, 0.24,
        '#9db59b', S.matVoxel);
      arm.position.set(dx, 1.05, 0);
      lounge.add(arm);
    });
    [['#ec5f8f', -0.95, 0.18], ['#e8b34b', 0.05, -0.12],
     ['#f3e3d3', 1.0, 0.22]].forEach(function (cush) {
      var cu = roundedBoxMesh(THREE, 0.78, 0.78, 0.28, 0.16,
        cush[0], S.matVoxel);
      cu.position.set(cush[1], 1.42, -0.18);
      cu.rotation.z = cush[2];
      cu.rotation.x = -0.18;
      lounge.add(cu);
    });
    /* manta dobrada sobre o braço */
    lb.box(-1.62, 1.62, 0.25, 0.62, 0.14, 0.95, '#DA0C18');
    lb.box(-1.62, 1.3, 0.68, 0.62, 0.55, 0.1, '#c20e1a');
    lb.box(-1.62, 1.52, 0.25, 0.64, 0.06, 0.2, '#f3e3d3');
    /* mesinha + livro + xícara */
    lb.box(0.4, 0.62, 1.55, 1.5, 0.12, 0.85, '#a9763f');
    [[-0.25, 1.25], [1.05, 1.25], [-0.25, 1.85], [1.05, 1.85]]
      .forEach(function (leg) {
        lb.box(leg[0], 0.28, leg[1], 0.12, 0.56, 0.12, '#8a5a2e');
      });
    lb.box(0.15, 0.76, 1.5, 0.55, 0.12, 0.42, '#3f7fd0', 0, 0.3, 0);
    lb.box(0.78, 0.8, 1.62, 0.3, 0.24, 0.3, '#fdfaf2');
    lounge.add(lb.build(S.matVoxel));
    scene.add(lounge);

    /* cavalete checklist (esquerda, meio) */
    var easel = new THREE.Group();
    easel.position.set(-11.6, 0, -1.7);
    easel.rotation.y = 0.5;
    var eb = new VB(THREE);
    eb.box(-0.85, 1.5, 0, 0.14, 3.4, 0.14, '#8a5a2e', 0, 0, 0.16);
    eb.box(0.85, 1.5, 0, 0.14, 3.4, 0.14, '#8a5a2e', 0, 0, -0.16);
    eb.box(0, 1.45, -0.55, 0.14, 3.2, 0.14, '#8a5a2e', 0.35, 0, 0);
    eb.box(0, 0.95, 0.12, 2.0, 0.14, 0.3, '#a9763f');
    eb.box(0, 2.15, 0.05, 1.85, 2.3, 0.1, '#fdfaf2');
    easel.add(eb.build(S.matVoxel));
    var check = texPlane(THREE, 1.7, 2.12, checklistTexture(THREE));
    check.position.set(0, 2.15, 0.12);
    easel.add(check);
    scene.add(easel);

    /* caixas e-commerce + cactos + plantas de chão */
    cardboardBox(vb, 11.3, 0, 5.6, 1.25, 0.25);
    cardboardBox(vb, 10.15, 0, 6.15, 0.95, -0.2);
    cardboardBox(vb, 11.15, 1.06, 5.65, 0.85, 0.55);
    cardboardBox(vb, -12.1, 0, -3.4, 1.0, 0.4);
    cactus(vb, -12.35, 0, 6.6, 1.15);
    cactus(vb, 12.45, 0, -3.2, 0.95);
    cactus(vb, -8.9, 0.58, -5.6, 0.7);
    plantInPot(vb, 8.9, 0.58, -5.6, 1.25, rand);
    plantInPot(vb, -12.4, 0, 0.6, 1.5, rand, '#8a5a2e');
    plantInPot(vb, 12.5, 0, 7.0, 1.35, rand);
    plantInPot(vb, -4.1, 0, 7.3, 1.0, rand);
    plantInPot(vb, 4.3, 0, 7.35, 0.9, rand, '#159a9c');

    scene.add(vb.build(S.matVoxel));
    /* sombras de contato suaves (AO de diorama): ancoram mesas,
       sofá, café e gato no piso como na ilustração de referência */
    var shadowTex = canvasTexture(THREE, 256, 256, function (c, w, h) {
      var g = c.createRadialGradient(w/2, h/2, 10, w/2, h/2, w/2);
      g.addColorStop(0, 'rgba(74,45,18,0.42)');
      g.addColorStop(0.65, 'rgba(74,45,18,0.20)');
      g.addColorStop(1, 'rgba(74,45,18,0)');
      c.fillStyle = g; c.fillRect(0, 0, w, h);
    });
    [[-7.35,3.1,5.2,3.4],[0,3.5,5.2,3.4],[7.35,3.1,5.2,3.4],
     [-4.55,-1.9,4.8,3.1],[4.55,-1.9,4.8,3.1],[0,5.3,4.6,3.0],
     [-10.7,3.4,5.4,3.4],[11.2,1.6,3.2,5.0]].forEach(function (sh) {
      var m = new THREE.Mesh(new THREE.PlaneGeometry(sh[2], sh[3]),
        new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true,
          depthWrite: false }));
      m.rotation.x = -Math.PI / 2;
      m.position.set(sh[0], 0.03, sh[1]);
      m.renderOrder = 1;
      scene.add(m);
    });
  }

  function scriptBase() {
    var scripts = document.getElementsByTagName('script');
    for (var i = 0; i < scripts.length; i++) {
      var src = scripts[i].getAttribute('src') || '';
      if (/agencia\.js(\?|$)/.test(src)) {
        return src.replace(/agencia\.js(\?.*)?$/, '');
      }
    }
    return 'js/';
  }
  function loadLogoTexture(S, plane) {
    var base = scriptBase();
    var candidates = [
      base + '../assets/logo-hard.svg',
      'assets/logo-hard.svg',
      base + '../assets/logo-hard.png',
      'assets/logo-hard.png'
    ];
    var idx = 0;
    function tryNext() {
      if (idx >= candidates.length || S.destroyed) {
        /* reserva: HARD ECOMMERCE desenhado (nunca placa vazia) */
        plane.material.map = canvasTexture(S.THREE, 1024, 384,
          function (c, w, h) {
            c.clearRect(0, 0, w, h);
            c.textAlign = 'center';
            c.fillStyle = '#DA0C18';
            c.font = '900 190px Archivo, Arial, sans-serif';
            c.fillText('HARD', w / 2, 205);
            c.fillStyle = '#ffffff';
            c.font = '700 74px Archivo, Arial, sans-serif';
            c.fillText('E C O M M E R C E', w / 2, 320);
          });
        plane.material.needsUpdate = true;
        return;
      }
      var img = new Image();
      img.onload = function () {
        if (S.destroyed) return;
        var tex = new S.THREE.Texture(img);
        tex.encoding = S.THREE.sRGBEncoding;
        tex.needsUpdate = true;
        plane.material.map = tex;
        plane.material.needsUpdate = true;
        S.textures.push(tex);
      };
      img.onerror = function () { idx++; tryNext(); };
      img.src = candidates[idx];
    }
    tryNext();
  }

  /* ---------- funcionários + estações ---------- */
  function hairVoxels(vb, p, rand) {
    /* cabelo em camadas de cubinhos, 3 tons, volumoso.
       Cabeça local: centro (0,0,0), 1.28 x 1.3 x 1.08. */
    var s = 0.152;
    var long = p.hairStyle === 'long' || p.hairStyle === 'bob';
    /* topo: 3 camadas com coroa arredondada */
    for (var layer = 0; layer < 3; layer++) {
      var y = 0.68 + layer * 0.19;
      var ext = 4 - (layer === 2 ? 1 : 0);
      for (var ix = -ext; ix <= ext; ix++) {
        for (var iz = -4; iz <= 3; iz++) {
          if (Math.abs(ix) === 4 && iz === 3) continue; /* cantos */
          if (layer === 2 && rand() > 0.82) continue;
          vb.cube(ix * s, y + (rand() - 0.5) * 0.025, iz * s - 0.04,
            s * 1.04, p.hair, rand);
        }
      }
    }
    /* franja / hairline frontal irregular */
    for (var fx = -4; fx <= 4; fx++) {
      var drop = (fx === 0 || Math.abs(fx) === 2) ? 1 : 0;
      for (var fy = 0; fy <= drop; fy++) {
        vb.cube(fx * s, 0.5 - fy * s, 0.52, s * 1.04, p.hair, rand);
      }
    }
    /* laterais e trás */
    var sideBottom = long ? -1.05 : 0.08;
    [-1, 1].forEach(function (side) {
      for (var y2 = 0.5; y2 >= sideBottom; y2 -= s) {
        for (var iz2 = -4; iz2 <= 2; iz2++) {
          if (iz2 === 1 && y2 < 0.1 && !long) continue;
          if (rand() > 0.94) continue;
          vb.cube(side * 0.68, y2, iz2 * s - 0.04, s * 1.04,
            p.hair, rand);
        }
      }
      if (long) { /* pontas irregulares do cabelo longo/bob */
        for (var t = 0; t < 4; t++) {
          vb.cube(side * 0.68, sideBottom - s * (0.6 + rand() * 0.7),
            -0.45 + t * 0.26, s, p.hair, rand);
        }
      }
    });
    for (var by = 0.5; by >= (long ? -0.95 : -0.05); by -= s) {
      for (var bx = -4; bx <= 4; bx++) {
        vb.cube(bx * s, by, -0.58, s * 1.04, p.hair, rand);
      }
    }
  }

  /* bloco voxel de verdade (cabeça/tronco/gato): grade de cubinhos
     com tons levemente variados, como nas folhas de Hard — nada de
     superfície lisa de boneco. */
  function voxelBlock(vb, cx, cy, cz, w, h, d, colors, rand, round) {
    var s = 0.155;
    var nx = Math.max(2, Math.round(w / s)), ny = Math.max(2, Math.round(h / s)),
        nz = Math.max(2, Math.round(d / s));
    for (var iy = 0; iy < ny; iy++) for (var ix = 0; ix < nx; ix++)
      for (var iz = 0; iz < nz; iz++) {
        var u = (ix / (nx - 1) - 0.5) * 2, v = (iy / (ny - 1) - 0.5) * 2,
            w2 = (iz / (nz - 1) - 0.5) * 2;
        var edge = Math.pow(Math.abs(u), 4) + Math.pow(Math.abs(v), 4) +
          Math.pow(Math.abs(w2), 4);
        if (edge > (round || 2.6)) continue;
        if (ix > 0 && ix < nx - 1 && iy > 0 && iy < ny - 1 &&
            iz > 0 && iz < nz - 1) continue; /* só a casca */
        vb.cube(cx + (ix - (nx - 1) / 2) * s,
          cy + (iy - (ny - 1) / 2) * s,
          cz + (iz - (nz - 1) / 2) * s, s * 1.03, colors, rand);
      }
  }
  function shade(hex, f) {
    var n = parseInt(hex.slice(1), 16);
    var r = Math.min(255, Math.round(((n >> 16) & 255) * f)),
        g = Math.min(255, Math.round(((n >> 8) & 255) * f)),
        b = Math.min(255, Math.round((n & 255) * f));
    return '#' + ((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1);
  }

  function buildPerson(S, p) {
    var THREE = S.THREE;
    var rand = rng(1000 + Math.floor(p.phase * 100));
    var root = new THREE.Group();
    root.position.set(p.x, p.y, p.z);
    root.scale.setScalar(p.s);

    /* cadeira */
    var cb = new VB(THREE);
    cb.box(0, 0.98, -0.42, 1.25, 0.18, 1.15, '#3a3f47');
    cb.box(0, 1.85, -0.95, 1.25, 1.7, 0.2, '#454b54');
    cb.box(0, 1.85, -0.83, 1.05, 1.45, 0.08, SECTORS[p.key].color);
    cb.box(0, 0.5, -0.42, 0.18, 0.85, 0.18, '#8a8f98');
    for (var wi = 0; wi < 5; wi++) {
      var wa = wi / 5 * Math.PI * 2;
      cb.box(Math.cos(wa) * 0.48, 0.1, -0.42 + Math.sin(wa) * 0.48,
        0.5, 0.1, 0.14, '#3a3f47', 0, -wa, 0);
      cb.box(Math.cos(wa) * 0.72, 0.07, -0.42 + Math.sin(wa) * 0.72,
        0.16, 0.14, 0.16, '#20242c');
    }
    root.add(cb.build(S.matVoxel));

    var body = new THREE.Group();
    root.add(body);

    /* pernas curtas sentado: coxas p/ frente, canelas, tênis */
    var lb = new VB(THREE);
    [-1, 1].forEach(function (side) {
      lb.box(side * 0.34, 1.02, 0.32, 0.44, 0.42, 1.05, '#26262b');
      lb.box(side * 0.34, 0.52, 0.78, 0.4, 0.85, 0.4, '#1d1d21');
      lb.box(side * 0.34, 0.1, 0.95, 0.44, 0.2, 0.72, '#f7f5f1');
      lb.box(side * 0.34, 0.2, 1.18, 0.44, 0.12, 0.3, SECTORS[p.key].color);
    });
    body.add(lb.build(S.matVoxel));

    /* tronco curto arredondado + detalhes da roupa */
    var torso = roundedBoxMesh(THREE, 1.14, 1.18, 0.72, 0.3,
      p.shirtDark, S.matVoxel);
    torso.position.set(0, 1.78, 0);
    body.add(torso);
    var tb = new VB(THREE);
    voxelBlock(tb, 0, 1.78, 0, 1.3, 1.3, 0.86,
      [p.shirt, shade(p.shirt, 0.92), shade(p.shirt, 1.07)], rand, 2.9);
    if (p.plaid) { /* rosa xadrez da Social Media */
      for (var vx = -2; vx <= 2; vx++) {
        tb.box(vx * 0.27, 1.78, 0.44, 0.09, 1.22, 0.04, p.shirtDark);
      }
      for (var hy = 0; hy < 4; hy++) {
        tb.box(0, 1.32 + hy * 0.31, 0.44, 1.22, 0.09, 0.04, '#f2a7c3');
      }
      tb.box(0, 1.78, 0.46, 0.5, 1.1, 0.05, '#d97b9b'); /* jardineira */
      tb.box(0, 1.45, 0.49, 0.34, 0.3, 0.04, '#c94a78');
    }
    if (p.hoodie) { /* hoodie vermelho: capuz, bolso, cordões */
      tb.box(0, 2.42, -0.48, 0.95, 0.55, 0.35, p.shirtDark);
      tb.box(0, 1.32, 0.45, 0.78, 0.42, 0.08, p.shirtDark);
      tb.box(-0.16, 2.12, 0.46, 0.07, 0.42, 0.05, '#f7f5f1');
      tb.box(0.16, 2.12, 0.46, 0.07, 0.42, 0.05, '#f7f5f1');
    }
    if (p.key === 'dados') { /* camisa azul: botões + bolso */
      for (var bi = 0; bi < 4; bi++) {
        tb.box(0, 2.22 - bi * 0.3, 0.45, 0.09, 0.09, 0.05, '#f7f5f1');
      }
      tb.box(-0.36, 1.95, 0.44, 0.3, 0.34, 0.05, p.shirtDark);
    }
    if (p.key === 'publicitario') {
      tb.box(0, 2.3, 0.44, 0.62, 0.16, 0.05, p.shirtDark);
    }
    if (p.key === 'comercial') {
      tb.box(0, 2.28, 0.44, 0.55, 0.2, 0.05, p.shirtDark);
      tb.box(0.38, 1.9, 0.45, 0.24, 0.3, 0.05, '#f7f5f1'); /* crachá */
      tb.box(0.38, 1.95, 0.48, 0.16, 0.1, 0.03, '#DA0C18');
    }
    body.add(tb.build(S.matVoxel));

    /* cabeça grande em bloco (~1/3 da altura sentado) */
    var head = new THREE.Group();
    head.position.set(0, 3.08, 0.02);
    body.add(head);
    var skull = roundedBoxMesh(THREE, 1.1, 1.12, 0.92, 0.34,
      shade(p.skin, 0.94), S.matVoxel);
    head.add(skull);
    var fb = new VB(THREE);
    voxelBlock(fb, 0, 0, 0, 1.3, 1.32, 1.1,
      [p.skin, shade(p.skin, 0.96), shade(p.skin, 1.04)], rand, 2.75);
    /* orelhas */
    fb.box(-0.68, -0.05, 0, 0.14, 0.34, 0.3, p.skin);
    fb.box(0.68, -0.05, 0, 0.14, 0.34, 0.3, p.skin);
    /* sobrancelhas pequenas */
    fb.box(-0.32, 0.32, 0.57, 0.4, 0.11, 0.07, p.hair[1], 0, 0, 0.08);
    fb.box(0.32, 0.32, 0.57, 0.4, 0.11, 0.07, p.hair[1], 0, 0, -0.08);
    /* nariz + bochechas + boca em arco */
    fb.box(0, -0.12, 0.56, 0.13, 0.16, 0.07, '#e0a878');
    fb.box(-0.46, -0.2, 0.54, 0.2, 0.15, 0.05, '#f2a7a0');
    fb.box(0.46, -0.2, 0.54, 0.2, 0.15, 0.05, '#f2a7a0');
    fb.box(-0.13, -0.36, 0.55, 0.12, 0.07, 0.05, '#b33a3a', 0, 0, 0.55);
    fb.box(0, -0.42, 0.55, 0.16, 0.07, 0.05, '#c24545');
    fb.box(0.13, -0.36, 0.55, 0.12, 0.07, 0.05, '#b33a3a', 0, 0, -0.55);
    hairVoxels(fb, p, rand);
    if (p.glasses) { /* óculos do Consultor de Dados */
      [-1, 1].forEach(function (side) {
        fb.box(side * 0.32, 0.24, 0.6, 0.52, 0.09, 0.07, '#17171a');
        fb.box(side * 0.32, -0.2, 0.6, 0.52, 0.09, 0.07, '#17171a');
        fb.box(side * 0.58, 0.02, 0.6, 0.09, 0.52, 0.07, '#17171a');
        fb.box(side * 0.07, 0.02, 0.6, 0.09, 0.52, 0.07, '#17171a');
        fb.box(side * 0.62, 0.18, 0.25, 0.08, 0.08, 0.65, '#17171a');
      });
      fb.box(0, 0.18, 0.6, 0.18, 0.08, 0.07, '#17171a');
    }
    if (p.headset) {
      /* headset grafite bem identificável: arco, conchas grandes,
         espumas vermelhas #DA0C18, haste de microfone */
      for (var ai = 0; ai <= 10; ai++) {
        var aa = Math.PI * (ai / 10);
        fb.box(Math.cos(aa) * 0.78, Math.sin(aa) * 0.82 + 0.08, -0.02,
          0.17, 0.17, 0.3, '#2b2b30');
      }
      [-1, 1].forEach(function (side) {
        fb.box(side * 0.8, -0.08, 0, 0.3, 0.78, 0.72, '#232327');
        fb.box(side * 0.97, -0.08, 0, 0.1, 0.6, 0.55, '#34343a');
        fb.box(side * 0.82, -0.08, 0.38, 0.32, 0.62, 0.1, '#DA0C18');
        fb.box(side * 0.82, -0.08, -0.38, 0.32, 0.62, 0.1, '#DA0C18');
        fb.box(side * 0.82, 0.32, 0, 0.32, 0.12, 0.66, '#DA0C18');
        fb.box(side * 0.82, -0.48, 0, 0.32, 0.12, 0.66, '#DA0C18');
      });
      /* haste do microfone até a boca */
      fb.box(-0.82, -0.55, 0.3, 0.11, 0.34, 0.11, '#232327', 0.5, 0, 0);
      fb.box(-0.66, -0.62, 0.62, 0.11, 0.11, 0.62, '#232327', 0, 0.35, 0);
      fb.box(-0.42, -0.58, 0.78, 0.3, 0.2, 0.24, '#17171a');
      fb.box(-0.42, -0.58, 0.92, 0.2, 0.12, 0.05, '#DA0C18');
    }
    head.add(fb.build(S.matVoxel));

    /* olhos grandes verticais com brilho + arco de olho fechado */
    var eyes = [];
    [-1, 1].forEach(function (side) {
      var eyeG = new THREE.Group();
      eyeG.position.set(side * 0.31, 0.02, 0.55);
      var eb = new VB(THREE);
      eb.box(0, 0, 0, 0.27, 0.44, 0.08, '#221a16');
      eb.box(0.055, 0.11, 0.05, 0.1, 0.15, 0.035, '#ffffff');
      eb.box(-0.04, -0.1, 0.045, 0.05, 0.06, 0.03, '#ffffff');
      var eyeMesh = eb.build(S.matVoxel);
      eyeMesh.castShadow = false;
      eyeG.add(eyeMesh);
      head.add(eyeG);
      /* arco ∩ do olho fechado (grade de avatares) */
      var arcG = new THREE.Group();
      arcG.position.set(side * 0.31, 0.02, 0.57);
      var ab = new VB(THREE);
      ab.box(-0.13, -0.05, 0, 0.13, 0.08, 0.05, '#221a16', 0, 0, 0.6);
      ab.box(0, 0.04, 0, 0.15, 0.08, 0.05, '#221a16');
      ab.box(0.13, -0.05, 0, 0.13, 0.08, 0.05, '#221a16', 0, 0, -0.6);
      var arcMesh = ab.build(S.matVoxel);
      arcMesh.castShadow = false;
      arcG.add(arcMesh);
      arcG.visible = false;
      head.add(arcG);
      eyes.push({ open: eyeG, arc: arcG });
    });

    /* braços: manga até o punho, mãos cubo de pele */
    var arms = {};
    [-1, 1].forEach(function (side) {
      var arm = new THREE.Group();
      arm.position.set(side * 0.7, 2.28, 0.05);
      var ab2 = new VB(THREE);
      ab2.box(side * 0.1, -0.34, 0.16, 0.4, 0.78, 0.42, p.shirt,
        -0.42, 0, side * 0.14);
      ab2.box(-side * 0.06, -0.66, 0.62, 0.34, 0.34, 0.78, p.shirt,
        0.12, side * -0.18, 0);
      ab2.box(-side * 0.16, -0.72, 1.02, 0.3, 0.24, 0.34, p.skin);
      var armMesh = ab2.build(S.matVoxel);
      arm.add(armMesh);
      body.add(arm);
      arms[side < 0 ? 'L' : 'R'] = arm;
    });
    if (p.key === 'social') { /* celular na mão esquerda */
      var pb = new VB(THREE);
      pb.box(0.16, -0.66, 1.08, 0.34, 0.55, 0.07, '#20242c', -0.5, 0, 0);
      pb.box(0.16, -0.64, 1.12, 0.27, 0.46, 0.03, '#a3c8f0', -0.5, 0, 0);
      arms.L.add(pb.build(S.matVoxel));
    }
    if (p.key === 'comercial') { /* caneta na mão direita */
      var pen = new VB(THREE);
      pen.box(-0.16, -0.78, 1.1, 0.07, 0.07, 0.5, '#DA0C18', 0.5, 0, 0);
      arms.R.add(pen.build(S.matVoxel));
    }

    return { def: p, root: root, body: body, torso: torso,
      head: head, eyes: eyes, arms: arms };
  }

  function buildStation(S, person) {
    var THREE = S.THREE, p = person.def;
    var rand = rng(3000 + Math.floor(p.phase * 100));
    var g = new THREE.Group();
    g.position.set(p.x, p.y, p.z);
    g.scale.setScalar(p.s);
    var DESK_Y = 1.52, DESK_Z = 1.42;

    /* tampo de madeira texturizada com veios + gaveteiro */
    var topTex = woodTexture(THREE, '#c99a63', '110,70,35');
    var top = new THREE.Mesh(new THREE.BoxGeometry(3.5, 0.16, 1.75),
      new THREE.MeshStandardMaterial({ map: topTex, roughness: 0.9 }));
    top.position.set(0, DESK_Y, DESK_Z);
    top.castShadow = true; top.receiveShadow = true;
    g.add(top);
    var db = new VB(THREE);
    var drawerSide = p.plaqueSide === 'right' ? -1 : 1;
    db.box(drawerSide * 1.18, 0.72, DESK_Z, 1.05, 1.42, 1.5, '#b98a52');
    for (var dr = 0; dr < 3; dr++) {
      db.box(drawerSide * 1.18, 0.32 + dr * 0.46, DESK_Z + 0.78,
        0.88, 0.36, 0.06, '#c9a06b');
      db.box(drawerSide * 1.18, 0.32 + dr * 0.46, DESK_Z + 0.84,
        0.34, 0.07, 0.06, '#6b4226');
    }
    [-1, 1].forEach(function (side) {
      if (side === drawerSide) return;
      db.box(side * 1.58, 0.72, DESK_Z - 0.68, 0.16, 1.44, 0.16, '#8a5a2e');
      db.box(side * 1.58, 0.72, DESK_Z + 0.68, 0.16, 1.44, 0.16, '#8a5a2e');
    });
    db.box(0, 1.34, DESK_Z - 0.78, 3.3, 0.2, 0.12, '#a9763f');

    /* notebook prateado: base, teclado entre funcionário e tela,
       tampa com só o "H" vermelho nas costas */
    var nbZ = DESK_Z + 0.18;
    db.box(0, DESK_Y + 0.13, nbZ, 1.55, 0.09, 1.05, '#c8ccd2');
    db.box(0, DESK_Y + 0.19, nbZ - 0.08, 1.34, 0.04, 0.62, '#3a3f47');
    for (var kr = 0; kr < 4; kr++) {
      for (var kc = 0; kc < 10; kc++) {
        db.box(-0.58 + kc * 0.13, DESK_Y + 0.22,
          nbZ - 0.32 + kr * 0.15, 0.1, 0.035, 0.11,
          (kr + kc) % 7 === 0 ? SECTORS[p.key].color : '#e8eaed');
      }
    }
    db.box(0, DESK_Y + 0.2, nbZ + 0.36, 0.55, 0.03, 0.3, '#aeb4bc');
    /* teclado externo ENTRE o funcionário e a tela */
    var kbZ = DESK_Z - 0.52;
    db.box(0, DESK_Y + 0.12, kbZ, 1.5, 0.08, 0.5, '#2b2b30');
    for (var kr2 = 0; kr2 < 3; kr2++) {
      for (var kc2 = 0; kc2 < 11; kc2++) {
        db.box(-0.64 + kc2 * 0.128, DESK_Y + 0.175,
          kbZ - 0.15 + kr2 * 0.15, 0.1, 0.04, 0.11, '#e8eaed');
      }
    }
    db.box(0, DESK_Y + 0.175, kbZ + 0.17, 0.62, 0.04, 0.1, '#e8eaed');
    /* mouse */
    db.box(0.98, DESK_Y + 0.15, kbZ, 0.26, 0.14, 0.4, '#3a3f47');
    db.box(0.98, DESK_Y + 0.23, kbZ - 0.08, 0.08, 0.04, 0.14,
      SECTORS[p.key].color);

    /* tampa do notebook inclinada, costas p/ a câmera */
    var lid = new THREE.Group();
    lid.position.set(0, DESK_Y + 0.16, nbZ + 0.52);
    lid.rotation.x = 0.16;
    var lidMesh = roundedBoxMesh(THREE, 1.55, 1.12, 0.09, 0.05,
      '#d4d8dd', S.matVoxel);
    lidMesh.position.y = 0.56;
    lid.add(lidMesh);
    var hPlane = texPlane(THREE, 0.62, 0.62, S.hTex, true);
    hPlane.position.set(0, 0.56, 0.06);
    lid.add(hPlane);
    g.add(lid);

    /* plaquinha creme/madeira inclinada, nome legível */
    var plaqueSideX = p.plaqueSide === 'right' ? 1.02 : -1.02;
    var plaque = new THREE.Group();
    plaque.position.set(plaqueSideX, DESK_Y + 0.18, DESK_Z + 0.7);
    plaque.rotation.x = -0.34;
    var plaqueBase = roundedBoxMesh(THREE, 1.54, 0.5, 0.07, 0.03,
      '#a9763f', S.matVoxel);
    plaque.add(plaqueBase);
    var plaqueFace = texPlane(THREE, 1.48, 0.44,
      plaqueTexture(THREE, p.plaque));
    plaqueFace.position.z = 0.045;
    plaque.add(plaqueFace);
    g.add(plaque);
    db.box(plaqueSideX, DESK_Y + 0.06, DESK_Z + 0.44, 0.14, 0.12, 0.4,
      '#8a5a2e', 0.5, 0, 0);

    /* caneca na cor do setor + plantinha + folha de pauta */
    var mugX = plaqueSideX * 0.6;
    db.box(mugX, DESK_Y + 0.24, DESK_Z + 0.42, 0.34, 0.34, 0.34, p.mug);
    db.box(mugX, DESK_Y + 0.4, DESK_Z + 0.42, 0.28, 0.04, 0.28, '#4a2f1d');
    db.box(mugX + (mugX > 0 ? 0.24 : -0.24), DESK_Y + 0.24,
      DESK_Z + 0.42, 0.1, 0.2, 0.08, p.mug);
    plantInPot(db, -plaqueSideX * 0.62, DESK_Y + 0.08, DESK_Z - 0.62,
      0.55, rand, '#f3e3d3');
    /* folha de pauta sobre a mesa */
    var sheetX = plaqueSideX * 0.55;
    db.box(sheetX, DESK_Y + 0.1, DESK_Z - 0.42, 0.62, 0.03, 0.82,
      '#fdfaf2', 0, 0.18, 0);
    for (var sl = 0; sl < 4; sl++) {
      db.box(sheetX, DESK_Y + 0.125, DESK_Z - 0.68 + sl * 0.17,
        0.46 - sl * 0.06, 0.015, 0.06, '#b9ac93', 0, 0.18, 0);
    }
    db.box(sheetX, DESK_Y + 0.13, DESK_Z - 0.78, 0.4, 0.02, 0.1,
      '#DA0C18', 0, 0.18, 0);

    /* objeto-assinatura por setor */
    var sigX = -plaqueSideX * 1.08, sigZ = DESK_Z - 0.52;
    if (p.signature === 'pencils') { /* porta-lápis */
      db.box(sigX, DESK_Y + 0.28, sigZ, 0.36, 0.42, 0.36, '#159a9c');
      ['#DA0C18', '#e8b34b', '#3f7fd0', '#2f9e63'].forEach(
        function (pc, i) {
          db.box(sigX - 0.1 + (i % 2) * 0.18, DESK_Y + 0.68,
            sigZ - 0.08 + Math.floor(i / 2) * 0.16,
            0.06, 0.55, 0.06, pc, (rand() - 0.5) * 0.3, 0,
            (rand() - 0.5) * 0.3);
        });
    } else if (p.signature === 'notebooks') { /* cadernos empilhados */
      db.box(sigX, DESK_Y + 0.16, sigZ, 0.72, 0.14, 0.95, '#DA0C18',
        0, 0.12, 0);
      db.box(sigX, DESK_Y + 0.3, sigZ, 0.66, 0.13, 0.88, '#20242c',
        0, -0.08, 0);
      db.box(sigX, DESK_Y + 0.43, sigZ, 0.6, 0.12, 0.8, '#e8b34b',
        0, 0.2, 0);
    } else if (p.signature === 'headsetStand') { /* fone no suporte */
      db.box(sigX, DESK_Y + 0.13, sigZ, 0.5, 0.08, 0.5, '#20242c');
      db.box(sigX, DESK_Y + 0.55, sigZ, 0.1, 0.8, 0.1, '#3a3f47');
      for (var ai2 = 0; ai2 <= 8; ai2++) {
        var aa2 = Math.PI * (ai2 / 8);
        db.box(sigX + Math.cos(aa2) * 0.34,
          DESK_Y + 0.78 + Math.sin(aa2) * 0.34, sigZ,
          0.11, 0.11, 0.16, '#232327');
      }
      [-1, 1].forEach(function (side) {
        db.box(sigX + side * 0.36, DESK_Y + 0.68, sigZ,
          0.16, 0.42, 0.38, '#232327');
        db.box(sigX + side * 0.36, DESK_Y + 0.68, sigZ + 0.2,
          0.17, 0.34, 0.06, '#DA0C18');
      });
    } else if (p.signature === 'books') { /* livros em pé */
      booksRow(db, sigX - 0.42, DESK_Y + 0.08, sigZ, 5, rand, 1);
      db.box(sigX + 0.42, DESK_Y + 0.3, sigZ, 0.1, 0.45, 0.45, '#8a5a2e');
    } else if (p.signature === 'calendar') {
      var cal = texPlane(THREE, 0.72, 0.72, calendarTexture(THREE));
      cal.position.set(sigX, DESK_Y + 0.52, sigZ);
      cal.rotation.x = -0.22;
      g.add(cal);
      db.box(sigX, DESK_Y + 0.5, sigZ - 0.06, 0.78, 0.78, 0.06,
        '#a9763f', -0.22, 0, 0);
      db.box(sigX - 0.55, DESK_Y + 0.42, sigZ + 0.35, 0.34, 0.34, 0.04,
        '#ffd94d', -0.3, 0.2, 0.1);
      db.box(sigX + 0.5, DESK_Y + 0.36, sigZ + 0.42, 0.3, 0.3, 0.04,
        '#ffb3c7', -0.3, -0.15, -0.08);
    }

    g.add(db.build(S.matVoxel));
    return g;
  }

  /* ---------- gato cinza: só dormindo / sentado ---------- */
  function catHead(S, vb, x, y, z, s, closedEyes) {
    var head = roundedBoxMesh(S.THREE, 0.82 * s, 0.7 * s, 0.68 * s,
      0.3 * s, '#84898f', S.matVoxel);
    head.position.set(x, y, z);
    voxelBlock(vb, x, y, z, 0.98 * s, 0.85 * s, 0.82 * s,
      ['#8d9299', '#84898f', '#969ca3'], rng(80), 2.7);
    /* orelhas com interior rosa */
    [-1, 1].forEach(function (side) {
      vb.box(x + side * 0.34 * s, y + 0.52 * s, z, 0.3 * s, 0.42 * s,
        0.16 * s, '#7c8187', 0, 0, side * -0.18);
      vb.box(x + side * 0.34 * s, y + 0.5 * s, z + 0.09 * s,
        0.17 * s, 0.26 * s, 0.05 * s, '#f2a7b8', 0, 0, side * -0.18);
    });
    /* listras da testa */
    [-0.18, 0, 0.18].forEach(function (dx) {
      vb.box(x + dx * s, y + 0.4 * s, z + 0.3 * s, 0.09 * s, 0.2 * s,
        0.08 * s, '#6e737a');
    });
    /* focinho claro, nariz, boca */
    vb.box(x, y - 0.2 * s, z + 0.38 * s, 0.52 * s, 0.34 * s, 0.14 * s,
      '#c9ccd1');
    vb.box(x, y - 0.1 * s, z + 0.47 * s, 0.16 * s, 0.11 * s, 0.06 * s,
      '#e58aa0');
    vb.box(x - 0.08 * s, y - 0.26 * s, z + 0.46 * s, 0.13 * s, 0.05 * s,
      0.04 * s, '#5a5e64', 0, 0, 0.5);
    vb.box(x + 0.08 * s, y - 0.26 * s, z + 0.46 * s, 0.13 * s, 0.05 * s,
      0.04 * s, '#5a5e64', 0, 0, -0.5);
    /* bigodes */
    [-1, 1].forEach(function (side) {
      for (var wi = 0; wi < 3; wi++) {
        vb.box(x + side * 0.52 * s, y + (-0.08 - wi * 0.1) * s,
          z + 0.42 * s, 0.42 * s, 0.025 * s, 0.025 * s, '#e8eaed',
          0, side * -0.25, side * (0.12 - wi * 0.14));
      }
    });
    if (closedEyes) {
      [-1, 1].forEach(function (side) {
        vb.box(x + side * 0.26 * s - 0.09 * s, y + 0.06 * s,
          z + 0.42 * s, 0.13 * s, 0.06 * s, 0.05 * s, '#33373d',
          0, 0, 0.55);
        vb.box(x + side * 0.26 * s + 0.09 * s, y + 0.06 * s,
          z + 0.42 * s, 0.13 * s, 0.06 * s, 0.05 * s, '#33373d',
          0, 0, -0.55);
        vb.box(x + side * 0.26 * s, y + 0.13 * s, z + 0.42 * s,
          0.14 * s, 0.06 * s, 0.05 * s, '#33373d');
      });
    } else {
      [-1, 1].forEach(function (side) {
        vb.box(x + side * 0.26 * s, y + 0.08 * s, z + 0.42 * s,
          0.17 * s, 0.26 * s, 0.06 * s, '#22262b');
        vb.box(x + side * 0.29 * s, y + 0.15 * s, z + 0.46 * s,
          0.06 * s, 0.09 * s, 0.03 * s, '#ffffff');
      });
    }
    return head;
  }

  function buildCat(S) {
    var THREE = S.THREE;
    var group = new THREE.Group();
    group.position.set(CAT_POS.x, 0, CAT_POS.z);

    /* --- dormindo: corpo enrolado, barriguinha respirando --- */
    var sleep = new THREE.Group();
    var sb = new VB(THREE);
    var bodySleep = roundedBoxMesh(THREE, 2.5, 0.95, 1.55, 0.42,
      '#8d9299', S.matVoxel);
    bodySleep.position.set(-0.25, 0.5, 0);
    sleep.add(bodySleep);
    voxelBlock(sb, -0.25, 0.52, 0, 2.55, 1.0, 1.6,
      ['#8d9299', '#84898f', '#969ca3'], rng(77), 2.7);
    /* listras no dorso */
    for (var i = 0; i < 5; i++) {
      sb.box(-1.15 + i * 0.45, 0.98, 0, 0.16, 0.1, 1.1, '#6e737a');
    }
    /* patinhas dianteiras esticadas */
    sb.box(1.05, 0.18, 0.42, 0.95, 0.3, 0.34, '#7c8187');
    sb.box(1.05, 0.18, -0.05, 0.95, 0.3, 0.34, '#84898f');
    sb.box(1.52, 0.18, 0.42, 0.22, 0.3, 0.36, '#c9ccd1');
    sb.box(1.52, 0.18, -0.05, 0.22, 0.3, 0.36, '#c9ccd1');
    /* rabo enrolado ao redor com ponta listrada */
    for (var ti = 0; ti < 7; ti++) {
      var ta = -0.4 + ti * 0.42;
      sb.box(-0.25 + Math.cos(ta) * 1.45, 0.22,
        Math.sin(ta) * 0.95 + 0.25, 0.34, 0.3, 0.34,
        ti % 2 ? '#6e737a' : '#8d9299');
    }
    var sleepHeadMesh = catHead(S, sb, 1.05, 0.62, 0.55, 1.05, true);
    sleepHeadMesh.rotation.z = -0.14;
    sleep.add(sleepHeadMesh);
    sleep.add(sb.build(S.matVoxel));
    /* barriguinha (grupo próprio p/ respirar) */
    var belly = roundedBoxMesh(THREE, 1.5, 0.72, 0.5, 0.3,
      '#a7abb2', S.matVoxel);
    belly.position.set(-0.35, 0.42, 0.72);
    sleep.add(belly);
    group.add(sleep);

    /* --- sentado: rabo balançando --- */
    var sit = new THREE.Group();
    var tb = new VB(THREE);
    var haunch = roundedBoxMesh(THREE, 1.55, 1.15, 1.3, 0.45,
      '#8d9299', S.matVoxel);
    haunch.position.set(0, 0.58, -0.1);
    sit.add(haunch);
    var chest = roundedBoxMesh(THREE, 1.1, 1.25, 0.95, 0.4,
      '#969ca3', S.matVoxel);
    chest.position.set(0, 1.35, 0.12);
    sit.add(chest);
    voxelBlock(tb, 0, 0.62, -0.1, 1.6, 1.2, 1.35,
      ['#8d9299', '#84898f', '#969ca3'], rng(78), 2.7);
    voxelBlock(tb, 0, 1.38, 0.12, 1.14, 1.3, 1.0,
      ['#969ca3', '#8d9299', '#a7abb2'], rng(79), 2.7);
    tb.box(0, 1.25, 0.58, 0.62, 0.95, 0.14, '#c9ccd1'); /* peito claro */
    for (var si = 0; si < 3; si++) {
      tb.box(-0.55 + si * 0.55, 1.02, 0.55, 0.14, 0.34, 0.08, '#6e737a');
    }
    /* patas dianteiras + patinhas */
    [-1, 1].forEach(function (side) {
      tb.box(side * 0.32, 0.55, 0.52, 0.34, 1.1, 0.36, '#84898f');
      tb.box(side * 0.32, 0.13, 0.68, 0.4, 0.26, 0.55, '#c9ccd1');
      tb.box(side * 0.78, 0.16, 0.35, 0.5, 0.32, 0.85, '#7c8187');
      tb.box(side * 0.78, 0.16, 0.82, 0.52, 0.3, 0.3, '#c9ccd1');
    });
    var sitHeadMesh = catHead(S, tb, 0, 2.45, 0.18, 1.12, false);
    sit.add(sitHeadMesh);
    sit.add(tb.build(S.matVoxel));
    /* rabo sentado (grupo próprio p/ balançar) */
    var tail = new THREE.Group();
    tail.position.set(0.72, 0.25, -0.25);
    var tailB = new VB(THREE);
    for (var tj = 0; tj < 6; tj++) {
      var tt = tj / 5;
      tailB.box(Math.sin(tt * 1.9) * 0.55, tt * 1.15,
        -Math.cos(tt * 1.2) * 0.25, 0.32, 0.34, 0.32,
        tj % 2 ? '#6e737a' : '#8d9299');
    }
    tail.add(tailB.build(S.matVoxel));
    sit.add(tail);
    sit.visible = false;
    group.add(sit);

    /* área de clique generosa (invisível, só raycast) */
    var hit = new THREE.Mesh(new THREE.BoxGeometry(4.6, 3.2, 3.2),
      new THREE.MeshBasicMaterial({ visible: false }));
    hit.position.set(0, 1.3, 0.3);
    hit.name = 'catHit';
    group.add(hit);

    return { group: group, sleep: sleep, sit: sit, belly: belly,
      tail: tail, hit: hit, sitHead: sitHeadMesh,
      sleepHead: sleepHeadMesh };
  }

  /* ---------- animação da cena ---------- */
  function smooth01(v) {
    v = Math.max(0, Math.min(1, v));
    return v * v * (3 - 2 * v);
  }
  /* janela do comportamento-assinatura de cada setor */
  function behaviorAmt(t, phase, cycle, dur) {
    var p = (t + phase * 3.7) % cycle;
    if (p > dur) return 0;
    return smooth01(Math.min(p / 0.7, (dur - p) / 0.7, 1));
  }

  function animateScene(S, t, dt) {
    var speaking = S.speaking; /* {sector, partner, until} ou null */
    var notifSector = S.notifSector; /* setor olhando p/ o cartão */

    S.people.forEach(function (person) {
      var p = person.def, ph = p.phase;
      var isSpeaking = speaking && speaking.sector === p.key;
      var isListening = speaking && speaking.partner === p.key;
      var lookNotif = notifSector === p.key;

      /* respiração perceptível, dessincronizada */
      var breath = Math.sin(t * 1.7 + ph * 2.1);
      person.body.position.y = breath * 0.045;
      person.body.rotation.z = Math.sin(t * 0.85 + ph * 2.1) * 0.012;
      person.body.rotation.y = Math.sin(t * 0.4 + ph * 1.7) * 0.035;
      person.torso.scale.y = 1 + breath * 0.018;
      person.torso.scale.x = 1 + breath * 0.01;

      /* olhar: vagueia, olha o parceiro ao falar/ouvir, olha o
         cartão de notificação quando é do seu setor */
      var yaw = Math.sin(t * 0.45 + ph * 1.9) * 0.2;
      var pitch = 0.1 + Math.sin(t * 0.6 + ph) * 0.07;
      if (isSpeaking || isListening) {
        var otherKey = isSpeaking ? speaking.partner : speaking.sector;
        var other = PEOPLE.filter(function (x) {
          return x.key === otherKey;
        })[0];
        if (other) {
          yaw = Math.max(-0.55, Math.min(0.55,
            Math.atan2(other.x - p.x, 6) * 0.9));
          pitch = 0.02;
        }
      }
      if (lookNotif) { yaw = 0.62; pitch = 0.34; }
      person.head.rotation.y += (yaw - person.head.rotation.y) *
        Math.min(1, dt * 5);
      person.head.rotation.x += (pitch - person.head.rotation.x) *
        Math.min(1, dt * 5);
      person.head.rotation.z = Math.sin(t * 0.5 + ph * 3) * 0.045 +
        (isListening ? Math.sin(t * 3.2 + ph) * 0.05 : 0);
      if (isListening) { /* quem ouve acena */
        person.head.rotation.x += Math.max(0,
          Math.sin(t * 2.6 + ph)) * 0.09;
      }

      /* piscada 180/360/180 com arco de olho fechado */
      var blink = blinkFactor(t, ph);
      person.eyes.forEach(function (eye) {
        eye.open.scale.y = Math.max(0.08, blink);
        eye.arc.visible = blink < 0.35;
        eye.open.visible = blink >= 0.35;
      });

      /* digitação contida (mãos atrás do notebook) */
      var typeSpeed = p.key === 'ads' ? 13 : 9.5;
      var typing = 0.75 + Math.sin(t * 0.35 + ph * 2.7) * 0.25;
      var armL = Math.sin(t * typeSpeed + ph) * 0.075 * typing;
      var armR = Math.sin(t * typeSpeed + ph + Math.PI) * 0.075 * typing;
      var rotZL = 0, rotZR = 0, rotXL = armL, rotXR = armR;

      /* comportamento próprio por setor */
      var amt = 0;
      if (p.key === 'social') {
        /* expressiva: confere o celular e gesticula */
        amt = behaviorAmt(t, ph, 15, 3.4);
        rotXL += -amt * 0.95; rotZL += amt * 0.35;
        rotXR += -amt * 0.55 + Math.sin(t * 6) * 0.16 * amt;
        rotZR += -amt * 0.5;
        person.head.rotation.z += amt * 0.1;
      } else if (p.key === 'publicitario') {
        /* pausa pensando: mão no queixo, olhar p/ cima */
        amt = behaviorAmt(t, ph, 17, 3.8);
        rotXR += -amt * 1.25; rotZR += amt * 0.42;
        rotXL *= (1 - amt);
        person.head.rotation.x += -amt * 0.22;
        person.head.rotation.z += amt * 0.12;
      } else if (p.key === 'comercial') {
        /* atende no headset e anota no bloco */
        amt = behaviorAmt(t, ph, 14, 4.2);
        rotXR += amt * (0.22 + Math.sin(t * 8.5) * 0.09);
        rotZR += -amt * 0.18;
        person.head.rotation.x += amt * (0.14 +
          Math.max(0, Math.sin(t * 2.2)) * 0.08);
        person.head.rotation.z += amt * 0.08;
      } else if (p.key === 'dados') {
        /* ajusta os óculos e compara telas */
        amt = behaviorAmt(t, ph, 16, 3.2);
        rotXR += -amt * 1.35; rotZR += amt * 0.3;
        person.head.rotation.y += amt * Math.sin(t * 1.8) * 0.3;
      } else if (p.key === 'ads') {
        /* digita concentrado, inclinado p/ a tela */
        amt = behaviorAmt(t, ph, 13, 4.5);
        rotXL += Math.sin(t * 15 + ph) * 0.05 * amt;
        rotXR += Math.sin(t * 15 + ph + 2) * 0.05 * amt;
        person.body.rotation.x = amt * 0.07;
        person.head.rotation.x += amt * 0.1;
      }
      if (p.key !== 'ads') person.body.rotation.x = 0;

      if (isSpeaking) { /* quem fala gesticula */
        rotXR += -0.5 + Math.sin(t * 5.2 + ph) * 0.22;
        rotZR += -0.35;
        rotXL += -0.3 + Math.cos(t * 4.4 + ph) * 0.16;
        rotZL += 0.3;
      }
      if (isListening && p.key === 'comercial') {
        rotXR += 0.18 + Math.sin(t * 8) * 0.07; /* anota ouvindo */
      }
      person.arms.L.rotation.x = rotXL;
      person.arms.R.rotation.x = rotXR;
      person.arms.L.rotation.z = rotZL;
      person.arms.R.rotation.z = rotZR;
    });

    /* relógio de parede na hora real */
    if (S.clock) {
      var now = new Date();
      S.clock.min.rotation.z =
        -(now.getMinutes() + now.getSeconds() / 60) / 60 * Math.PI * 2;
      S.clock.hour.rotation.z =
        -((now.getHours() % 12) + now.getMinutes() / 60) / 12 *
        Math.PI * 2;
    }
    /* vapor do café */
    if (S.steam) {
      S.steam.forEach(function (m, i) {
        var cycle = ((t * 0.45 + i * 0.33) % 1);
        m.position.y = 1.95 + cycle * 0.75;
        m.position.x = -0.95 + (i - 1) * 0.13 +
          Math.sin(t * 2 + i * 2) * 0.05 * cycle;
        m.material.opacity = 0.38 * (1 - cycle);
        var sc = 0.7 + cycle * 0.9;
        m.scale.set(sc, sc, sc);
      });
    }

    /* gato: alterna a cada ~16–25s, transição de 1,3s */
    var cat = S.cat;
    if (t >= S.catNext) {
      S.catState = S.catState === 'sleep' ? 'sit' : 'sleep';
      persist.catState = S.catState;
      S.catSwitchAt = t;
      S.catNext = t + 16 + Math.random() * 9;
    }
    var trans = smooth01((t - S.catSwitchAt) / 1.3);
    var sleepAmt = S.catState === 'sleep' ? trans : 1 - trans;
    cat.sleep.visible = sleepAmt > 0.02;
    cat.sit.visible = sleepAmt < 0.98;
    var pop = 1 + Math.sin(trans * Math.PI) * 0.06;
    cat.sleep.scale.setScalar(Math.max(0.02, sleepAmt) * pop);
    cat.sit.scale.setScalar(Math.max(0.02, 1 - sleepAmt) * pop);
    cat.sleep.position.y = (1 - sleepAmt) * -0.4;
    cat.sit.position.y = sleepAmt * -0.4;
    if (cat.sleep.visible) { /* barriguinha respirando */
      var cb = Math.sin(t * 2.1) * 0.5 + 0.5;
      cat.belly.scale.set(1 + cb * 0.05, 1 + cb * 0.13, 1 + cb * 0.1);
      cat.sleepHead.rotation.z = -0.14 + Math.sin(t * 2.1) * 0.015;
    }
    if (cat.sit.visible) { /* rabo balançando + cabeça curiosa */
      cat.tail.rotation.z = Math.sin(t * 2.6) * 0.38;
      cat.tail.rotation.x = Math.sin(t * 1.7) * 0.1;
      cat.sitHead.rotation.z = Math.sin(t * 0.7) * 0.05;
      cat.sit.scale.y = Math.max(0.02, 1 - sleepAmt) * pop *
        (1 + Math.sin(t * 1.9) * 0.012);
    }
  }

  /* ---------- montagem da cena WebGL ---------- */
  function initScene(S) {
    var THREE = S.THREE;
    var renderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true, powerPreference: 'high-performance'
      });
    } catch (e) { return false; }
    if (!renderer || !renderer.getContext()) return false;
    S.renderer = renderer;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.shadowMap.autoUpdate = true;
    renderer.outputEncoding = THREE.sRGBEncoding;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.02;
    S.pixelRatio = Math.min(1.25, window.devicePixelRatio || 1);
    renderer.setPixelRatio(S.pixelRatio);
    renderer.domElement.className = 'ha-canvas';
    renderer.domElement.setAttribute('role', 'img');
    renderer.domElement.setAttribute('aria-label',
      'Agência Hard em 3D voxel: cinco funcionários trabalhando ' +
      'e um gato cinza no tapete. Clique no gato para ouvir o ' +
      'ronronar ou o miado.');
    S.stage.insertBefore(renderer.domElement, S.stage.firstChild);
    S.canvas = renderer.domElement;

    var scene = S.scene = new THREE.Scene();
    scene.background = new THREE.Color('#f6e3c8');
    scene.fog = new THREE.Fog('#f6e3c8', 48, 78);

    /* luz quente suave de diorama */
    scene.add(new THREE.HemisphereLight(0xfff2dd, 0xb98a52, 0.58));
    var sun = new THREE.DirectionalLight(0xffdfae, 1.12);
    sun.position.set(9, 15, 12);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    sun.shadow.camera.left = -17; sun.shadow.camera.right = 17;
    sun.shadow.camera.top = 15; sun.shadow.camera.bottom = -6;
    sun.shadow.camera.near = 2; sun.shadow.camera.far = 45;
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.03;
    sun.shadow.radius = 4;
    scene.add(sun);
    var fill = new THREE.DirectionalLight(0xdfeaff, 0.2);
    fill.position.set(-11, 8, 14);
    scene.add(fill);
    var warm = new THREE.PointLight(0xffd9a0, 0.32, 30);
    warm.position.set(0, 8.5, 5);
    scene.add(warm);

    S.matVoxel = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.94, metalness: 0 });
    S.textures = [];
    S.hTex = hTexture(THREE);
    S.textures.push(S.hTex);

    buildRoom(S);
    S.people = PEOPLE.map(function (p) {
      var person = buildPerson(S, p);
      scene.add(person.root);
      scene.add(buildStation(S, person));
      return person;
    });
    S.cat = buildCat(S);
    scene.add(S.cat.group);
    S.raycaster = new THREE.Raycaster();

    S.camera = new THREE.PerspectiveCamera(40, 16 / 9, 0.1, 120);
    resizeScene(S);
    return true;
  }

  /* 3 enquadramentos por aspect: >=1,45 / >=1,05 / retrato */
  function frameCamera(S, aspect) {
    var cam = S.camera;
    if (aspect >= 1.45) {
      cam.fov = 37;
      cam.position.set(0, 7.3, 18.4);
      cam.lookAt(0, 3.0, -1.5);
    } else if (aspect >= 1.05) {
      cam.fov = 41;
      cam.position.set(0, 8.1, 20.2);
      cam.lookAt(0, 3.0, -1.4);
    } else {
      cam.fov = 45;
      cam.position.set(0, 9.4, 22.6);
      cam.lookAt(0, 2.95, -1.1);
    }
    cam.aspect = aspect;
    cam.updateProjectionMatrix();
  }
  function resizeScene(S) {
    if (!S.renderer || !S.stage) return;
    var w = S.stage.clientWidth, h = S.stage.clientHeight;
    if (!w || !h) return;
    S.viewW = w; S.viewH = h;
    S.renderer.setSize(w, h, false);
    frameCamera(S, w / h);
    positionBubble();
  }

  function projectToStage(S, vec3) {
    var v = vec3.clone().project(S.camera);
    return {
      x: (v.x * 0.5 + 0.5) * S.viewW,
      y: (-v.y * 0.5 + 0.5) * S.viewH,
      behind: v.z > 1
    };
  }
  function headAnchor(S, sectorKey) {
    var person = S.people.filter(function (x) {
      return x.def.key === sectorKey;
    })[0];
    if (!person) return null;
    var pos = new S.THREE.Vector3();
    person.head.getWorldPosition(pos);
    pos.y += 1.35 * person.def.s;
    return projectToStage(S, pos);
  }
  function catAnchor(S) {
    return projectToStage(S,
      new S.THREE.Vector3(CAT_POS.x, 2.1, CAT_POS.z));
  }

  /* ============================================================
     Runtime (DOM) — mount idempotente / setData / unmount
     O app.js atual só chama mount(el, ctx) a cada render (nunca
     setData/unmount ao trocar de aba): por isso mount cancela
     RAF/listeners/WebGL anteriores, atualiza os dados a cada
     chamada e a memória (vistos, arcos, gato) vive no módulo.
     ============================================================ */
  var state = null;
  var persist = {
    seen: {}, arcMemory: { used: {}, last: null }, prevCtx: null,
    catState: 'sleep', sleepEmojiAlt: false, purrOffset: 0,
    convCount: 0, nextArcAt: 0, stripIdx: 0,
    audio: null, comp: null, buffers: {}, currentSource: null
  };
  (function loadSeen() {
    try {
      var raw = global.localStorage &&
        global.localStorage.getItem('hard-agencia-notifs-vistos');
      if (raw) {
        JSON.parse(raw).slice(-200).forEach(function (id) {
          persist.seen[id] = 1;
        });
      }
    } catch (e) { /* sem localStorage: vistos só na sessão */ }
  })();
  function saveSeen() {
    try {
      if (!global.localStorage) return;
      var ids = Object.keys(persist.seen).slice(-200);
      global.localStorage.setItem('hard-agencia-notifs-vistos',
        JSON.stringify(ids));
    } catch (e) {}
  }

  var threePromise = null;
  function loadThree() {
    if (global.THREE) return Promise.resolve(global.THREE);
    if (threePromise) return threePromise;
    var base = scriptBase();
    var candidates = [base + 'vendor/three.min.js',
      'js/vendor/three.min.js', './js/vendor/three.min.js'];
    threePromise = candidates.reduce(function (chain, url) {
      return chain.catch(function () {
        return new Promise(function (resolve, reject) {
          var s = document.createElement('script');
          s.src = url;
          s.onload = function () {
            if (global.THREE) resolve(global.THREE);
            else reject(new Error('sem THREE'));
          };
          s.onerror = function () { reject(new Error('falha ' + url)); };
          document.head.appendChild(s);
        });
      });
    }, Promise.reject(new Error('inicio')));
    threePromise.catch(function () { threePromise = null; });
    return threePromise;
  }

  var ICON_GRID = '<svg viewBox="0 0 24 24" aria-hidden="true">' +
    '<rect x="4" y="4" width="7" height="7" rx="1.5" fill="currentColor"/>' +
    '<rect x="13" y="4" width="7" height="7" rx="1.5" fill="currentColor"/>' +
    '<rect x="4" y="13" width="7" height="7" rx="1.5" fill="currentColor"/>' +
    '<rect x="13" y="13" width="7" height="7" rx="1.5" fill="currentColor"/>' +
    '</svg>';
  var ICON_FS = '<svg viewBox="0 0 24 24" aria-hidden="true">' +
    '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" fill="none" ' +
    'stroke="currentColor" stroke-width="2.4" stroke-linecap="round" ' +
    'stroke-linejoin="round"/></svg>';
  var ICON_FS_EXIT = '<svg viewBox="0 0 24 24" aria-hidden="true">' +
    '<path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5" fill="none" ' +
    'stroke="currentColor" stroke-width="2.4" stroke-linecap="round" ' +
    'stroke-linejoin="round"/></svg>';

  function mount(rootEl, ctx) {
    if (!rootEl) return api;
    unmount(); /* idempotente: cancela tudo da montagem anterior */
    var S = state = {
      root: rootEl, ctx: ctx || {}, timers: [], cleanups: [],
      raf: 0, destroyed: false, sceneReady: false, fallback: false,
      catState: persist.catState,
      catNext: 0, catSwitchAt: -10, catClicks: 0,
      notifQueue: [], notifVisible: 0, notifSector: null,
      speaking: null, bubble: null, bubbleSector: null,
      stripPaused: false, idleTimer: 0, fpsEma: 60, qualityStep: 0,
      lastFrameAt: 0, textures: [], people: []
    };
    rootEl.innerHTML = '';
    var root = S.el = el('div', 'ha-root');
    var stage = S.stage = el('div', 'ha-stage');
    root.appendChild(stage);
    rootEl.appendChild(root);

    /* controles discretos só ícone: grade (painel) + tela cheia */
    var controls = el('div', 'ha-controls');
    var btnPanel = el('button', 'ha-btn', ICON_GRID);
    btnPanel.type = 'button';
    btnPanel.title = 'Ver painel';
    btnPanel.setAttribute('aria-label', 'Ver painel');
    btnPanel.addEventListener('click', function () { navigate('hoje'); });
    var btnFs = S.btnFs = el('button', 'ha-btn', ICON_FS);
    btnFs.type = 'button';
    btnFs.title = 'Tela cheia';
    btnFs.setAttribute('aria-label', 'Tela cheia');
    btnFs.addEventListener('click', toggleFullscreen);
    controls.appendChild(btnPanel);
    controls.appendChild(btnFs);
    stage.appendChild(controls);

    S.notifBox = el('div', 'ha-notifs');
    stage.appendChild(S.notifBox);
    S.strip = el('div', 'ha-strip');
    stage.appendChild(S.strip);
    S.loading = el('div', 'ha-loading',
      '<span class="ha-loading-dot"></span> Montando a Agência…');
    stage.appendChild(S.loading);

    /* listeners com limpeza registrada */
    function on(target, ev, fn, opts) {
      target.addEventListener(ev, fn, opts);
      S.cleanups.push(function () {
        target.removeEventListener(ev, fn, opts);
      });
    }
    S.on = on;
    on(document, 'fullscreenchange', onFsChange);
    ['pointermove', 'pointerdown', 'touchstart', 'keydown']
      .forEach(function (ev) {
        on(root, ev, pokeIdle, { passive: true });
      });
    on(window, 'resize', function () { resizeScene(S); });
    if (typeof ResizeObserver !== 'undefined') {
      S.ro = new ResizeObserver(function () { resizeScene(S); });
      S.ro.observe(stage);
    }
    on(S.strip, 'mouseenter', function () { S.stripPaused = true; });
    on(S.strip, 'mouseleave', function () { S.stripPaused = false; });
    on(S.strip, 'touchstart', function () {
      S.stripPaused = true;
      later(function () { S.stripPaused = false; }, 7000);
    }, { passive: true });

    /* dados: 1ª vez = avisos iniciais; remontagem = só o que mudou
       (vistos persistem, nada repete a cada render do app.js) */
    if (persist.prevCtx) {
      enqueueNotifs(diffNotifications(persist.prevCtx, S.ctx));
    } else {
      enqueueNotifs(initialNotifications(S.ctx));
    }
    persist.prevCtx = S.ctx;
    renderStrip(true);
    S.stripTimer = setInterval(function () {
      if (!S.stripPaused) renderStrip(false);
    }, 7000);
    /* primeira conversa em ~6,2s (sem reiniciar a cada remontagem) */
    var delay = persist.nextArcAt
      ? Math.max(1200, persist.nextArcAt - Date.now())
      : 6200;
    scheduleConversation(delay);

    /* watchdog: se a cena não abrir em 7s, fallback legível
       com botão de tentar de novo — nunca tela morta */
    S.watchdog = setTimeout(function () {
      if (state !== S || S.destroyed || S.sceneReady || S.fallback) return;
      if (S.loading) { S.loading.remove(); S.loading = null; }
      buildFallback(S, 'A cena 3D demorou para abrir neste navegador.');
    }, 7000);
    /* cena 3D: Three.js vendorizado sob demanda */
    loadThree().then(function (THREE) {
      if (state !== S || S.destroyed) return;
      S.THREE = THREE;
      var ok = false;
      try { ok = initScene(S); } catch (e) { ok = false; }
      if (S.loading) { S.loading.remove(); S.loading = null; }
      clearTimeout(S.watchdog);
      if (!ok) { buildFallback(S); return; }
      S.sceneReady = true;
      on(S.canvas, 'webglcontextlost', function (ev) {
        ev.preventDefault();
        cancelAnimationFrame(S.raf);
    clearTimeout(S.watchdog);
        S.sceneReady = false;
        if (S.canvas) S.canvas.remove();
        buildFallback(S, 'O navegador perdeu o contexto 3D.');
      });
      S.catNext = performance.now() / 1000 + 16 + Math.random() * 9;
      S.catSwitchAt = performance.now() / 1000 - 2;
      on(S.canvas, 'pointerdown', onCanvasTap);
      on(S.canvas, 'pointermove', onCanvasHover);
      resizeScene(S);
      S.raf = requestAnimationFrame(frame);
    }).catch(function () {
      if (state !== S || S.destroyed) return;
      clearTimeout(S.watchdog);
      if (S.loading) { S.loading.remove(); S.loading = null; }
      buildFallback(S);
    });
    return api;
  }

  function buildFallback(S, reason) {
    if (S.fallback) return;
    /* sem WebGL: cena estática equivalente + selo declarado */
    S.fallback = true;
    var fb = el('div', 'ha-fallback');
    var team = PEOPLE.map(function (p) {
      return '<div class="ha-person"><b><span class="ha-dot" style="' +
        'background:' + SECTORS[p.key].color + '"></span>' +
        SECTORS[p.key].label + '</b><span>' + p.plaque +
        ' · trabalhando nas pautas do painel</span></div>';
    }).join('');
    fb.innerHTML =
      '<span class="ha-static-seal">Cena estática neste navegador</span>' +
      '<h2>Agência Hard</h2>' +
      '<p>' + escHtml(reason || 'Este navegador não abriu a cena 3D;') +
      ' a equipe continua aqui.</p>' +
      '<p><button type="button" class="ha-retry">Tentar abrir a cena de novo</button> ' +
      '<button type="button" class="ha-retry ha-go-panel">Ir para o painel</button></p>' +
      '<div class="ha-team">' + team + '</div>' +
      '<p class="ha-status"></p>' +
      '<div class="ha-fallback-cat" role="button" tabindex="0" ' +
      'aria-label="Acariciar o gato">🐱<span class="ha-cat-emoji-slot">' +
      '</span></div>';
    S.stage.insertBefore(fb, S.stage.firstChild);
    S.fallbackStatus = fb.querySelector('.ha-status');
    var catEl = fb.querySelector('.ha-fallback-cat');
    function tap() {
      catClicked(fb.querySelector('.ha-cat-emoji-slot'));
    }
    catEl.addEventListener('click', tap);
    catEl.addEventListener('keydown', function (ev) {
      if (ev.key === 'Enter' || ev.key === ' ') {
        ev.preventDefault(); tap();
      }
    });
    var retryBtn = fb.querySelector('.ha-retry');
    if (retryBtn) retryBtn.addEventListener('click', function () {
      mount(S.root, S.ctx);
    });
    var goBtn = fb.querySelector('.ha-go-panel');
    if (goBtn) goBtn.addEventListener('click', function () {
      navigate('hoje');
    });
    S.catTimer = setInterval(function () {
      S.catState = S.catState === 'sleep' ? 'sit' : 'sleep';
      persist.catState = S.catState;
    }, 20000);
  }

  function navigate(tab, pautaId) {
    if (state && state.ctx &&
        typeof state.ctx.onNavigate === 'function') {
      /* app.js: ("pautas", pautaId) abre Pautas com o card destacado */
      state.ctx.onNavigate(tab, pautaId);
    }
  }

  /* ---------- tela cheia nativa + inatividade (3s) ---------- */
  function toggleFullscreen() {
    if (!state) return;
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(function () {});
    } else if (state.el.requestFullscreen) {
      state.el.requestFullscreen().catch(function () {});
    }
  }
  function onFsChange() {
    if (!state) return;
    var fs = document.fullscreenElement === state.el;
    state.btnFs.innerHTML = fs ? ICON_FS_EXIT : ICON_FS;
    state.btnFs.title = fs ? 'Sair da tela cheia' : 'Tela cheia';
    state.el.classList.remove('ha-idle');
    pokeIdle();
    resizeScene(state);
  }
  function pokeIdle() {
    if (!state) return;
    state.el.classList.remove('ha-idle');
    clearTimeout(state.idleTimer);
    if (document.fullscreenElement === state.el) {
      state.idleTimer = setTimeout(function () {
        if (state) state.el.classList.add('ha-idle');
      }, 3000);
    }
  }

  /* ---------- loop + qualidade adaptativa ---------- */
  function frame(now) {
    var S = state;
    if (!S || S.destroyed || !S.sceneReady) return;
    S.raf = requestAnimationFrame(frame);
    var dt = S.lastFrameAt
      ? Math.min(0.05, (now - S.lastFrameAt) / 1000) : 0.016;
    S.lastFrameAt = now;
    if (document.hidden) return;
    /* pixelRatio <=1,5, cai p/ 1,25 e 1 se o FPS não sustentar */
    if (dt > 0) {
      S.fpsEma = S.fpsEma * 0.95 + (1 / Math.max(dt, 0.001)) * 0.05;
      if (S.fpsEma < 42 && S.qualityStep < 2 && now > 6000 &&
          now - (S.qualityAt || 0) > 4000) {
        S.qualityStep++;
        S.qualityAt = now;
        S.pixelRatio = [1.25, 1, 0.85][S.qualityStep];
        if (S.qualityStep >= 2 && S.renderer.shadowMap) {
          S.renderer.shadowMap.enabled = false;
          S.scene.traverse(function (o) {
            if (o.material) o.material.needsUpdate = true;
          });
        }
        S.renderer.setPixelRatio(
          Math.min(S.pixelRatio, window.devicePixelRatio || 1));
        resizeScene(S);
      }
    }
    try {
      animateScene(S, now / 1000, dt);
      S.renderer.render(S.scene, S.camera);
    } catch (e) {
      cancelAnimationFrame(S.raf);
      S.sceneReady = false;
      if (S.canvas) S.canvas.remove();
      buildFallback(S, 'A cena 3D travou neste navegador.');
      return;
    }
    positionBubble();
  }

  /* ---------- gato: clique generoso, emoji + áudio real ------ */
  function catHitScreen(S, ev) {
    var rect = S.canvas.getBoundingClientRect();
    var px = ev.clientX - rect.left, py = ev.clientY - rect.top;
    /* raycast no volume do gato */
    var ndc = new S.THREE.Vector2(
      (px / rect.width) * 2 - 1, -(py / rect.height) * 2 + 1);
    S.raycaster.setFromCamera(ndc, S.camera);
    if (S.raycaster.intersectObject(S.cat.hit).length) return true;
    /* área generosa ao redor (36–64% da largura da cena útil) */
    var a = catAnchor(S);
    var rx = rect.width * 0.19, ry = rect.height * 0.17;
    var dx = (px - a.x) / rx, dy = (py - (a.y + ry * 0.4)) / ry;
    return dx * dx + dy * dy <= 1;
  }
  function onCanvasTap(ev) {
    if (state && state.sceneReady && catHitScreen(state, ev)) {
      catClicked(null);
    }
  }
  var hoverAt = 0;
  function onCanvasHover(ev) {
    var now = performance.now();
    if (!state || !state.sceneReady || now - hoverAt < 90) return;
    hoverAt = now;
    state.canvas.classList.toggle('ha-cat-hover',
      catHitScreen(state, ev));
  }

  var SIT_EMOJIS = ['😿', '🍗', '😾', '💧', '😸', '😻', '😺'];
  function catClicked(emojiSlot) {
    var S = state;
    if (!S) return;
    S.catClicks++;
    var emoji;
    if (S.catState === 'sleep') {
      persist.sleepEmojiAlt = !persist.sleepEmojiAlt;
      emoji = persist.sleepEmojiAlt ? '❤️' : '💤';
    } else {
      /* sentado: triste/fome/raiva/sede/feliz/apaixonado/surpreso,
         nunca emoji de sono */
      emoji = SIT_EMOJIS[S.catClicks % SIT_EMOJIS.length];
    }
    if (emojiSlot) {
      emojiSlot.textContent = ' ' + emoji + ' ♪';
    } else if (S.stage && S.sceneReady) {
      var a = catAnchor(S);
      [emoji, '♪'].forEach(function (ch, i) {
        var e = el('div', 'ha-cat-emoji' + (i ? ' ha-note' : ''), ch);
        e.style.left = (a.x + (i ? 34 : 0)) + 'px';
        e.style.top = (a.y - i * 8) + 'px';
        S.stage.appendChild(e);
        setTimeout(function () { e.remove(); }, 1650);
      });
    }
    playCatSound(S.catState);
  }

  function loadGatoAudio() {
    if (global.HardGatoAudio) return Promise.resolve(global.HardGatoAudio);
    var base = scriptBase();
    var candidates = [base + 'gato-audio.js', 'js/gato-audio.js',
      './js/gato-audio.js', 'gato-audio.js'];
    return candidates.reduce(function (chain, url) {
      return chain.catch(function () {
        return new Promise(function (resolve, reject) {
          var s = document.createElement('script');
          s.src = url;
          s.onload = function () {
            if (global.HardGatoAudio) resolve(global.HardGatoAudio);
            else reject(new Error('sem HardGatoAudio'));
          };
          s.onerror = function () { reject(new Error('falha ' + url)); };
          document.head.appendChild(s);
        });
      });
    }, Promise.reject(new Error('inicio')));
  }
  function base64ToBuffer(b64) {
    var bin = atob(b64), buf = new ArrayBuffer(bin.length);
    var view = new Uint8Array(buf);
    for (var i = 0; i < bin.length; i++) view[i] = bin.charCodeAt(i);
    return buf;
  }
  function ensureBuffer(kind) {
    if (persist.buffers[kind]) {
      return Promise.resolve(persist.buffers[kind]);
    }
    return loadGatoAudio().then(function (data) {
      return persist.audio.decodeAudioData(base64ToBuffer(data[kind]));
    }).then(function (buf) {
      persist.buffers[kind] = buf;
      return buf;
    });
  }
  function playCatSound(catState) {
    var AC = global.AudioContext || global.webkitAudioContext;
    if (!AC) return;
    if (!persist.audio) {
      persist.audio = new AC();
      persist.comp = persist.audio.createDynamicsCompressor();
      persist.comp.threshold.value = -18;
      persist.comp.ratio.value = 6;
      persist.comp.connect(persist.audio.destination);
    }
    /* sem botão de ativação e sem cooldown: o clique é o gesto e
       cada clique recomeça o som do zero, sem sobrepor. */
    if (persist.audio.state === 'suspended') persist.audio.resume();
    if (persist.currentSource) {
      try { persist.currentSource.stop(); } catch (e) {}
      persist.currentSource = null;
    }
    var kind = catState === 'sleep' ? 'purr' : 'miau';
    ensureBuffer(kind).then(function (buf) {
      if (persist.currentSource) {
        try { persist.currentSource.stop(); } catch (e) {}
      }
      var src = persist.audio.createBufferSource();
      src.buffer = buf;
      var gain = persist.audio.createGain();
      var now = persist.audio.currentTime;
      if (kind === 'purr') {
        /* trecho de 5s avançando pelo arquivo; ganho 0,95 */
        var maxOff = Math.max(0, buf.duration - 5);
        var offset = maxOff ? (persist.purrOffset % maxOff) : 0;
        persist.purrOffset += 5.3;
        gain.gain.setValueAtTime(0.95, now);
        gain.gain.setValueAtTime(0.95, now + 4.5);
        gain.gain.linearRampToValueAtTime(0.0001, now + 5);
        src.connect(gain); gain.connect(persist.comp);
        src.start(now, offset, 5.05);
      } else {
        gain.gain.setValueAtTime(0.65, now);
        src.connect(gain); gain.connect(persist.comp);
        src.start(now);
      }
      persist.currentSource = src;
      src.onended = function () {
        if (persist.currentSource === src) persist.currentSource = null;
      };
    }).catch(function () { /* emoji já saiu; áudio é bônus */ });
  }

  /* ---------- conversas WhatsApp (arcos de dados reais) ------ */
  function later(fn, ms) {
    var id = setTimeout(function () {
      if (state && !state.destroyed) fn();
    }, ms);
    if (state) state.timers.push(id);
    return id;
  }
  function scheduleConversation(delay) {
    persist.nextArcAt = Date.now() + delay;
    later(runArc, delay);
  }
  var OFFICE_MOMENTS = [
    [['social', 'O gato dormiu no tapete de novo. Quem acorda ele?'],
     ['comercial', 'Ninguém. Ele é o único aqui com meta batida: dormir.'],
     ['social', 'Justo. Café pra gente e silêncio pra ele, então.']],
    [['publicitario', 'Quem pegou a última xícara da estação de café?'],
     ['ads', 'Culpado. Mas devolvo lavada, promessa de campanha.'],
     ['publicitario', 'Aceito. Café novo sai em cinco minutos.']],
    [['dados', 'A plantinha da minha mesa ganhou folha nova.'],
     ['social', 'Crescimento orgânico de verdade, sem Ads.'],
     ['dados', 'Registrado: +1 folha, retenção de 100%.']],
    [['comercial', 'Alguém viu meu bloco de anotações?'],
     ['publicitario', 'Do lado do cavalete, onde você sempre deixa.'],
     ['comercial', 'Achei. Um dia eu anoto onde guardo as anotações.']]
  ];
  function runArc() {
    var S = state;
    if (!S) return;
    if (S.notifVisible > 0) { /* notificação pausa a conversa */
      scheduleConversation(3000);
      return;
    }
    persist.convCount++;
    var chosen;
    if (persist.convCount % 5 === 0) {
      /* a cada 5 conversas: momento escritório */
      var m = OFFICE_MOMENTS[
        Math.floor(persist.convCount / 5) % OFFICE_MOMENTS.length];
      chosen = arc('escritorio:' + persist.convCount, 'escritorio', m);
    } else {
      chosen = pickArc(buildArcs(S.ctx), persist.arcMemory);
    }
    if (!chosen) {
      scheduleConversation(20000);
      return;
    }
    playMessage(chosen, 0);
  }
  function playMessage(arcChosen, idx) {
    var S = state;
    if (!S) return;
    if (S.notifVisible > 0 && idx > 0) {
      later(function () { playMessage(arcChosen, idx); }, 3000);
      return;
    }
    if (idx >= arcChosen.messages.length) {
      hideBubble();
      S.speaking = null;
      /* pausa refinada entre arcos: 18,5–30,8s */
      scheduleConversation(18500 + Math.random() * 12300);
      return;
    }
    var msg = arcChosen.messages[idx];
    var partner = arcChosen.messages[idx + 1]
      ? arcChosen.messages[idx + 1].sector
      : (arcChosen.messages[idx - 1] || {}).sector;
    S.speaking = { sector: msg.sector, partner: partner };
    showBubble(msg.sector, null, idx); /* digitando: três pontos */
    var typingMs = Math.min(4000, 1400 + msg.text.length * 26);
    later(function () {
      showBubble(msg.sector, msg.text, idx);
      var showMs = Math.min(8000, 4200 + msg.text.length * 45);
      later(function () { playMessage(arcChosen, idx + 1); }, showMs);
    }, typingMs);
  }
  var FALLBACK_ANCHORS = {
    social: [22, 38], comercial: [50, 38], ads: [78, 38],
    publicitario: [34, 26], dados: [66, 26]
  };
  function showBubble(sector, text, idx) {
    var S = state;
    if (!S) return;
    hideBubble(true);
    if (S.fallbackStatus) {
      S.fallbackStatus.textContent = text
        ? SECTORS[sector].label + ': ' + text
        : SECTORS[sector].label + ' está digitando…';
      return;
    }
    /* ✓✓ azul só na bolha verde do 2º participante */
    var green = idx === 1;
    var b = el('div', 'ha-bubble' + (text ? '' : ' ha-typing') +
      (green ? ' ha-green' : ''));
    b.innerHTML = '<div class="ha-who"><span class="ha-dot" style="' +
      'background:' + SECTORS[sector].color + '"></span>' +
      escHtml(SECTORS[sector].label) + '</div>' +
      (text
        ? '<div class="ha-txt">' + escHtml(text) +
          (green ? '<span class="ha-ticks">✓✓</span>' : '') + '</div>'
        : '<div class="ha-txt"><i></i><i></i><i></i></div>');
    S.stage.appendChild(b);
    S.bubble = b;
    S.bubbleSector = sector;
    positionBubble();
  }
  function positionBubble() {
    var S = state;
    if (!S || !S.bubble || !S.bubbleSector) return;
    var a = null;
    if (S.sceneReady && S.people.length) {
      a = headAnchor(S, S.bubbleSector);
    }
    if (!a || a.behind) {
      var pct = FALLBACK_ANCHORS[S.bubbleSector] || [50, 30];
      a = { x: S.stage.clientWidth * pct[0] / 100,
            y: S.stage.clientHeight * pct[1] / 100 };
    }
    /* balão acompanha a cabeça sem sair do cartão */
    var bw = S.bubble.offsetWidth || 220;
    var x = Math.max(bw / 2 + 8,
      Math.min(S.stage.clientWidth - bw / 2 - 8, a.x));
    S.bubble.style.left = x + 'px';
    S.bubble.style.top = Math.max(64, a.y) + 'px';
  }
  function hideBubble(immediate) {
    var S = state;
    if (!S || !S.bubble) return;
    var b = S.bubble;
    S.bubble = null; S.bubbleSector = null;
    if (immediate) { b.remove(); return; }
    b.classList.add('ha-out');
    setTimeout(function () { b.remove(); }, 320);
  }

  /* ---------- notificações por setor (cartão creme) ---------- */
  function enqueueNotifs(list) {
    var S = state;
    if (!S) return;
    arr(list).forEach(function (n) {
      if (!n || persist.seen[n.id]) return;
      persist.seen[n.id] = 1;
      S.notifQueue.push(n);
    });
    saveSeen();
    pumpNotifs();
    renderQueueChip();
  }
  function pumpNotifs() {
    var S = state;
    if (!S) return;
    while (S.notifVisible < 1 && S.notifQueue.length) {
      showNotif(S.notifQueue.shift());
    }
    renderQueueChip();
  }
  function renderQueueChip() {
    var S = state;
    if (!S || !S.notifBox) return;
    var chip = S.notifBox.querySelector('.ha-queue-chip');
    if (S.notifQueue.length) {
      if (!chip) {
        chip = el('div', 'ha-queue-chip');
        S.notifBox.appendChild(chip);
      }
      chip.textContent = '+' + S.notifQueue.length + ' na fila';
      S.notifBox.appendChild(chip); /* sempre por último */
    } else if (chip) {
      chip.remove();
    }
  }
  function showNotif(n) {
    var S = state;
    S.notifVisible++;
    S.notifSector = n.sector;
    var sector = SECTORS[n.sector] || SECTORS.social;
    var card = el('div', 'ha-notif' + (n.urgent ? ' ha-urgent' : ''));
    card.style.borderLeftColor = sector.color;
    card.setAttribute('role', 'button');
    card.setAttribute('tabindex', '0');
    card.innerHTML =
      '<span class="ha-ico" style="background:' + sector.color + '">' +
        iconSvg(n.icon) + '</span>' +
      '<span class="ha-body"><span class="ha-sector" style="color:' +
        sector.color + '">' + escHtml(sector.label) + '</span>' +
      '<span class="ha-msg">' + escHtml(n.text) + '</span></span>' +
      '<button type="button" class="ha-close" ' +
        'aria-label="Fechar aviso">×</button>' +
      (n.urgent ? '' : '<span class="ha-notif-bar"></span>');
    var done = false;
    function dismiss() {
      if (done) return;
      done = true;
      card.classList.add('ha-out');
      setTimeout(function () {
        card.remove();
        if (state === S) {
          S.notifVisible--;
          if (!S.notifVisible) S.notifSector = null;
          pumpNotifs();
        }
      }, 300);
    }
    card.querySelector('.ha-close').addEventListener('click',
      function (ev) {
        ev.stopPropagation();
        dismiss();
      });
    card.addEventListener('click', function () {
      dismiss();
      navigate(n.tab, n.pautaId);
    });
    card.addEventListener('keydown', function (ev) {
      if (ev.key === 'Enter' || ev.key === ' ') {
        ev.preventDefault();
        dismiss();
        navigate(n.tab, n.pautaId);
      }
    });
    /* entra antes do chip da fila */
    var chip = S.notifBox.querySelector('.ha-queue-chip');
    if (chip) S.notifBox.insertBefore(card, chip);
    else S.notifBox.appendChild(card);
    if (!n.urgent) {
      /* barrinha de 8s e expira sozinha; urgente/teste persistem */
      requestAnimationFrame(function () {
        var bar = card.querySelector('.ha-notif-bar');
        if (bar) bar.style.width = '0%';
      });
      later(dismiss, 8000);
    }
  }

  /* ---------- faixa inferior (pílula creme) ---------- */
  var NET_ORDER = ['instagram', 'facebook', 'tiktok', 'youtube', 'x'];
  var NET_GLYPH = { instagram: '◎', facebook: 'f', tiktok: '♪',
    youtube: '▶', x: 'X' };
  function richStripItems(ctx) {
    ctx = ctx || {};
    var items = [];
    var pautas = arr(ctx.pautas);
    if (pautas.length) {
      var central = pautas.filter(function (p) {
        return p && p.stage === 'materiais';
      }).length;
      var prod = pautas.filter(function (p) {
        return p && p.stage === 'em_producao';
      }).length;
      var pronta = pautas.filter(function (p) {
        return p && p.stage === 'pronta';
      }).length;
      items.push({ kind: 'queue',
        text: 'Fila · Central ' + central + ' · Produção ' + prod +
          ' · Pronta ' + pronta });
    }
    var latest = latestReadings(ctx.readings);
    NET_ORDER.forEach(function (net) {
      var r = latest.filter(function (x) {
        return str(x.network).toLowerCase() === net;
      })[0];
      if (!r) return;
      var parts = [];
      if (r.followers != null) {
        parts.push(fmtNum(r.followers) + ' seguidores');
      }
      if (r.views != null) parts.push(fmtNum(r.views) + ' views');
      if (!parts.length) return;
      var d = readingDelta(ctx.readings, r);
      var deltaTxt = '';
      if (d && d.followers != null && r.followers) {
        var prev = Number(r.followers) - d.followers;
        if (prev > 0 && d.followers !== 0) {
          var pct = Math.abs(d.followers / prev * 100);
          deltaTxt = (d.followers > 0 ? ' ▲ ' : ' ▼ ') +
            pct.toFixed(1).replace('.', ',') + '%';
        }
      }
      items.push({ kind: 'net', network: net,
        label: networkLabel(net), color: networkColor(net),
        glyph: NET_GLYPH[net] || '•',
        text: parts.join(' · ') + deltaTxt,
        up: d && d.followers > 0, down: d && d.followers < 0 });
    });
    var today = todayStr();
    var next = pautas.filter(function (p) {
      return p && p.planned_date &&
        str(p.planned_date).slice(0, 10) >= today &&
        p.stage !== 'postada' && p.stage !== 'descartada';
    }).sort(function (a, b) {
      return str(a.planned_date) < str(b.planned_date) ? -1 : 1;
    })[0];
    if (next) {
      items.push({ kind: 'next',
        text: 'Próxima postagem · ' + trunc(next.title, 44) + ' (' +
          str(next.planned_date).slice(8, 10) + '/' +
          str(next.planned_date).slice(5, 7) + ')' });
    }
    if (!items.length) {
      items = stripItems(ctx).map(function (it) {
        return { kind: 'net', label: it.label, color: it.color,
          glyph: it.label ? it.label[0] : '•', text: it.text };
      });
    }
    return items;
  }
  function lastUpdateText(ctx) {
    if (!ctx || !ctx.lastUpdate) return '';
    var d = new Date(ctx.lastUpdate);
    if (isNaN(d)) return '';
    var hhmm;
    try {
      hhmm = new Intl.DateTimeFormat('pt-BR', {
        hour: '2-digit', minute: '2-digit', hour12: false,
        timeZone: 'America/Sao_Paulo'
      }).format(d);
    } catch (e) {
      hhmm = String(d.getHours()).padStart(2, '0') + ':' +
        String(d.getMinutes()).padStart(2, '0');
    }
    return 'Última atualização ' + hhmm;
  }
  function renderStrip(reset) {
    var S = state;
    if (!S || !S.strip) return;
    var items = richStripItems(S.ctx);
    if (reset) persist.stripIdx = 0;
    var item = items.length
      ? items[persist.stripIdx % items.length] : null;
    var activeIdx = items.length ? persist.stripIdx % items.length : -1;
    persist.stripIdx++;
    var dots = items.map(function (_, i) {
      return '<i class="' + (i === activeIdx ? 'ha-on' : '') + '"></i>';
    }).join('');
    S.strip.innerHTML =
      '<span class="ha-strip-main ha-fade">' +
      (item && item.label
        ? '<span class="ha-net" style="background:' + item.color +
          '">' + escHtml(item.glyph || item.label[0]) + '</span>' +
          '<b>' + escHtml(item.label) + '</b><span class="ha-sep">·</span>'
        : '') +
      '<span>' + escHtml(item ? item.text : 'Agência Hard') +
      '</span></span>' +
      '<span class="ha-strip-dots">' + dots + '</span>' +
      '<span class="ha-strip-update">' +
      escHtml(lastUpdateText(S.ctx)) + '</span>';
  }

  /* ---------- API ---------- */
  function setData(ctx) {
    var S = state;
    if (!S || S.destroyed) return;
    var prev = S.ctx;
    S.ctx = ctx || {};
    enqueueNotifs(diffNotifications(prev, S.ctx));
    persist.prevCtx = S.ctx;
    renderStrip(false);
  }
  function unmount() {
    var S = state;
    if (!S) return;
    S.destroyed = true;
    state = null;
    cancelAnimationFrame(S.raf);
    S.timers.forEach(clearTimeout);
    clearInterval(S.stripTimer);
    clearInterval(S.catTimer);
    clearTimeout(S.idleTimer);
    if (S.ro) S.ro.disconnect();
    S.cleanups.forEach(function (fn) { try { fn(); } catch (e) {} });
    if (persist.currentSource) {
      try { persist.currentSource.stop(); } catch (e) {}
      persist.currentSource = null;
    }
    if (S.scene) {
      S.scene.traverse(function (obj) {
        if (obj.geometry) obj.geometry.dispose();
        if (obj.material) {
          var mats = Array.isArray(obj.material)
            ? obj.material : [obj.material];
          mats.forEach(function (m) {
            if (m.map) m.map.dispose();
            m.dispose();
          });
        }
      });
    }
    S.textures.forEach(function (t) { try { t.dispose(); } catch (e) {} });
    if (S.renderer) {
      S.renderer.dispose();
      if (S.renderer.forceContextLoss) S.renderer.forceContextLoss();
      if (S.canvas && S.canvas.parentNode) S.canvas.remove();
    }
    if (document.fullscreenElement === S.el) {
      document.exitFullscreen().catch(function () {});
    }
    if (S.el && S.el.parentNode) S.el.remove();
    if (S.root) S.root.innerHTML = '';
  }

  var api = { mount: mount, unmount: unmount, setData: setData };
  /* funções puras expostas para teste headless */
  api._test = {
    buildArcs: buildArcs, pickArc: pickArc,
    initialNotifications: initialNotifications,
    diffNotifications: diffNotifications, stripItems: stripItems,
    richStripItems: richStripItems,
    latestReadings: latestReadings, readingDelta: readingDelta,
    blinkFactor: blinkFactor, gestureAmt: gestureAmt,
    behaviorAmt: behaviorAmt, lastUpdateText: lastUpdateText,
    SECTORS: SECTORS, PEOPLE: PEOPLE, CAT_POS: CAT_POS,
    SIT_EMOJIS: SIT_EMOJIS,
    _scene: { VB: VB, buildRoom: buildRoom, buildPerson: buildPerson,
      buildStation: buildStation, buildCat: buildCat,
      roundedBoxMesh: roundedBoxMesh, frameCamera: frameCamera,
      animateScene: animateScene }
  };
  global.HardAgencia = api;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
