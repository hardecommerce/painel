// Aba Agentes — Painel de Pautas Hard (externo)
// Crachás voxel dos 5 funcionários + conselho de planejamento.
// Motor 100% local e determinístico (regras por setor sobre os dados
// reais do painel): sem IA externa, sem custo, sem número inventado.
// Ninguém aqui aprova pauta, cria roteiro ou publica — só aconselha.
// API: window.HardAgentes = { mount(el, ctx), analisar(ctx, pautaId, pergunta), AGENTES }
// ctx = { pautas, readings, bulletinEditions, bulletinItems, stories,
//         calendarContents, role, onNavigate }  (+ hoje opcional p/ teste)
(function (global) {
  "use strict";

  // ---------- os 5 funcionários (mesmos do painel interno) ----------
  var AGENTES = [
    { id: "social-media", cargo: "Social Media", setor: "Conteúdo e redes",
      cor: "#14b8a6", cor2: "#ec4899", codigo: "HARD-SM-01",
      funcao: "Calendário, stories e o que sai em cada rede.",
      pele: "#f2c49b", cabelo: "#ec4899", roupa: "#0f766e", roupaClara: "#14b8a6", tipo: "sm" },
    { id: "publicitario", cargo: "Publicitário", setor: "Criação e posicionamento",
      cor: "#e8b34b", cor2: "#8a5a2b", codigo: "HARD-PB-02",
      funcao: "Gancho, ideia e como a Hard aparece no nicho.",
      pele: "#c98a5a", cabelo: "#5b3a1e", roupa: "#e8b34b", roupaClara: "#f5c86e", tipo: "pb" },
    { id: "comercial", cargo: "Comercial", setor: "Leads e conversão",
      cor: "#3ecf8e", cor2: "#DA0C18", codigo: "HARD-CM-03",
      funcao: "CTA, direct e transformar atenção em conversa.",
      pele: "#8a5a3b", cabelo: "#1c1c22", roupa: "#1e7a4c", roupaClara: "#3ecf8e", tipo: "cm" },
    { id: "consultor-dados", cargo: "Consultor de Dados", setor: "Leituras e evidência",
      cor: "#4f8ff7", cor2: "#93c5fd", codigo: "HARD-CD-04",
      funcao: "Números conferidos, leitura 24h/72h/7 dias.",
      pele: "#f7d7b5", cabelo: "#2b2b33", roupa: "#2563eb", roupaClara: "#4f8ff7", tipo: "cd" },
    { id: "gestao-ads", cargo: "Gestão de Ads", setor: "Ads e margem",
      cor: "#DA0C18", cor2: "#7f1d1d", codigo: "HARD-GA-05",
      funcao: "Publicidade, ROAS e a conta que sobra no fim.",
      pele: "#e0a878", cabelo: "#17171c", roupa: "#DA0C18", roupaClara: "#f01622", tipo: "ga" },
  ];

  var esc = function (s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  };
  var fmt = function (v) { return v == null ? "—" : Number(v).toLocaleString("pt-BR"); };
  var pct = function (v) {
    return (v > 0 ? "+" : "") + v.toFixed(1).replace(".", ",") + "%";
  };

  // ---------- avatar voxel (SVG próprio, sem imagem externa) ----------
  // Cubo voxel: face frontal + topo + lateral sombreados, acessório por setor.
  function voxelSVG(a, size) {
    var r = function (x, y, w, h, fill, extra) {
      return '<rect x="' + x + '" y="' + y + '" width="' + w + '" height="' + h +
        '" fill="' + fill + '"' + (extra || "") + "/>";
    };
    var p = function (pts, fill) { return '<polygon points="' + pts + '" fill="' + fill + '"/>'; };
    var s = "";
    s += '<svg class="ha-voxel" viewBox="0 0 96 96" width="' + (size || 96) + '" height="' +
      (size || 96) + '" role="img" aria-label="Avatar voxel: ' + esc(a.cargo) + '">';
    s += "<defs><linearGradient id=\"ha-bg-" + a.id + '" x1="0" y1="0" x2="1" y2="1">' +
      '<stop offset="0" stop-color="' + a.cor + '" stop-opacity=".55"/>' +
      '<stop offset="1" stop-color="#0a0a0c" stop-opacity=".9"/></linearGradient></defs>';
    s += r(0, 0, 96, 96, "url(#ha-bg-" + a.id + ")");
    // grade voxel de fundo
    for (var gx = 8; gx < 96; gx += 12) s += r(gx, 0, 1, 96, "rgba(255,255,255,.06)");
    for (var gy = 8; gy < 96; gy += 12) s += r(0, gy, 96, 1, "rgba(255,255,255,.06)");
    // tronco / roupa (bloco com lateral sombreada)
    s += p("70,62 80,56 80,96 70,96", shade(a.roupa, -38));
    s += r(26, 62, 44, 34, a.roupa);
    s += r(26, 62, 44, 6, a.roupaClara);
    s += r(42, 54, 12, 10, shade(a.pele, -18)); // pescoço
    if (a.tipo === "ga") { // hoodie: capuz atrás + cordões
      s += p("24,58 30,30 66,30 72,58 64,58 64,38 32,38 32,58", shade(a.roupa, -30));
      s += r(43, 70, 3, 12, "#fff") + r(51, 70, 3, 12, "#fff");
      s += r(38, 84, 20, 8, shade(a.roupa, -26)); // bolso canguru
    }
    if (a.tipo === "cd") { // gráfico de barras na camiseta
      s += r(38, 78, 5, 9, "#fff") + r(46, 73, 5, 14, "#93c5fd") + r(54, 68, 5, 19, "#fff");
    }
    if (a.tipo === "pb") s += r(44, 70, 9, 9, "#17171c"); // bloco/logo no peito
    if (a.tipo === "sm") s += r(60, 72, 10, 16, "#17171c") + r(62, 75, 6, 9, a.cor2); // celular
    // cabeça voxel: lateral + topo + frente
    s += p("64,26 72,20 72,52 64,58", shade(a.pele, -34));
    s += p("32,26 40,20 72,20 64,26", shade(a.pele, 16));
    s += r(32, 26, 32, 32, a.pele);
    // cabelo
    if (a.tipo === "sm") { // rosa, longo nas laterais
      s += r(28, 20, 40, 12, a.cabelo) + r(28, 20, 8, 40, a.cabelo) + r(60, 20, 8, 34, shade(a.cabelo, -24));
      s += p("36,20 44,14 76,14 68,20", shade(a.cabelo, 22));
      s += r(28, 20, 40, 4, shade(a.cabelo, 26));
    } else if (a.tipo === "ga") { // capuz por cima, franja curta
      s += r(28, 18, 40, 10, a.roupa) + r(28, 18, 6, 26, shade(a.roupa, -18)) +
           r(62, 18, 6, 26, shade(a.roupa, -34));
      s += r(34, 26, 28, 5, a.cabelo);
    } else {
      s += r(30, 20, 36, 11, a.cabelo);
      s += p("38,20 46,14 74,14 66,20", shade(a.cabelo, 20));
      s += p("66,20 74,14 74,40 66,46", shade(a.cabelo, -22));
      if (a.tipo === "pb") s += r(30, 20, 36, 4, shade(a.cabelo, 34)); // castanho com luz
    }
    // rosto
    s += r(39, 40, 5, 6, "#17171c") + r(53, 40, 5, 6, "#17171c");
    s += r(40, 41, 2, 2, "#fff") + r(54, 41, 2, 2, "#fff");
    s += r(44, 51, 9, 3, shade(a.pele, -70)); // boca
    s += r(35, 48, 5, 3, "rgba(218,12,24,.35)") + r(57, 48, 5, 3, "rgba(218,12,24,.35)");
    if (a.tipo === "cd") { // óculos
      s += '<g fill="none" stroke="#17171c" stroke-width="2.4">' +
        '<rect x="36" y="37" width="12" height="11" rx="2"/>' +
        '<rect x="50" y="37" width="12" height="11" rx="2"/>' +
        '<path d="M48 41h2M36 40l-5-2M62 40l6-3"/></g>';
    }
    if (a.tipo === "cm") { // headset preto-chumbo, espumas vermelhas + microfone
      s += '<path d="M30 44V32a18 14 0 0 1 36 0v12" fill="none" stroke="#23232b" stroke-width="6"/>';
      s += r(24, 40, 10, 18, "#23232b") + r(62, 40, 10, 18, "#23232b");
      s += r(27, 43, 5, 12, "#DA0C18") + r(64, 43, 5, 12, "#DA0C18");
      s += '<path d="M68 58q-2 9-13 10" fill="none" stroke="#23232b" stroke-width="3.4"/>';
      s += r(50, 66, 7, 5, "#DA0C18");
    }
    s += "</svg>";
    return s;
  }
  function shade(hex, amt) {
    var n = parseInt(hex.slice(1), 16);
    var c = [n >> 16, (n >> 8) & 255, n & 255].map(function (v) {
      return Math.max(0, Math.min(255, v + amt));
    });
    return "#" + c.map(function (v) { return v.toString(16).padStart(2, "0"); }).join("");
  }

  // QR decorativo determinístico (não aponta para nada — é enfeite do crachá)
  function qrSVG(seed) {
    var h = 2166136261;
    for (var i = 0; i < seed.length; i++) { h ^= seed.charCodeAt(i); h = Math.imul(h, 16777619); }
    var rnd = function () { h = Math.imul(h ^ (h >>> 15), 2246822519); h ^= h >>> 13; return (h >>> 0) / 4294967296; };
    var N = 21, cell = 3, s = '<svg class="ha-qr" viewBox="0 0 69 69" aria-hidden="true">' +
      '<rect width="69" height="69" rx="6" fill="#fff"/>';
    var finder = function (x, y) {
      return '<rect x="' + (3 + x * cell) + '" y="' + (3 + y * cell) + '" width="21" height="21" fill="#111"/>' +
        '<rect x="' + (6 + x * cell) + '" y="' + (6 + y * cell) + '" width="15" height="15" fill="#fff"/>' +
        '<rect x="' + (9 + x * cell) + '" y="' + (9 + y * cell) + '" width="9" height="9" fill="#111"/>';
    };
    for (var y = 0; y < N; y++) for (var x = 0; x < N; x++) {
      var inFinder = (x < 8 && y < 8) || (x > 12 && y < 8) || (x < 8 && y > 12);
      if (!inFinder && rnd() < 0.44)
        s += '<rect x="' + (3 + x * cell) + '" y="' + (3 + y * cell) + '" width="3" height="3" fill="#111"/>';
    }
    return s + finder(0, 0) + finder(14, 0) + finder(0, 14) + "</svg>";
  }

  // ---------- fatos reais (só contagem do que veio no ctx) ----------
  function dataHoje(ctx) {
    var d = ctx && (ctx.hoje || ctx.now);
    var t = d ? new Date(String(d).length <= 10 ? d + "T12:00:00" : d) : new Date();
    t.setHours(12, 0, 0, 0);
    return t;
  }
  function diasAte(hoje, dataStr) {
    if (!dataStr) return null;
    var d = new Date(String(dataStr).slice(0, 10) + "T12:00:00");
    return Math.round((d - hoje) / 864e5);
  }
  function melhorLeitura(p) {
    var r = (p && p.readings) || {};
    return r["7d"] || r["72h"] || r["24h"] || null;
  }
  function coletarFatos(ctx) {
    ctx = ctx || {};
    var pautas = ctx.pautas || [], readings = ctx.readings || [],
        editions = ctx.bulletinEditions || [], items = ctx.bulletinItems || [],
        stories = ctx.stories || [], calendar = ctx.calendarContents || [];
    var hoje = dataHoje(ctx);
    var hojeStr = hoje.toISOString().slice(0, 10);
    var porStage = {}, porPrioridade = {}, porObjetivo = {}, porFormato = {};
    pautas.forEach(function (p) { porStage[p.stage] = (porStage[p.stage] || 0) + 1; });
    var ativas = pautas.filter(function (p) { return p.stage !== "postada" && p.stage !== "descartada"; });
    ativas.forEach(function (p) {
      if (p.priority) porPrioridade[p.priority] = (porPrioridade[p.priority] || 0) + 1;
      if (p.objective) porObjetivo[p.objective] = (porObjetivo[p.objective] || 0) + 1;
      if (p.format) porFormato[p.format] = (porFormato[p.format] || 0) + 1;
    });
    var vencidas = ativas.filter(function (p) { var d = diasAte(hoje, p.deadline); return d != null && d < 0; });
    var prazo2 = ativas.filter(function (p) { var d = diasAte(hoje, p.deadline); return d != null && d >= 0 && d <= 2; });
    var prazo7 = ativas.filter(function (p) { var d = diasAte(hoje, p.deadline); return d != null && d > 2 && d <= 7; });
    var ig = readings.filter(function (r) { return (r.network || "").toLowerCase() === "instagram"; })
      .slice().sort(function (a, b) { return String(b.period_end).localeCompare(String(a.period_end)); });
    var cur = ig[0] || null;
    var prev = cur ? ig.find(function (r) { return r.period_end < cur.period_start; }) || null : null;
    var duracao = function (r) {
      return r ? Math.round((new Date(r.period_end + "T12:00:00") -
        new Date(r.period_start + "T12:00:00")) / 864e5) : null;
    };
    var comparavel = !!(cur && prev && duracao(cur) === duracao(prev));
    var variacao = function (campo) {
      return comparavel && cur[campo] != null && prev[campo] > 0
        ? (cur[campo] - prev[campo]) / prev[campo] * 100 : null;
    };
    // posts medidos: leitura da pauta + calendário, sem duplicar link
    var vistos = {}, medidos = [];
    pautas.forEach(function (p) {
      var b = melhorLeitura(p);
      if (b && b.views != null) {
        medidos.push({ title: p.title, views: b.views, likes: b.likes, comments: b.comments,
          saves: b.saves, shares: b.shares, keyword: b.keywordComments });
        if (p.link) vistos[p.link] = 1;
      }
    });
    calendar.forEach(function (c) {
      if (c.views == null || (c.link && vistos[c.link])) return;
      medidos.push({ title: c.title, views: c.views, likes: c.likes, comments: c.comments,
        saves: null, shares: null, keyword: null });
    });
    medidos.sort(function (a, b) { return b.views - a.views; });
    var viewsOrd = medidos.map(function (m) { return m.views; }).sort(function (a, b) { return a - b; });
    var mediana = viewsOrd.length
      ? (viewsOrd.length % 2 ? viewsOrd[(viewsOrd.length - 1) / 2]
         : Math.round((viewsOrd[viewsOrd.length / 2 - 1] + viewsOrd[viewsOrd.length / 2]) / 2))
      : null;
    var soma = function (campo) {
      var t = 0, n = 0;
      medidos.forEach(function (m) { if (m[campo] != null) { t += m[campo]; n++; } });
      return n ? t : null;
    };
    var storiesHoje = stories.filter(function (s) { return String(s.posted_at || "").slice(0, 10) === hojeStr; }).length;
    var ultimoStory = stories.map(function (s) { return String(s.posted_at || "").slice(0, 10); })
      .filter(Boolean).sort().pop() || null;
    var ultimaEdicao = editions.map(function (e) { return e.edition_date; }).filter(Boolean).sort().pop() || null;
    return {
      hoje: hojeStr, pautas: pautas, ativas: ativas, porStage: porStage,
      porPrioridade: porPrioridade, porObjetivo: porObjetivo, porFormato: porFormato,
      central: porStage.materiais || 0, aprovadas: porStage.aprovadas || 0,
      emProducao: porStage.em_producao || 0, pronta: porStage.pronta || 0,
      postadas: porStage.postada || 0, descartadas: porStage.descartada || 0,
      urgentes: ativas.filter(function (p) { return p.priority === "urgente"; }).length,
      altas: ativas.filter(function (p) { return p.priority === "alta"; }).length,
      vencidas: vencidas, prazo2: prazo2, prazo7: prazo7,
      semPrazo: ativas.filter(function (p) { return !p.deadline; }).length,
      semCTA: ativas.filter(function (p) { return !p.cta; }).length,
      semObjetivo: ativas.filter(function (p) { return !p.objective; }).length,
      semVerificacao: ativas.filter(function (p) { return !(p.verification || "").trim(); }).length,
      leadAtivas: porObjetivo.lead || 0,
      postadas7d: pautas.filter(function (p) {
        var d = diasAte(hoje, p.published_at); return d != null && d >= -7 && d <= 0;
      }).length,
      cur: cur, prev: prev, varIncomparavel: !!(cur && prev && !comparavel), varViews: variacao("views"), varSeguidores: variacao("followers"),
      bioPor100: cur && cur.profile_visits > 0 && cur.bio_link_taps != null
        ? cur.bio_link_taps / cur.profile_visits * 100 : null,
      medidos: medidos, topo: medidos[0] || null, medianaViews: mediana,
      semComentario: medidos.filter(function (m) { return m.comments === 0; }).length,
      totalSaves: soma("saves"), totalShares: soma("shares"), totalKeyword: soma("keyword"),
      storiesHoje: storiesHoje, storiesTotal: stories.length, ultimoStory: ultimoStory,
      ultimaEdicao: ultimaEdicao, itensBoletim: items.length,
      oportunidades: items.filter(function (i) { return i.kind === "oportunidade"; }).length,
      edicoes: editions.length,
    };
  }

  // ---------- pergunta opcional: tema por palavra-chave (declarado) ----------
  var TEMAS = [
    ["prazo", /prazo|urgent|atras|venc|hoje|amanh|semana|data/],
    ["lead", /lead|comercial|venda|cliente|direct|whatsapp|convers/],
    ["alcance", /alcance|views|visualiza|seguidor|descoberta|viral|reels teste|gancho/],
    ["ads", /ads|roas|margem|publicidade|anúncio|anuncio|taxa|comiss/],
    ["dados", /dado|número|numero|leitura|métrica|metrica|resultado|evidência|evidencia/],
    ["stories", /stor|bastidor|equipe|vinculo|vínculo/],
  ];
  function temaDaPergunta(pergunta) {
    var q = String(pergunta || "").toLowerCase();
    if (!q.trim()) return null;
    for (var i = 0; i < TEMAS.length; i++) if (TEMAS[i][1].test(q)) return TEMAS[i][0];
    return "livre";
  }

  function posicaoDe(score) { return score >= 2 ? "a favor" : score <= -2 ? "contra" : "ajustar"; }
  function agente(id, score, recomendacao, risco, evidencias) {
    var a = AGENTES.find(function (x) { return x.id === id; });
    return { id: a.id, cargo: a.cargo, setor: a.setor, cor: a.cor,
      posicao: posicaoDe(score), recomendacao: recomendacao, risco: risco,
      evidencias: evidencias.filter(Boolean) };
  }

  // ---------- conselho: planejamento geral ----------
  function conselhoGeral(f) {
    var out = [];
    // Social Media — fila que sai + story do dia + cadência
    var sSM = 0;
    if (f.pronta > 0) sSM += 2; else sSM -= 2;
    if (f.storiesHoje > 0) sSM += 1; else sSM -= 2;
    if (f.postadas7d >= 3) sSM += 1; else if (f.postadas7d === 0) sSM -= 1;
    if (f.central > 20) sSM -= 1;
    out.push(agente("social-media", sSM,
      f.pronta === 0
        ? "Nada pronto para postar: escolher 1 da Central e fechar antes de abrir pauta nova."
        : f.storiesHoje === 0
          ? "Tem conteúdo pronto, mas o story de hoje ainda não saiu — story primeiro, feed no horário."
          : "Manter a cadência: story do dia + o que já está pronto, sem furar a fila.",
      f.pronta === 0
        ? "Buraco no feed: a rede parece parada justo quando a descoberta existe."
        : "Fila grande na Central (" + f.central + ") vira estoque parado se ninguém escolhe.",
      ["Pronta para postar: " + f.pronta + " · em produção: " + f.emProducao + " · aprovadas: " + f.aprovadas,
       "Stories hoje: " + f.storiesHoje + (f.ultimoStory ? " (último registro: " + f.ultimoStory + ")" : ""),
       "Postadas nos últimos 7 dias: " + f.postadas7d + " · Central aguardando escolha: " + f.central]));
    // Publicitário — gancho/CTA, mistura de objetivo e formato
    var formatos = Object.keys(f.porFormato);
    var formatoDominante = formatos.sort(function (a, b) { return f.porFormato[b] - f.porFormato[a]; })[0];
    var shareFormato = formatoDominante && f.ativas.length
      ? f.porFormato[formatoDominante] / f.ativas.length * 100 : null;
    var sPB = 0;
    if (f.ativas.length && f.semCTA / f.ativas.length >= 0.5) sPB -= 2;
    else if (f.semCTA > 0) sPB -= 1; else sPB += 1;
    if (Object.keys(f.porObjetivo).length >= 4) sPB += 1;
    if (shareFormato != null && shareFormato >= 90) sPB -= 1;
    if (f.semObjetivo > 0) sPB -= 1;
    out.push(agente("publicitario", sPB,
      f.semCTA > 0
        ? "Antes de produzir, fechar gancho + 1 CTA por palavra-chave nas " + f.semCTA + " pautas ativas sem CTA."
        : "Mistura de objetivos está de pé; o próximo criativo precisa de gancho de conflito, não de número solto.",
      "Conteúdo sem CTA único vira alcance que não conversa — e conversa é o que falta.",
      ["Pautas ativas sem CTA: " + f.semCTA + " de " + f.ativas.length,
       "Objetivos em jogo: " + (Object.keys(f.porObjetivo).map(function (k) {
          return k + " " + f.porObjetivo[k]; }).join(" · ") || "nenhum registrado"),
       formatoDominante ? "Formato dominante: " + formatoDominante + " (" +
          shareFormato.toFixed(0) + "% das ativas)" : "Nenhum formato registrado nas pautas ativas"]));
    // Comercial — lead, CTA de palavra-chave, conversão da bio
    var sCM = 0;
    if (f.leadAtivas >= 3) sCM += 2; else if (f.leadAtivas === 0) sCM -= 2;
    if (f.bioPor100 != null) sCM += f.bioPor100 >= 5 ? 1 : -2;
    if (f.totalKeyword != null) sCM += f.totalKeyword > 0 ? 1 : -1;
    out.push(agente("comercial", sCM,
      f.leadAtivas === 0
        ? "Sem pauta de lead ativa, o funil seca: priorizar 1 conta com ferramenta e CTA de palavra-chave."
        : "Empurrar as " + f.leadAtivas + " pautas de lead com entrega pronta no direct — comentário sem resposta esfria.",
      f.bioPor100 != null && f.bioPor100 < 5
        ? "Visita ao perfil não vira clique: descoberta sem conversão."
        : "Lead que comenta e espera perde o timing da dor.",
      ["Pautas de lead ativas: " + f.leadAtivas + " · urgentes ativas: " + f.urgentes,
       f.bioPor100 != null ? "Cliques na bio: " + fmt(f.cur.bio_link_taps) + " em " +
          fmt(f.cur.profile_visits) + " visitas (" + f.bioPor100.toFixed(1).replace(".", ",") + " por 100)" : null,
       f.totalKeyword != null ? "Comentários de palavra-chave medidos: " + f.totalKeyword
          : "Sem comentário de palavra-chave medido nos dados",
       f.bioPor100 == null ? "Conversão da bio sem leitura para calcular" : null]));
    // Consultor de Dados — leitura, variação, verificação
    var sCD = 0;
    if (!f.cur) sCD -= 2;
    else {
      if (f.cur.partial) sCD -= 1;
      if (f.varViews != null) sCD += f.varViews >= 0 ? 1 : -2;
    }
    if (f.semVerificacao > 0) sCD -= 2;
    if (f.medidos.length >= 5) sCD += 1;
    out.push(agente("consultor-dados", sCD,
      f.semVerificacao > 0
        ? "Travar produção das " + f.semVerificacao + " pautas sem verificação: número só entra conferido em fonte primária + segunda fonte."
        : !f.cur
          ? "Sem leitura registrada não há decisão com evidência: registrar a leitura antes de mexer no plano."
          : "Decidir pela leitura, não pelo achismo: repetir o mecanismo do topo e corrigir retenção/CTA onde zerou comentário.",
      "Número errado em criativo invalida o perfil — verificação vem antes da pressa.",
      [f.cur ? "Leitura Instagram " + f.cur.period_start + " a " + f.cur.period_end +
          ": 👁 " + fmt(f.cur.views) + " · 👥 " + fmt(f.cur.followers) +
          (f.cur.partial ? " (parcial)" : "") : "Sem leitura do Instagram registrada",
       f.varViews != null ? "Variação de views vs período anterior: " + pct(f.varViews) +
          " (" + fmt(f.prev.views) + " → " + fmt(f.cur.views) + ")" : null,
       f.topo ? "Topo medido: “" + f.topo.title + "” 👁 " + fmt(f.topo.views) +
          " · mediana 👁 " + fmt(f.medianaViews) + " · " + f.semComentario +
          " de " + f.medidos.length + " medidos sem comentário" : "Nenhum post com views medido",
       "Pautas ativas sem verificação registrada: " + f.semVerificacao]));
    // Gestão de Ads — margem/lead, foco vs dispersão, boletim
    var sGA = 0;
    if (f.leadAtivas + (f.porObjetivo.autoridade || 0) >= 4) sGA += 2;
    if (f.oportunidades > 0) sGA += 1;
    if (f.central > 20) sGA -= 1;
    if (f.vencidas.length > 0) sGA -= 1;
    if (f.urgentes + f.altas > 0) sGA += 1;
    out.push(agente("gestao-ads", sGA,
      f.vencidas.length > 0
        ? "Resolver primeiro as " + f.vencidas.length + " pautas com prazo vencido: pauta de taxa/margem fora da data perde a dor."
        : "Manter Ads protagonista: conta aberta (taxa, margem, ROAS que não é lucro) puxando as próximas escolhas da Central.",
      "Central cheia dispersa: " + f.central + " aguardando escolha competem com o que já está aprovado.",
      ["Lead + autoridade ativas: " + (f.leadAtivas + (f.porObjetivo.autoridade || 0)) +
          " · alta/urgente ativas: " + (f.altas + f.urgentes),
       "Prazo vencido: " + f.vencidas.length + " · vencendo em até 2 dias: " + f.prazo2.length +
          " · em até 7 dias: " + f.prazo7.length + " · sem prazo: " + f.semPrazo,
       f.ultimaEdicao ? "Boletim: " + f.edicoes + " edições, última em " + f.ultimaEdicao +
          ", " + f.oportunidades + " oportunidades registradas" : "Sem edição de boletim registrada"]));
    return out;
  }

  // ---------- conselho: pauta específica ----------
  function conselhoPauta(f, p) {
    var out = [], d = diasAte(dataHoje({ hoje: f.hoje }), p.deadline);
    var leitura = melhorLeitura(p);
    var temCTA = !!p.cta, verificado = !!(p.verification || "").trim();
    var ehLead = p.objective === "lead";
    var stageLabel = { materiais: "Central (aguardando escolha)", aprovadas: "aprovadas",
      em_producao: "em produção", pronta: "pronta para postar", postada: "postada",
      descartada: "descartada" }[p.stage] || p.stage || "sem etapa";
    var prazoTxt = p.stage === "postada"
      ? "Publicada" + (p.published_at ? " em " + String(p.published_at).slice(0, 10) : " (data não registrada)")
      : p.deadline
      ? "Prazo " + p.deadline + (d < 0 ? " (vencido há " + Math.abs(d) + "d)"
          : d === 0 ? " (hoje)" : " (em " + d + "d)")
      : "Sem prazo registrado";
    // Social Media
    var sSM = 0;
    if (p.stage === "pronta") sSM += 2;
    if (p.stage === "postada") sSM += 1;
    if (p.stage === "descartada") sSM -= 3;
    if (d != null && d < 0 && p.stage === "materiais") sSM -= 2;
    if (/reel|vídeo|video/i.test(p.format || "")) sSM += 1;
    if (f.pronta === 0 && p.stage !== "pronta" && p.stage !== "postada") sSM -= 1;
    out.push(agente("social-media", sSM,
      p.stage === "descartada" ? "Não retomar sem fato novo: descartada não volta para a fila por insistência."
        : p.stage === "postada" ? "Já saiu: o trabalho agora é story de apoio e leitura 24h/72h/7 dias, não republicar."
        : p.stage === "pronta" ? "Está pronta: entra no próximo slot sem furar story do dia."
        : d != null && d < 0 ? "Prazo vencido na Central: reagendar com data nova ou descartar — não produzir como se a data ainda valesse."
        : d != null && d <= 2 ? "Prazo curto: só entra se fechar hoje; senão, reagendar com data honesta."
        : "Cabe na cadência se sair da Central com data — hoje ela compete com " + f.central + " aguardando escolha.",
      d != null && d < 0 ? "Data vencida: publicar atrasado pode entregar a dor fora do momento."
        : "Fila sem escolha trava o calendário inteiro.",
      ["Etapa: " + stageLabel + " · formato: " + (p.format || "não registrado"),
       prazoTxt, "Stories hoje: " + f.storiesHoje + " · pronta para postar: " + f.pronta]));
    // Publicitário
    var sPB = 0;
    if (temCTA) sPB += 1; else sPB -= 2;
    if (p.objective) sPB += 1; else sPB -= 1;
    if (p.stage === "descartada") sPB -= 2;
    out.push(agente("publicitario", sPB,
      !temCTA ? "Fechar 1 CTA por palavra-chave antes de produzir — sem isso o criativo não pede nada."
        : !p.objective ? "Definir o objetivo (descoberta, lead, vínculo…) para o gancho mirar em alguém."
        : "Gancho de conflito nos 3 primeiros segundos e CTA " + p.cta + " único até o fim.",
      "Abrir listando número não prende; sem gancho, a retenção cai antes do CTA.",
      ["Objetivo: " + (p.objective || "não registrado") + " · CTA: " + (p.cta || "nenhum"),
       "Prioridade: " + (p.priority || "não registrada") + " · origem: " + (p.origin || "não registrada"),
       f.semComentario != null && f.medidos.length ? f.semComentario + " de " + f.medidos.length +
         " posts medidos fecharam sem comentário" : null]));
    // Comercial
    var sCM = 0;
    if (ehLead) sCM += 2;
    if (temCTA) sCM += 1; else sCM -= 1;
    if (p.priority === "urgente" || p.priority === "alta") sCM += 1;
    if (p.stage === "descartada") sCM -= 2;
    out.push(agente("comercial", sCM,
      ehLead && temCTA ? "A favor: dor de seller + palavra-chave é o mecanismo que já gerou comentário; entrega do direct pronta antes de postar."
        : ehLead ? "É lead, mas falta a palavra-chave que transforma comentário em conversa."
        : "Não é pauta de lead: vale por " + (p.objective || "presença") +
          ", mas não conte com direct dela — o lead vem da próxima conta com ferramenta.",
      "Comentário de palavra-chave sem resposta rápida esfria e vira print de descaso.",
      ["Objetivo: " + (p.objective || "não registrado") + " · CTA: " + (p.cta || "nenhum"),
       f.totalKeyword != null ? "Comentários de palavra-chave medidos no perfil: " + f.totalKeyword
          : "Sem comentário de palavra-chave medido nos dados",
       f.bioPor100 != null ? "Bio: " + f.bioPor100.toFixed(1).replace(".", ",") + " cliques por 100 visitas"
          : "Conversão da bio sem leitura para calcular"]));
    // Consultor de Dados
    var sCD = 0;
    if (!verificado && p.stage !== "postada") sCD -= 3;
    if (verificado) sCD += 1;
    if (leitura && leitura.views != null) sCD += 1;
    if (p.stage === "postada" && !leitura) sCD -= 2;
    out.push(agente("consultor-dados", sCD,
      !verificado && p.stage !== "postada"
        ? "Contra produzir agora: sem verificação registrada, nenhum número/taxa/prazo entra no criativo."
        : p.stage === "postada" && !leitura
          ? "Postada sem leitura registrada: medir antes de concluir qualquer coisa dela."
          : leitura ? "Ler pelo dado: comparar com a mediana do perfil e decidir repetir, ajustar ou encerrar."
          : "Verificação registrada; depois de postar, leitura 24h/72h/7 dias sem veredito antes da hora.",
      "Tratar proxy como número medido (ou número de concorrente como fonte) repete o erro que já cancelou criativo.",
      ["Verificação: " + (verificado ? "registrada" : "ausente"),
       leitura && leitura.views != null ? "Leitura: 👁 " + fmt(leitura.views) + " · ❤️ " +
          fmt(leitura.likes) + " · 💬 " + fmt(leitura.comments) + " · 🔖 " + fmt(leitura.saves) +
          " · ↗ " + fmt(leitura.shares) : "Sem leitura de views desta pauta",
       f.medianaViews != null ? "Mediana de views dos posts medidos: 👁 " + fmt(f.medianaViews) : null]));
    // Gestão de Ads
    var sGA = 0;
    if (ehLead || p.objective === "autoridade") sGA += 2;
    if (p.objective === "vinculo" || p.objective === "descoberta") sGA -= 1;
    if (d != null && d < 0 && p.stage !== "postada") sGA -= 1;
    if (p.stage === "descartada") sGA -= 2;
    out.push(agente("gestao-ads", sGA,
      ehLead || p.objective === "autoridade"
        ? "Reforça Ads/margem como protagonista comercial, que é o território aprovado."
        : "Não puxa Ads nem margem: pode sair como presença, mas não ocupa o slot da conta que gera lead.",
      "Slot de feed é escasso (3 criativos/semana): presença demais atrasa a pauta que vende.",
      ["Objetivo: " + (p.objective || "não registrado") + " · etapa: " + stageLabel,
       "Pautas de lead ativas na fila: " + f.leadAtivas + " · Central: " + f.central,
       prazoTxt]));
    return out;
  }

  // ---------- analisar (função pura, testável) ----------
  function analisar(ctx, pautaId, pergunta) {
    ctx = ctx || {};
    var f = coletarFatos(ctx);
    var limites = ["Motor local de regras por setor sobre os dados do painel — sem IA externa; posição é recomendação, não aprovação."];
    var pauta = null;
    if (pautaId != null && pautaId !== "") {
      pauta = f.pautas.find(function (p) {
        return String(p.id) === String(pautaId) || String(p.source_ref) === String(pautaId);
      }) || null;
      if (!pauta) limites.push("Pauta " + pautaId + " não encontrada nos dados recebidos; análise feita do planejamento geral.");
    }
    if (!f.pautas.length) limites.push("Sem pautas nos dados: contagens zeradas, conselho limitado ao que falta registrar.");
    if (!f.cur) limites.push("Sem leitura do Instagram registrada: variação e conversão da bio não foram calculadas.");
    if (f.cur && !f.prev) limites.push("Só há um período de leitura comparável: variação vs período anterior não calculada.");
    if (f.varIncomparavel) limites.push("Período anterior tem duração diferente do atual: variação de views não calculada para não comparar janelas distintas.");
    if (!f.medidos.length) limites.push("Nenhum post com views medido: ranking/mediana indisponíveis.");
    if (!f.edicoes) limites.push("Sem edições de boletim nos dados: oportunidades do radar não entraram na conta.");
    var tema = temaDaPergunta(pergunta);
    if (tema === "livre")
      limites.push("Pergunta livre sem palavra-chave reconhecida (prazo, lead, alcance, ads, dados, stories): conselho respondeu pelo planejamento, sem fingir que entendeu o texto.");
    var agentes = pauta ? conselhoPauta(f, pauta) : conselhoGeral(f);
    var contagem = { "a favor": 0, "ajustar": 0, "contra": 0 };
    agentes.forEach(function (a) { contagem[a.posicao]++; });
    var divergencia = Object.keys(contagem).filter(function (k) { return contagem[k] > 0; }).length > 1;
    var contra = agentes.filter(function (a) { return a.posicao === "contra"; });
    var proximoPasso;
    if (pauta && pauta.stage === "descartada")
      proximoPasso = "Hard decide se existe fato novo para reabrir; sem isso, a pauta continua descartada.";
    else if (contra.length && contra.some(function (a) { return a.id === "consultor-dados"; }) &&
             pauta && !(pauta.verification || "").trim())
      proximoPasso = "Conferir e registrar a verificação (fonte primária + segunda fonte) antes de qualquer produção; depois o conselho relê.";
    else if (!pauta && f.vencidas.length)
      proximoPasso = "Hard escolhe o destino das " + f.vencidas.length + " pautas vencidas (reagendar com data nova ou descartar) e 1 pauta da Central para fechar a semana.";
    else if (!pauta && f.pronta === 0)
      proximoPasso = "Hard escolhe 1 pauta da Central (" + f.central + " aguardando) para virar a próxima pronta; ninguém aprova por ele aqui.";
    else if (pauta)
      proximoPasso = "Hard decide aprovar, ajustar ou descartar “" + pauta.title + "” na aba Pautas; o conselho não move a pauta.";
    else
      proximoPasso = "Hard escolhe a próxima pauta da Central e confirma o story do dia; o conselho não aprova nem publica.";
    var sintese = {
      contagem: contagem, divergencia: divergencia,
      resumo: (pauta ? "Sobre “" + pauta.title + "”" : "Planejamento geral") + ": " +
        contagem["a favor"] + " a favor · " + contagem.ajustar + " ajustar · " + contagem.contra + " contra" +
        (tema && tema !== "livre" ? " · foco da pergunta: " + tema : "") + ".",
      divergenciaTexto: divergencia
        ? "Divergência real: " + agentes.map(function (a) {
            return a.cargo + " (" + a.posicao + ")"; }).join(", ") + "."
        : "Sem divergência nesta leitura: os 5 setores apontam para o mesmo lado.",
      proximoPasso: proximoPasso,
    };
    return {
      modo: pauta ? "pauta" : "geral",
      pauta: pauta ? { id: pauta.id != null ? pauta.id : pauta.source_ref, title: pauta.title,
        stage: pauta.stage, priority: pauta.priority, objective: pauta.objective,
        format: pauta.format, cta: pauta.cta, deadline: pauta.deadline } : null,
      pergunta: pergunta || null, temaPergunta: tema,
      fatos: { hoje: f.hoje, central: f.central, aprovadas: f.aprovadas,
        emProducao: f.emProducao, pronta: f.pronta, postadas: f.postadas,
        ativas: f.ativas.length, urgentes: f.urgentes, vencidas: f.vencidas.length,
        storiesHoje: f.storiesHoje, leadAtivas: f.leadAtivas, semCTA: f.semCTA,
        semVerificacao: f.semVerificacao, medianaViews: f.medianaViews,
        varViews: f.varViews, bioPor100: f.bioPor100 },
      agentes: agentes, sintese: sintese, limites: limites,
    };
  }

  // ---------- UI ----------
  var cssHref = null;
  try {
    var src = document.currentScript && document.currentScript.src;
    if (src) cssHref = src.replace(/js\/agentes\.js.*$/, "css/agentes.css");
  } catch (e) { /* teste fora do navegador */ }
  function garantirCSS() {
    if (typeof document === "undefined" || !cssHref) return;
    if (document.querySelector('link[href*="agentes.css"]')) return;
    var l = document.createElement("link");
    l.rel = "stylesheet"; l.href = cssHref; l.dataset.hardAgentesCss = "1";
    document.head.appendChild(l);
  }

  function crachaHTML(a, selecionado) {
    return '<button type="button" class="ha-cracha' + (selecionado ? " sel" : "") +
      '" data-agente="' + a.id + '" aria-pressed="' + !!selecionado +
      '" style="--ha-cor:' + a.cor + ';--ha-cor2:' + a.cor2 + '">' +
      '<span class="ha-furo" aria-hidden="true"></span>' +
      '<span class="ha-cracha-topo"><span class="ha-logo">HARD</span>' +
      '<span class="ha-codigo">' + esc(a.codigo) + "</span></span>" +
      '<span class="ha-foto">' + voxelSVG(a, 104) + "</span>" +
      '<span class="ha-cargo">' + esc(a.cargo) + "</span>" +
      '<span class="ha-selo-posicao" data-selo="' + a.id + '" hidden></span>' +
      '<span class="ha-setor">' + esc(a.setor) + "</span>" +
      '<span class="ha-funcao">' + esc(a.funcao) + "</span>" +
      '<span class="ha-cracha-pe">' + qrSVG(a.codigo) +
      '<span class="ha-pe-txt">Conselho consultivo<br>QR decorativo</span></span></button>';
  }

  function respostaHTML(r, selecionado) {
    var a = AGENTES.find(function (x) { return x.id === r.id; });
    var cls = r.posicao === "a favor" ? "favor" : r.posicao === "contra" ? "contra" : "ajustar";
    return '<article class="ha-resposta' + (selecionado ? " sel" : "") + '" data-resposta="' + r.id +
      '" style="--ha-cor:' + r.cor + '">' +
      '<header>' + voxelSVG(a, 44) + "<div><strong>" + esc(r.cargo) + "</strong>" +
      '<div class="ha-resp-setor">' + esc(r.setor) + "</div></div>" +
      '<span class="ha-posicao ' + cls + '">' + esc(r.posicao) + "</span></header>" +
      "<p><strong>Recomendação:</strong> " + esc(r.recomendacao) + "</p>" +
      "<p><strong>Risco:</strong> " + esc(r.risco) + "</p>" +
      '<ul class="ha-evidencias">' + r.evidencias.map(function (e) {
        return "<li>" + esc(e) + "</li>"; }).join("") + "</ul></article>";
  }

  function mount(el, ctx) {
    if (!el) return;
    ctx = ctx || {};
    garantirCSS();
    var selecionado = null;
    var pautas = (ctx.pautas || []).filter(function (p) { return p.stage !== "descartada"; })
      .slice().sort(function (a, b) {
        var ordem = { urgente: 0, alta: 1, media: 2, baixa: 3 };
        var pa = ordem[a.priority] != null ? ordem[a.priority] : 4;
        var pb = ordem[b.priority] != null ? ordem[b.priority] : 4;
        return pa - pb || String(a.deadline || "9999").localeCompare(String(b.deadline || "9999"));
      });
    el.innerHTML =
      '<div class="ha-wrap">' +
      '<div class="toolbar"><h1 style="margin:0">Agentes</h1>' +
      (ctx.role ? '<span class="pill">' + esc(ctx.role) + "</span>" : "") +
      '<span class="spacer"></span>' +
      '<span class="ha-aviso">Conselho consultivo: ninguém aprova pauta, cria roteiro ou publica.</span></div>' +
      '<div class="ha-crachas">' + AGENTES.map(function (a) { return crachaHTML(a, false); }).join("") + "</div>" +
      '<section class="card ha-conselho"><h2>Conselho de planejamento</h2>' +
      '<div class="ha-controles">' +
      '<label>Analisar <select class="input ha-select" data-ha-pauta>' +
      '<option value="">Planejamento geral</option>' +
      pautas.map(function (p) {
        return '<option value="' + esc(p.id != null ? p.id : p.source_ref) + '">' +
          esc(p.title) + " · " + esc(p.stage) +
          (p.priority ? " · " + esc(p.priority) : "") + "</option>";
      }).join("") + "</select></label>" +
      '<label class="ha-pergunta-label">Pergunta <input class="input ha-pergunta" data-ha-pergunta type="text" ' +
      'placeholder="Opcional (ex.: o que priorizar para lead esta semana?)"></label>' +
      '<button type="button" class="btn primary" data-ha-ouvir>Consultar</button></div>' +
      '<div data-ha-resultado></div>' +
      '<p class="ha-rodape">Os agentes aconselham com os dados do painel. Quem decide é o Hard.</p>' +
      '</section></div>';

    var resultado = el.querySelector("[data-ha-resultado]");
    function renderResultado(res) {
      res.agentes.forEach(function (r) {
        var selo = el.querySelector('[data-selo="' + r.id + '"]');
        if (!selo) return;
        selo.hidden = false;
        selo.textContent = r.posicao;
        selo.className = "ha-selo-posicao " +
          (r.posicao === "a favor" ? "favor" : r.posicao === "contra" ? "contra" : "ajustar");
      });
      resultado.innerHTML =
        '<div class="ha-sintese"><div><strong>Síntese:</strong> ' + esc(res.sintese.resumo) +
        '<div class="ha-divergencia">' + esc(res.sintese.divergenciaTexto) + "</div>" +
        '<div><strong>Próximo passo:</strong> ' + esc(res.sintese.proximoPasso) + "</div></div>" +
        (ctx.onNavigate
          ? '<div class="ha-atalhos"><button type="button" class="btn" data-ha-nav="pautas">Ver Pautas</button>' +
            '<button type="button" class="btn" data-ha-nav="estatisticas">Estatísticas</button>' +
            '<button type="button" class="btn" data-ha-nav="boletim">Boletim</button></div>'
          : "") + "</div>" +
        '<div class="ha-respostas">' + res.agentes.map(function (r) {
          return respostaHTML(r, r.id === selecionado); }).join("") + "</div>" +
        '<p class="ha-limites">' + res.limites.map(esc).join(" ") + "</p>";
      resultado.querySelectorAll("[data-ha-nav]").forEach(function (b) {
        b.onclick = function () { ctx.onNavigate(b.dataset.haNav); };
      });
    }
    function ouvir() {
      var sel = el.querySelector("[data-ha-pauta]");
      var perg = el.querySelector("[data-ha-pergunta]");
      renderResultado(analisar(ctx, sel && sel.value ? sel.value : null,
        perg ? perg.value.trim() : ""));
    }
    el.querySelectorAll("[data-agente]").forEach(function (b) {
      b.onclick = function () {
        selecionado = selecionado === b.dataset.agente ? null : b.dataset.agente;
        el.querySelectorAll("[data-agente]").forEach(function (x) {
          var on = x.dataset.agente === selecionado;
          x.classList.toggle("sel", on); x.setAttribute("aria-pressed", !!on);
        });
        resultado.querySelectorAll("[data-resposta]").forEach(function (x) {
          x.classList.toggle("sel", x.dataset.resposta === selecionado);
        });
        var alvo = selecionado &&
          resultado.querySelector('[data-resposta="' + selecionado + '"]');
        if (alvo && alvo.scrollIntoView) alvo.scrollIntoView({ behavior: "smooth", block: "nearest" });
      };
    });
    var btn = el.querySelector("[data-ha-ouvir]");
    if (btn) btn.onclick = ouvir;
    var pergEl = el.querySelector("[data-ha-pergunta]");
    if (pergEl) pergEl.onkeydown = function (e) { if (e.key === "Enter") ouvir(); };
    ouvir(); // abre já com o conselho do planejamento geral
  }

  global.HardAgentes = { mount: mount, analisar: analisar, AGENTES: AGENTES,
    _voxelSVG: voxelSVG, _qrSVG: qrSVG };
  if (typeof module !== "undefined" && module.exports) module.exports = global.HardAgentes;
})(typeof window !== "undefined" ? window : globalThis);
