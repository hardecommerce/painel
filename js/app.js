// Painel de Pautas Hard — externo (Fase 1)
// Login Google via Supabase Auth + papéis vindos da tabela profiles.
// supabase-js é importado sob demanda, só depois da configuração existir,
// para a tela de "configuração pendente" nunca quebrar.

const cfg = window.HARD_CONFIG || {};
const $ = (id) => document.getElementById(id);
const screens = ["screen-loading", "screen-config", "screen-login", "screen-denied", "app"];
function show(id) {
  screens.forEach((s) => $(s).classList.toggle("hidden", s !== id));
}
function toast(msg) {
  const t = document.createElement("div");
  t.className = "toast"; t.textContent = msg;
  document.body.appendChild(t);
  setTimeout(() => t.remove(), 4200);
}
const esc = (s) => String(s ?? "").replace(/[&<>"']/g,
  (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// Solicitação de acesso automática: quem loga com Google e não está
// autorizado gera (ou atualiza) a própria solicitação; admin decide na
// aba Acessos. Bloqueado não gera solicitação nova a cada login.
async function registerAccessRequest(supabase, session, email) {
  const msg = $("denied-msg");
  const meta = session.user.user_metadata || {};
  const name = meta.full_name || meta.name || null;
  const avatar = meta.avatar_url || meta.picture || null;
  try {
    const { data: req, error } = await supabase.from("access_requests")
      .select("*").eq("email", email).maybeSingle();
    if (error) throw error;
    if (!req) {
      const { error: insErr } = await supabase.from("access_requests")
        .insert({ email, name, avatar_url: avatar, status: "pending" });
      if (insErr) throw insErr;
      msg.innerHTML = "✅ <strong>Solicitação enviada.</strong> Aguarde a liberação do admin — quando liberar, é só recarregar esta página.";
    } else if (req.status === "blocked") {
      msg.innerHTML = "⛔ Seu acesso foi <strong>bloqueado</strong> pelo admin. Fale com a equipe Hard se achar que foi engano.";
    } else if (req.status === "approved") {
      // aprovado mas sem profile ativo: reabre como pendente para o admin ver
      await supabase.from("access_requests")
        .update({ status: "pending", name, avatar_url: avatar, last_seen_at: new Date().toISOString() })
        .eq("email", email);
      msg.innerHTML = "✅ <strong>Solicitação enviada.</strong> Aguarde a liberação do admin — quando liberar, é só recarregar esta página.";
    } else {
      await supabase.from("access_requests")
        .update({ name, avatar_url: avatar, last_seen_at: new Date().toISOString() })
        .eq("email", email);
      msg.innerHTML = "✅ <strong>Solicitação enviada.</strong> Aguarde a liberação do admin — quando liberar, é só recarregar esta página.";
    }
  } catch (e) {
    console.error("access_requests", e);
    msg.innerHTML = "Peça ao admin para liberar seu e-mail no painel (aba Acessos).";
  }
}

if (!cfg.SUPABASE_URL || !cfg.SUPABASE_ANON_KEY) {
  show("screen-config");
} else {
  main().catch((e) => { console.error(e); toast("Erro ao iniciar: " + e.message); show("screen-login"); });
}

async function main() {
  const { createClient } = await import("https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm");
  const supabase = createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY);
  let me = null;       // { email, name, role }
  let pautas = [];
  let editions=[], bulletinItems=[], readings=[], stories=[], calendarContents=[];
  let calCursor=new Date(); calCursor.setDate(1);
  let selectedEdition=null;
  let importReportHtml=""; let importing=false;
  let profiles=[], accessRequests=[];
  let lastUpdate=null;
  let pautasView="fluxo"; // fluxo | descartados
  let mode = "agencia"; // dois modos: agencia (abre nela) | painel
  let extMounted = null; // módulo externo já montado (não remontar) — declarado antes do render inicial
  let centralFilter = "todas", flowSearch = "", highlightPauta = null;
  let boletimView = "dia"; // dia | itens

  const TABS = [
    ["hoje", "Hoje"], ["pautas", "Pautas"], ["agentes", "Agentes"],
    ["calendario", "Calendário"], ["estatisticas", "Estatísticas"],
    ["boletim", "Boletim"], ["acessos", "Acessos"],
  ];
  let activeTab = "hoje"; // modo painel abre em Hoje; login cai no modo Agência

  // ---------- redes: nome + logo em círculo ----------
  const NETWORKS = {
    instagram: ["Instagram", "IG", "linear-gradient(45deg,#feda75,#fa7e1e,#d62976,#962fbf,#4f5bd5)"],
    facebook: ["Facebook", "f", "#1877F2"],
    tiktok: ["TikTok", "♪", "#111"],
    youtube: ["YouTube", "▶", "#FF0000"],
    x: ["X", "𝕏", "#111"],
    linkedin: ["LinkedIn", "in", "#0A66C2"],
  };
  function netBadge(n) {
    const [label, glyph, bg] = NETWORKS[(n || "instagram").toLowerCase()] || [n || "—", "•", "#333"];
    return `<span class="netbadge"><span class="netlogo" style="background:${bg}">${glyph}</span>${esc(label)}</span>`;
  }
  const fmt = (v) => v == null ? "—" : Number(v).toLocaleString("pt-BR");
  const fmtDate = (d) => d ? new Date(d.length <= 10 ? d + "T12:00:00" : d)
    .toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", year: "2-digit" }) : "—";
  function delta(cur, prev) {
    if (cur == null || prev == null || cur === prev) return "";
    const up = cur > prev;
    return ` <span class="${up ? "up" : "down"}">${up ? "▲" : "▼"} ${fmt(Math.abs(cur - prev))}</span>`;
  }

  const COLUMNS = [
    ["materiais", "Aguardando escolha"],
    ["aprovadas", "Aprovadas"],
    ["em_producao", "Em produção"],
    ["pronta", "Pronta para postar"],
    ["postada", "Postada · esta semana"],
  ];
  const STAGE_LABEL = Object.fromEntries([...COLUMNS,
    ["descartada", "Descartada"], ["stand_by", "Stand by"]]);
  const interno = (p) => (p && p.payload && p.payload.interno) || {};
  const isTeste = (p) => /teste/i.test(p.origin || "") || /^\s*teste\b/i.test(p.title || "");
  function originClass(p) {
    const o = (p.origin || "").toLowerCase();
    if (isTeste(p)) return "teste";
    if (o.includes("boletim") || o.includes("varredura")) return "boletim";
    if (o.includes("concorrente")) return "concorrentes";
    if (o.includes("notícia") || o.includes("noticia")) return "noticias";
    return "planejamento";
  }
  const ownerOf = (p) => interno(p).owner || "";
  const blockedOf = (p) => interno(p).blockedReason || "";
  const sourceUrlOf = (p) => p.link || interno(p).linkUrl ||
    ((p.verification || "").match(/https?:\/\/[^\s)]+/) || [null])[0];

  function startOfWeek() { // segunda-feira, horário local
    const d = new Date(); d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
    return d;
  }
  function inColumn(p, stage) {
    if (p.stage !== stage) return false;
    if (stage !== "postada") return true;
    if (!p.published_at) return false;
    const t = new Date(p.published_at).getTime();
    return t >= startOfWeek().getTime() && t < startOfWeek().getTime() + 7 * 864e5;
  }


  // ---------- datas / sugestão de prazo e dia de postagem ----------
  const isoDay = (d) => `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;
  const parseDay = (v) => v ? new Date(String(v).slice(0,10) + "T12:00:00") : null;
  const HOLIDAYS = ["12-24","12-25","12-31","01-01"]; // nunca sugerir nestes dias
  const isHoliday = (d) => HOLIDAYS.includes(isoDay(d).slice(5));
  const isPostDay = (d) => [1,3,5].includes(d.getDay()) && !isHoliday(d); // seg/qua/sex
  // Ao aprovar: sugere melhor dia de postagem (seg/qua/sex, nunca feriado,
  // nunca depois do prazo sazonal) e prazo de produção (2 dias úteis antes).
  function suggestDates(pauta) {
    const today = new Date(); today.setHours(12,0,0,0);
    const seasonal = parseDay(pauta && pauta.deadline);
    let post = null;
    for (let i = 1; i <= 60 && !post; i++) {
      const d = new Date(today); d.setDate(d.getDate() + i);
      if (seasonal && d > seasonal) break;
      if (isPostDay(d)) post = d;
    }
    if (!post && seasonal && seasonal >= today) {
      // janela curta sem seg/qua/sex: último dia útil não-feriado até o prazo
      for (let d = new Date(seasonal); d >= today; d.setDate(d.getDate()-1)) {
        if (!isHoliday(d) && d.getDay() !== 0 && d.getDay() !== 6) { post = new Date(d); break; }
      }
    }
    let conflict = false;
    if (!post && seasonal) conflict = true; // prazo sazonal sem dia viável: alerta, nunca depois dele
    if (!post) { // sem prazo sazonal viável: próximo seg/qua/sex (com alerta se havia prazo)
      for (let i = 1; i <= 14 && !post; i++) {
        const d = new Date(today); d.setDate(d.getDate() + i);
        if (isPostDay(d)) post = d;
      }
    }
    let prod = new Date(post), left = 2;
    while (left > 0) {
      prod.setDate(prod.getDate() - 1);
      if (!isHoliday(prod) && prod.getDay() !== 0 && prod.getDay() !== 6) left--;
    }
    if (prod < today) prod = new Date(today);
    return { postDate: isoDay(post), productionDeadline: isoDay(prod), conflict,
             seasonalDeadline: seasonal ? isoDay(seasonal) : null };
  }
  const suggestionOf = (p) => (p.payload && p.payload.suggestion) || suggestDates(p);

  // ---------- onde saiu: ícones coloridos das redes ----------
  const PUB_NET = { instagram_feed:"instagram", instagram_story:"instagram",
    facebook:"facebook", tiktok:"tiktok", x:"x", youtube_shorts:"youtube",
    youtube:"youtube", linkedin:"linkedin", instagram:"instagram" };
  function publishedNets(p) {
    const nets = [];
    const pn = p.published_networks || {};
    Object.entries(pn).forEach(([k, v]) => {
      const net = PUB_NET[k];
      if (net && v && v.done && !nets.includes(net)) nets.push(net);
    });
    if (!nets.length && p.stage === "postada" && p.network) nets.push(p.network.toLowerCase());
    return nets;
  }
  const PUB_SLOTS = [
    ["instagram_feed", "Instagram · feed", "IG", NETWORKS.instagram[2]],
    ["instagram_story", "Instagram · story", "◎", NETWORKS.instagram[2]],
    ["facebook", "Facebook", "f", NETWORKS.facebook[2]],
    ["tiktok", "TikTok", "♪", NETWORKS.tiktok[2]],
    ["x", "X", "𝕏", NETWORKS.x[2]],
    ["youtube_shorts", "YouTube Shorts", "▶", NETWORKS.youtube[2]],
  ];
  function pubIcons(p) {
    const pn = p.published_networks || {};
    const any = Object.values(pn).some((v) => v && v.done);
    if (!any && p.stage !== "postada") return "";
    return `<span class="pubicons" title="Onde saiu">${PUB_SLOTS.map(([k, label, glyph, bg]) => {
      const done = !!(pn[k] && pn[k].done) ||
        (k === "instagram_feed" && !any && p.stage === "postada");
      return `<span class="netlogo${done ? "" : " off"}" style="background:${bg}" title="${esc(label)}${done ? " · saiu" : " · não saiu"}">${glyph}</span>`;
    }).join("")}</span>`;
  }
  function igEmbed(url) {
    const m = String(url || "").match(/instagram\.com\/(?:p|reel|reels)\/([\w-]+)/);
    return m ? `https://www.instagram.com/p/${m[1]}/embed` : null;
  }

  // ---------- leitura 24h/72h/7d minimalista (só ícones + números) ----------
  function readingBoxes(p) {
    const r = p.readings || {};
    const due = { "24h": 1, "72h": 3, "7d": 7 };
    return `<div class="rboxes">${["24h","72h","7d"].map((k) => {
      const v = r[k];
      if (!v) {
        const base = p.published_at ? new Date(p.published_at) : null;
        const when = base ? fmtDate(new Date(base.getTime() + due[k] * 864e5).toISOString()) : "—";
        return `<div class="rbox empty"><span class="rbox-k">${k}</span><span class="muted">🕐 ${when}</span></div>`;
      }
      const cell = (icon, val) => val == null ? "" : `<span>${icon} ${fmt(val)}</span>`;
      return `<div class="rbox"><span class="rbox-k">${k}</span>
        ${cell("👁", v.views)}${cell("❤️", v.likes)}${cell("💬", v.comments)}
        ${cell("🔖", v.saves)}${cell("↗", v.shares)}${cell("👥", v.newFollowers)}</div>`;
    }).join("")}</div>`;
  }
  const bestReading = (p) => { const r = p.readings || {}; return r["7d"] || r["72h"] || r["24h"] || null; };
  const lastPosted = (n) => pautas.filter((p) => p.stage === "postada")
    .sort((a,b) => String(b.published_at || "").localeCompare(String(a.published_at || ""))).slice(0, n);

  // ---------- boletim: destaque só para edição nova (não aberta) ----------
  function seenEditions() {
    try { return new Set(JSON.parse(localStorage.getItem("hard-boletim-visto") || "[]")); }
    catch { return new Set(); }
  }
  function markEditionSeen(ed) {
    try {
      const seen = seenEditions(); seen.add(String(ed.edition_date));
      localStorage.setItem("hard-boletim-visto", JSON.stringify([...seen]));
    } catch {}
  }
  const unseenEditions = () => editions.filter((e) => !seenEditions().has(String(e.edition_date)));


  $("btn-login").onclick = async () => {
    const { error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: location.origin + location.pathname },
    });
    if (error) { $("login-error").textContent = error.message; $("login-error").classList.remove("hidden"); }
  };
  const logout = async () => { await supabase.auth.signOut(); location.reload(); };
  $("btn-logout").onclick = logout;
  $("btn-denied-logout").onclick = logout;

  async function audit(action, entity, entityId, detail) {
    await supabase.from("audit_log").insert({
      actor_email: me.email, action, entity, entity_id: String(entityId ?? ""), detail: detail || {},
    });
  }

  // ---------- sessão ----------
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) { show("screen-login"); return; }
  const email = (session.user.email || "").toLowerCase();

  const { data: profile, error: profileError } = await supabase
    .from("profiles").select("*").eq("email", email).eq("active", true).maybeSingle();
  if (profileError) {
    console.error(profileError);
    $("denied-email").textContent = email + " — erro ao ler o acesso: " + profileError.message;
    show("screen-denied"); return;
  }
  if (!profile) {
    $("denied-email").textContent = email;
    await registerAccessRequest(supabase, session, email);
    show("screen-denied"); return;
  }

  me = { email, name: profile.name || session.user.user_metadata?.full_name || email, role: profile.role };
  // primeiro login: amarra user_id/nome ao registro autorizado
  if (!profile.user_id) {
    await supabase.from("profiles")
      .update({ user_id: session.user.id, name: me.name }).eq("email", email);
  }
  let refreshCooldownUntil = 0, refreshTimer = null;
  function paintRefreshBtn() {
    const b = $("btn-refresh-all"), left = refreshCooldownUntil - Date.now();
    if (left > 0) {
      const s = Math.ceil(left / 1000);
      b.disabled = true;
      b.textContent = `Atualizar em ${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
    } else {
      b.disabled = false; b.innerHTML = '<span class="refresh-ico">↻</span> Atualizar agora';
      if (refreshTimer) { clearInterval(refreshTimer); refreshTimer = null; }
    }
  }
  async function refreshAll(auto) {
    const b = $("btn-refresh-all");
    b.disabled = true;
    b.innerHTML = '<span class="refresh-ico spinning">↻</span> Atualizando…';
    await loadAll();
    const busy = document.querySelector(".modal-backdrop") ||
      /INPUT|SELECT|TEXTAREA/.test((document.activeElement || {}).tagName || "");
    renderTabs();
    if (!auto || !busy) render(); // automática não atropela modal/formulário aberto
    if (auto) { // 15 min de espera após a automática, com contagem no botão
      refreshCooldownUntil = Date.now() + 15 * 60 * 1000;
      if (refreshTimer) clearInterval(refreshTimer);
      refreshTimer = setInterval(paintRefreshBtn, 1000);
    }
    paintRefreshBtn();
    if (!auto) toast("Dados atualizados.");
  }
  $("btn-refresh-all").onclick = () => refreshAll(false);
  setInterval(() => refreshAll(true), 30 * 60 * 1000); // automática a cada 30 min
  let bellOn = true, bellUnlocked = false;
  try { bellOn = localStorage.getItem("hard-sino") !== "off"; } catch {}
  function paintBell() {
    const b = $("btn-bell");
    b.classList.toggle("off", !bellOn);
    b.childNodes[0].textContent = bellOn ? "Sino ligado" : "Sino desligado";
    updateBell();
  }
  $("btn-bell").onclick = () => {
    bellOn = !bellOn;
    try { localStorage.setItem("hard-sino", bellOn ? "on" : "off"); } catch {}
    paintBell();
    toast(bellOn ? "🔔 Sino ligado." : "🔕 Sino desligado.");
  };
  document.addEventListener("pointerdown", (e) => {
    if (bellUnlocked || e.target.closest(".ha-root")) return; // fora do gato/agência
    bellUnlocked = true;
    if (!bellOn) return;
    const n = pautas.filter((p) => p.priority === "urgente" && !["postada","descartada"].includes(p.stage)).length
      + (me.role === "admin" ? accessRequests.filter((r) => r.status === "pending").length : 0);
    if (!n) return;
    try { // ding curto, só uma vez, ao destravar
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.frequency.value = 880; g.gain.setValueAtTime(.08, ctx.currentTime);
      g.gain.exponentialRampToValueAtTime(.001, ctx.currentTime + .5);
      o.connect(g).connect(ctx.destination); o.start(); o.stop(ctx.currentTime + .5);
    } catch {}
  });
  $("btn-mode-agencia").onclick = () => { mode = "agencia"; render(); };
  $("btn-new-pauta").onclick = () => openPautaEditor(null);
  $("user-name").textContent = me.name;
  $("user-role").textContent = me.role;
  show("app");
  renderTabs();
  await loadAll();
  render();
  // Importação automática: admin + banco vazio = traz o estado do painel interno sozinho.
  if (me.role === "admin" && pautas.length === 0) {
    importSeed(true); // em segundo plano: continua na Agência, sem trocar de aba
  }

  function updateBell() {
    const n = pautas.filter((p) => p.priority === "urgente" && p.stage !== "postada" && p.stage !== "descartada").length
      + (me.role === "admin" ? accessRequests.filter((r) => r.status === "pending").length : 0);
    const c = $("bell-count");
    c.textContent = n; c.classList.toggle("hidden", !n || !bellOn);
  }
  function renderTabs() {
    paintBell();
    $("btn-new-pauta").classList.toggle("hidden", me.role === "leitor");
    const tabs = TABS.filter(([id]) => id !== "acessos" || me.role === "admin");
    const badge = (id) => {
      const n = id === "pautas" ? pautas.filter((p) => p.stage === "materiais" && !isTeste(p)).length
        : id === "boletim" ? unseenEditions().length
        : id === "acessos" ? accessRequests.filter((r) => r.status === "pending").length : 0;
      return n ? ` <span class="tabcount">${n}</span>` : "";
    };
    $("tabs").innerHTML = tabs.map(([id, label]) =>
      `<button class="tab ${id === activeTab ? "active" : ""}" data-tab="${id}">${label}${badge(id)}</button>`).join("");
    $("tabs").querySelectorAll(".tab").forEach((b) => b.onclick = () => {
      activeTab = b.dataset.tab; renderTabs(); render();
    });
  }

  async function loadPautas() {
    const { data, error } = await supabase.from("pautas")
      .select("*")
      .order("deadline", { ascending: true, nullsFirst: false })
      .order("created_at", { ascending: true });
    if (error) { toast("Erro ao ler pautas: " + error.message); return; }
    pautas = data || [];
  }

  async function loadAll() {
    await loadPautas();
    const q = async (t, order) => {
      let query = supabase.from(t).select("*");
      if (order) query = query.order(order[0], { ascending: order[1] });
      const { data, error } = await query;
      if (error) { console.error(t, error); return []; }
      return data || [];
    };
    editions = await q("bulletin_editions", ["edition_date", false]);
    bulletinItems = await q("bulletin_items", ["created_at", true]);
    readings = await q("readings", ["period_end", false]);
    stories = await q("stories", ["posted_at", false]);
    calendarContents = await q("calendar_contents", ["published_at", false]);
    if (!selectedEdition && editions.length) selectedEdition = editions[0].id;
    if (me.role === "admin") await loadAcessos(false);
    lastUpdate = new Date().toISOString();
  }

  async function loadAcessos(rerender = true) {
    const { data: ps } = await supabase.from("profiles").select("*").order("created_at", { ascending: true });
    profiles = ps || [];
    const { data: rs, error } = await supabase.from("access_requests")
      .select("*").order("requested_at", { ascending: false });
    accessRequests = error ? [] : (rs || []);
    renderTabs();
    if (rerender) render();
  }
  const canEdit = () => me.role === "editor" || me.role === "admin";

  // ---------- abas ----------
  // ctx entregue à Agência transplantada (js/agencia-interna.js,
  // compilada da tela interna) e a js/agentes.js:
  // window.HardAgencia.mount(el, ctx) / window.HardAgentes.mount(el, ctx).
  // O botão "Painel" da agência navega para Hoje via ctx.onNavigate("hoje").
  function panelCtx() {
    return { pautas, readings, bulletinEditions: editions, bulletinItems,
      stories, calendarContents, profiles, accessRequests, lastUpdate,
      role: me.role,
      onNavigate: (tab, pautaId) => {
        // aceita "pautas", "pautas:123" ou ("pautas", 123): abre o card destacado
        const [t, pid] = String(tab || "hoje").split(":");
        if (t === "agencia") { mode = "agencia"; render(); return; }
        mode = "painel"; activeTab = t;
        highlightPauta = pautaId != null ? +pautaId : (pid ? +pid : null);
        if (highlightPauta) pautasView = "fluxo";
        renderTabs(); render();
      } };
  }
  function renderExternal(m, globalName, label) {
    const existing = $("ext-mount");
    const mod0 = window[globalName];
    if (extMounted === globalName && existing && mod0 &&
        typeof mod0.setData === "function") {
      try { mod0.setData(panelCtx()); return; } catch (e) { console.error(e); }
    }
    if (extMounted && extMounted !== globalName) {
      const prev = window[extMounted];
      if (prev && typeof prev.unmount === "function") {
        try { prev.unmount(); } catch (e) {}
      }
      extMounted = null;
    }
    m.innerHTML = `<div id="ext-mount"></div>`;
    const el = $("ext-mount");
    const mod = window[globalName];
    if (mod && typeof mod.mount === "function") {
      try { mod.mount(el, panelCtx()); extMounted = globalName; return; }
      catch (e) { console.error(globalName, e); extMounted = null; }
    }
    el.innerHTML = `<div class="card empty"><h2>${label}</h2>
      <p class="muted">Carregando esta aba… se ela não abrir, use o painel.</p>
      <button class="btn primary" id="btn-ext-painel">Painel</button></div>`;
    $("btn-ext-painel").onclick = () => panelCtx().onNavigate("hoje");
  }

  function render() {
    const m = $("main");
    m.classList.remove("view-enter"); void m.offsetWidth;
    m.classList.add("view-enter");
    $("topbar").classList.toggle("hidden", mode === "agencia");
    document.body.classList.toggle("mode-agencia", mode === "agencia");
    if (mode === "agencia") return renderExternal(m, "HardAgencia", "Agência");
    if (activeTab === "agentes") return renderExternal(m, "HardAgentes", "Agentes");
    if (extMounted) { // sair da Agência/Agentes libera WebGL/RAF
      const prev = window[extMounted];
      if (prev && typeof prev.unmount === "function") {
        try { prev.unmount(); } catch (e) {}
      }
      extMounted = null;
    }
    if (activeTab === "hoje") return renderHoje(m);
    if (activeTab === "pautas") return renderPautas(m);
    if (activeTab === "calendario") return renderCalendario(m);
    if (activeTab === "boletim") return renderBoletim(m);
    if (activeTab === "estatisticas") return renderEstatisticas(m);
    if (activeTab === "acessos") return renderAcessos(m);
    const label = TABS.find(([id]) => id === activeTab)[1];
    m.innerHTML = `<div class="card empty"><h2>${label}</h2>
      <p class="muted">Nada aqui por enquanto.</p></div>`;
  }

  function decisionPauta() {
    const open = pautas.filter((p) => !["postada","descartada","stand_by"].includes(p.stage));
    if (!open.length) return null;
    const today = new Date(); today.setHours(12,0,0,0);
    const prio = { urgente: 0, alta: 1, media: 2, baixa: 3 };
    const stageW = { pronta: 0, em_producao: 1, aprovadas: 2, materiais: 3 };
    const score = (p) => {
      const dl = parseDay(p.deadline), pl = parseDay(p.planned_date);
      const ref = dl || pl;
      const days = ref ? Math.round((ref - today) / 864e5) : 999;
      return [days < 0 ? 0 : days <= 2 ? 1 : days <= 7 ? 2 : 3,
              prio[p.priority] ?? 2, days, stageW[p.stage] ?? 4];
    };
    return open.slice().sort((a,b) => {
      const sa = score(a), sb = score(b);
      for (let i = 0; i < sa.length; i++) if (sa[i] !== sb[i]) return sa[i] - sb[i];
      return 0;
    })[0];
  }

  function renderHoje(m) {
    const today = isoDay(new Date());
    const open = pautas.filter((p) => !["postada","descartada"].includes(p.stage));
    const dec = open.filter((p) => String(p.planned_date || "").slice(0,10) === today)
      .sort((a,b) => (a.priority === "urgente" ? 0 : 1) - (b.priority === "urgente" ? 0 : 1))[0]
      || open.find((p) => p.stage === "pronta") || null;
    const ig = readings.filter((r) => (r.network || "").toLowerCase() === "instagram")
      .sort((a,b) => String(b.period_end).localeCompare(String(a.period_end)));
    const cur = ig[0];
    const durH = (r) => (parseDay(r.period_end) - parseDay(r.period_start)) / 864e5;
    const prev = cur && ig.filter((r) => r.period_end < cur.period_start)
      .sort((a,b) => Math.abs(durH(a) - durH(cur)) - Math.abs(durH(b) - durH(cur))
        || String(b.period_end).localeCompare(String(a.period_end)))[0];
    const in7 = open.filter((p) => {
        const d = String(p.planned_date || p.deadline || "").slice(0,10);
        return d && d >= today && d <= isoDay(new Date(Date.now() + 7 * 864e5));
      }).sort((a,b) => String(a.planned_date || a.deadline).localeCompare(String(b.planned_date || b.deadline)));
    const waiting = pautas.filter((p) => p.stage === "materiais" && !isTeste(p)).slice(0, 6);
    const blocked = open.filter((p) => blockedOf(p)).slice(0, 6);
    const storiesToday = stories.filter((s) => String(s.posted_at || "").slice(0,10) === today);
    const storyStatus = (s) => ((s.payload || {}).interno || {}).status || "postado";
    const postedToday = storiesToday.filter((s) => storyStatus(s) === "postado").length;
    const otherNets = [...new Set(readings.map((r) => (r.network || "").toLowerCase())
      .filter((n) => n && n !== "instagram" && n !== "linkedin"))];
    const score = (icon, v, pv) => `<div class="score"><span>${icon}</span><strong>${fmt(v)}</strong>${delta(v, pv)}</div>`;
    m.innerHTML = `
      <div class="toolbar"><h1 style="margin:0">Hoje</h1>
        <span class="muted">${new Date().toLocaleDateString("pt-BR", { weekday:"long", day:"2-digit", month:"long" })}</span>
        <span class="spacer"></span>
        ${me.role === "admin" ? `<button class="btn" id="btn-import">⬇ Atualizar com o painel interno</button>` : ""}</div>
      ${dec ? `<section class="card hero">
        <div class="hero-k">🎯 Decisão do dia</div>
        <h2 class="hero-title">${esc(dec.title)}</h2>
        <div class="meta">
          <span class="pill cta">${String(dec.planned_date || "").slice(0,10) === today ? "Sai hoje" : "Pronta · " + fmtDate(dec.planned_date)}</span>
          ${dec.network ? netBadge(dec.network) : ""}
          ${dec.format ? `<span class="pill">${esc(dec.format)}</span>` : ""}
          ${dec.cta ? `<span class="pill cta">CTA ${esc(dec.cta)}</span>` : ""}
          ${dec.objective ? `<span class="pill obj">${esc(interno(dec).mainObjective || dec.objective)}</span>` : ""}
          ${dec.priority ? `<span class="pill ${esc(dec.priority)}">${esc(dec.priority)}</span>` : ""}
        </div>
        ${dec.next_step ? `<div class="nextstep"><span class="muted">Próximo passo</span><strong>${esc(dec.next_step)}</strong></div>` : ""}
        <div class="hero-actions">
          <button class="btn primary big-inline" id="hero-open">Abrir card</button>
          ${canEdit() ? `<button class="btn big-inline" id="hero-posted">Marcar postada</button>` : ""}
          <button class="btn big-inline" id="hero-week">Ver semana</button>
        </div></section>`
      : `<section class="card hero"><div class="hero-k">🎯 Decisão do dia</div>
          <h2 class="hero-title">Nada agendado para hoje</h2>
          <div class="hero-actions"><button class="btn primary big-inline" id="hero-pautas">Ver a Central</button>
          <button class="btn big-inline" id="hero-week">Ver semana</button></div></section>`}
      ${me.role === "admin" ? `<div id="import-report">${importReportHtml}</div>` : ""}
      <div class="card" style="margin-top:14px"><h2>${netBadge("instagram")}
        ${cur ? `<span class="muted" style="font-size:13px">${fmtDate(cur.period_start)} – ${fmtDate(cur.period_end)}${cur.partial ? " · parcial" : ""}</span>` : ""}</h2>
        ${cur ? `<div class="scores">
          ${score("👥", cur.followers, prev && prev.followers)}
          ${score("👁", cur.views, prev && prev.views)}
          ${score("🧑", cur.viewers, prev && prev.viewers)}
          ${score("🏠", cur.profile_visits, prev && prev.profile_visits)}
          ${score("🔗", cur.bio_link_taps, prev && prev.bio_link_taps)}
          ${score("❤️", cur.interactions, prev && prev.interactions)}</div>`
        : '<p class="muted">Sem leituras ainda.</p>'}
      </div>
      <div class="grid2" style="margin-top:14px">
        <div class="card"><h2>📅 Próximos 7 dias</h2>
          ${in7.length ? in7.map((p) => `<div class="deadline-row">
            <strong>${fmtDate(p.planned_date || p.deadline)}</strong>
            <span class="deadline-title">${esc(p.title)}</span>
            <span class="pill">${esc(STAGE_LABEL[p.stage] || p.stage)}</span></div>`).join("")
            : '<p class="muted">Nada nos próximos 7 dias.</p>'}
        </div>
        <div class="card"><h2>🗂 Esperando aprovação</h2>
          ${waiting.length ? waiting.map((p) => `<div class="deadline-row">
            <span class="deadline-title">${esc(p.title)}</span>
            ${p.priority ? `<span class="pill ${esc(p.priority)}">${esc(p.priority)}</span>` : ""}
            ${canEdit() ? `<button class="btn btn-green" data-hoje-approve="${p.id}">Aprovar</button>
            <button class="btn" data-hoje-standby="${p.id}">Stand by</button>` : ""}</div>`).join("")
            : '<p class="muted">Central vazia.</p>'}
        </div>
      </div>
      ${blocked.length ? `<div class="card card-amber" style="margin-top:14px"><h2>⚠️ Travado e motivo</h2>
        ${blocked.map((p) => `<div class="deadline-row"><span class="deadline-title">${esc(p.title)}</span>
          <span class="muted">${esc(blockedOf(p))}</span></div>`).join("")}</div>` : ""}
      <div class="grid2" style="margin-top:14px">
        <div class="card"><h2>⭕ Stories hoje · ${postedToday}/${storiesToday.length} postados</h2>
          ${storiesToday.length ? storiesToday.map((s) => `<div class="deadline-row">
            <span class="deadline-title">${esc(s.title || "Story")}</span>
            <span class="pill">${esc(storyStatus(s))}</span>
            ${canEdit() ? `<button class="btn" data-story-posted="${s.id}">Postado</button>
            <button class="btn" data-story-recorded="${s.id}">Gravado</button>
            <button class="btn danger" data-story-remove="${s.id}">Remover</button>` : ""}</div>`).join("")
            : '<p class="muted">Nenhum story hoje ainda.</p>'}
          ${canEdit() ? `<form id="story-form" class="accform" style="margin-top:10px">
            <input class="input" id="story-title" placeholder="Título do story" required>
            <select class="input" id="story-kind"><option>Story</option><option>Bastidor</option>
            <option>Enquete</option><option>Caixinha</option><option>Reunião</option><option>Resultado</option></select>
            <button class="btn primary" type="submit">Adicionar</button></form>` : ""}
        </div>
        <div class="card"><h2>📈 Leitura 24h · 72h · 7d · últimos 3</h2>
          ${lastPosted(3).length ? lastPosted(3).map((p) => `<div class="resultrow">
            <div class="result-head"><strong>${esc(p.title)}</strong>${pubIcons(p)}
              <span class="muted">${fmtDate(p.published_at)}</span></div>
            ${readingBoxes(p)}</div>`).join("")
            : '<p class="muted">Nenhuma postagem registrada.</p>'}
          ${otherNets.length ? `<div class="meta" style="margin-top:10px">${otherNets.map((n) => {
            const r = readings.filter((x) => (x.network || "").toLowerCase() === n)
              .sort((a,b) => String(b.period_end).localeCompare(String(a.period_end)))[0];
            return r ? `<span class="pill">${netBadge(n)} 👥 ${fmt(r.followers)} · 👁 ${fmt(r.views)}</span>` : "";
          }).join("")}</div>` : ""}
        </div>
      </div>
      <div id="modal-root"></div>`;
    const bi = $("btn-import"); if (bi) bi.onclick = () => importSeed(false);
    const hw = $("hero-week"); if (hw) hw.onclick = () => { activeTab = "calendario"; renderTabs(); render(); };
    const hp = $("hero-pautas"); if (hp) hp.onclick = () => { pautasView = "fluxo"; activeTab = "pautas"; renderTabs(); render(); };
    const ho = $("hero-open"); if (ho) ho.onclick = () => openPautaEditor(dec);
    const hpost = $("hero-posted"); if (hpost) hpost.onclick = () => movePauta(dec.id, "postada");
    m.querySelectorAll("[data-hoje-approve]").forEach((b) => b.onclick = () => movePauta(+b.dataset.hojeApprove, "aprovadas"));
    m.querySelectorAll("[data-hoje-standby]").forEach((b) => b.onclick = () => movePauta(+b.dataset.hojeStandby, "stand_by"));
    const setStory = async (id, status) => {
      const s = stories.find((x) => x.id === id); if (!s) return;
      const payload = { ...(s.payload || {}), interno: { ...((s.payload || {}).interno || {}), status } };
      const { error } = await supabase.from("stories").update({ payload }).eq("id", id);
      if (error) return toast("Não salvou: " + error.message);
      await loadAll(); render();
    };
    m.querySelectorAll("[data-story-posted]").forEach((b) => b.onclick = () => setStory(+b.dataset.storyPosted, "postado"));
    m.querySelectorAll("[data-story-recorded]").forEach((b) => b.onclick = () => setStory(+b.dataset.storyRecorded, "gravado"));
    m.querySelectorAll("[data-story-remove]").forEach((b) => b.onclick = async () => {
      if (!confirm("Remover este story?")) return;
      const { error } = await supabase.from("stories").delete().eq("id", +b.dataset.storyRemove);
      if (error) return toast("Não removeu: " + error.message);
      await loadAll(); render();
    });
    const sf = $("story-form");
    if (sf) sf.onsubmit = async (e) => {
      e.preventDefault();
      const title = $("story-title").value.trim(); if (!title) return;
      const { error } = await supabase.from("stories").insert({
        network: "instagram", title, posted_at: new Date().toISOString(),
        payload: { interno: { status: "planejado", kind: $("story-kind").value } } });
      if (error) return toast("Não adicionou: " + error.message);
      await loadAll(); render();
    };
  }

  const FLOW_COLUMNS = [
    ["aprovadas", "Aprovada"], ["em_producao", "Em produção"],
    ["pronta", "Pronta"], ["postada", "Postada · semana"],
  ];
  const CENTRAL_FILTERS = [["todas","Todas"],["boletim","Boletim"],["noticias","Notícias"],
    ["concorrentes","Concorrentes"],["planejamento","Planejamento"],["teste","+Teste"]];
  function pautaChips(p) {
    return [
      p.origin && `<span class="pill">${esc(p.origin)}</span>`,
      p.priority && `<span class="pill ${esc(p.priority)}">${esc(p.priority)}</span>`,
      p.objective && `<span class="pill obj">${esc(interno(p).mainObjective || p.objective)}</span>`,
      p.network && netBadge(p.network),
      p.format && `<span class="pill">${esc(p.format)}</span>`,
      p.cta && `<span class="pill cta">CTA ${esc(p.cta)}</span>`,
      p.deadline && `<span class="pill">⏰ ${fmtDate(p.deadline)}</span>`,
      p.planned_date && `<span class="pill">📆 ${fmtDate(p.planned_date)}</span>`,
      `<span class="pill">${esc(STAGE_LABEL[p.stage] || p.stage)}</span>`,
    ].filter(Boolean).join("");
  }
  function centralCard(p) {
    const src = sourceUrlOf(p);
    const verif = [p.verification, interno(p).sourcePrimary].filter(Boolean).join(" · ");
    return `<article class="pauta" data-card="${p.id}">
      <div class="title">${esc(p.title)}</div>
      <div class="meta">${pautaChips(p)}</div>
      ${p.next_step ? `<p class="muted card-next">${esc(p.next_step)}</p>` : ""}
      ${verif ? `<p class="muted card-verif">🔎 ${esc(verif.slice(0, 220))}${verif.length > 220 ? "…" : ""}</p>` : ""}
      ${blockedOf(p) ? `<div class="blocked">⚠️ ${esc(blockedOf(p))}</div>` : ""}
      <div class="actions">
        ${canEdit() ? `<button class="btn btn-green" data-approve="${p.id}">Aprovar</button>
        <button class="btn" data-standby="${p.id}">Stand by</button>
        <button class="btn danger" data-discard="${p.id}">Descartar</button>` : ""}
        <button class="btn" data-open="${p.id}">Abrir card</button>
        ${src ? `<a class="btn" href="${esc(src)}" target="_blank" rel="noopener">Fonte →</a>` : ""}
      </div></article>`;
  }
  function flowCard(p, colIdx) {
    const sug = ["aprovadas","em_producao"].includes(p.stage) ? suggestionOf(p) : null;
    const best = bestReading(p);
    const embed = igEmbed(p.link || (p.published_networks || {}).instagram_feed?.url);
    const middle = colIdx < FLOW_COLUMNS.length - 1; // 3 colunas do meio do fluxo
    return `<article class="pauta" data-card="${p.id}">
      <div class="title">${esc(p.title)}</div>
      <div class="meta">${pautaChips(p)}</div>
      ${p.next_step ? `<p class="muted card-next">${esc(p.next_step)}</p>` : ""}
      ${blockedOf(p) ? `<div class="blocked">⚠️ ${esc(blockedOf(p))}</div>` : ""}
      <div class="meta">
        ${ownerOf(p) ? `<span class="pill">👤 ${esc(ownerOf(p))}</span>` : ""}
        <span class="pill">${p.verification ? "🔎 verificação registrada" : "🔎 sem verificação"}</span>
        ${best && best.views != null ? `<span class="pill">👁 ${fmt(best.views)}</span>` : ""}
      </div>
      ${pubIcons(p) ? `<div class="meta">${pubIcons(p)}</div>` : ""}
      ${sug ? `<div class="suggest-box">${sug.conflict
        ? `⚠️ Prazo sazonal (${fmtDate(sug.seasonalDeadline)}) sem dia viável antes dele.`
        : `📆 Sugestão: postar <strong>${fmtDate(sug.postDate)}</strong> · produzir até <strong>${fmtDate(sug.productionDeadline)}</strong>`}
        ${canEdit() && !sug.conflict ? `<button class="btn btn-green" data-accept-sug="${p.id}">Aceitar e agendar</button>` : ""}</div>` : ""}
      <div class="actions">
        <button class="btn" data-open="${p.id}">Abrir card</button>
        ${embed ? `<button class="btn" data-embed="${p.id}">Ver post real</button>` : ""}
        <span class="spacer"></span>
        ${canEdit() && middle ? `<button class="btn danger" data-del="${p.id}" title="Excluir">🗑</button>` : ""}
      </div>
      <div class="embed-slot" id="embed-${p.id}"></div>
      ${canEdit() ? `<label class="move-label">Mover para
        <select class="input" data-move-select="${p.id}">
          ${[["materiais","Central"],["stand_by","Stand by"],...FLOW_COLUMNS,["descartada","Descartada"]]
            .map(([v,l]) => `<option value="${v}" ${v === p.stage ? "selected" : ""}>${l}</option>`).join("")}
        </select></label>` : ""}
    </article>`;
  }

  // Descartados na ordem do descarte (mais recente primeiro).
  // Data do descarte: payload.discarded_at (carimbada ao descartar);
  // registros antigos sem carimbo usam payload.interno.updatedAt
  // (última atualização no painel interno) e, por fim, updated_at.
  function discardedAt(p) {
    const raw = p.payload?.discarded_at || p.payload?.interno?.updatedAt ||
      p.updated_at || p.created_at || null;
    const t = raw ? new Date(raw).getTime() : NaN;
    return { raw, t: isNaN(t) ? 0 : t,
      exact: !!(p.payload && p.payload.discarded_at) };
  }
  function fmtDateTime(raw) {
    if (!raw) return "";
    const d = new Date(raw);
    if (isNaN(d)) return "";
    return d.toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo",
      day: "2-digit", month: "2-digit", year: "numeric",
      hour: "2-digit", minute: "2-digit" });
  }
  function renderPautas(m) {
    const discarded = pautas.filter((p) => p.stage === "descartada")
      .sort((a, b) => discardedAt(b).t - discardedAt(a).t);
    const standby = pautas.filter((p) => p.stage === "stand_by");
    const centralAll = pautas.filter((p) => p.stage === "materiais");
    const central = centralAll.filter((p) => centralFilter === "todas"
      ? !isTeste(p) : originClass(p) === centralFilter);
    const q = flowSearch.trim().toLowerCase();
    const flowItems = (stage) => pautas.filter((p) => inColumn(p, stage))
      .filter((p) => !q || p.title.toLowerCase().includes(q));
    m.innerHTML = `
      <div class="toolbar"><h1 style="margin:0">Pautas</h1>
        <span class="spacer"></span>
        <button class="btn ${pautasView === "fluxo" ? "primary" : ""}" id="pv-fluxo">Fluxo</button>
        <button class="btn ${pautasView === "descartados" ? "primary" : ""}" id="pv-desc">Descartados (${discarded.length})</button>
      </div>
      ${pautasView === "descartados" ? `
        <div class="card"><h2>🗑 Descartados</h2>
        <p class="muted">Na ordem do descarte, mais recente primeiro.</p>
        ${discarded.length ? discarded.map((p) => `<div class="accrow">
            <div class="accinfo"><strong>${esc(p.title)}</strong>
              <div class="meta">${pautaChips(p)}
              ${p.discarded_reason ? `<span class="pill">${esc(p.discarded_reason)}</span>` : ""}
              ${discardedAt(p).raw ? `<span class="pill">🗑 ${discardedAt(p).exact ? "descartada em" : "última atualização"} ${fmtDateTime(discardedAt(p).raw)}</span>` : ""}</div></div>
            ${canEdit() ? `<button class="btn" data-reopen="${p.id}">↩ Reabrir</button>` : ""}
          </div>`).join("") : '<p class="muted">Nada descartado.</p>'}
        </div>`
      : `
      <section class="card" style="margin-bottom:14px">
        <div class="toolbar" style="margin:0"><h2 style="margin:0">🗂 Central de oportunidades</h2>
          <span class="muted">${centralAll.filter((p) => !isTeste(p)).length} aguardando escolha</span>
          <span class="spacer"></span>
          ${CENTRAL_FILTERS.map(([v,l]) => `<button class="btn ${centralFilter === v ? "primary" : ""}" data-cfilter="${v}">${l}</button>`).join("")}
        </div>
        ${central.length ? `<div class="central-grid">${central.map(centralCard).join("")}</div>`
          : '<p class="empty">Nada aqui neste filtro.</p>'}
        ${standby.length ? `<h2 style="margin-top:16px">⏸ Stand by (${standby.length})</h2>
          ${standby.map((p) => `<div class="deadline-row"><span class="deadline-title">${esc(p.title)}</span>
            ${p.priority ? `<span class="pill ${esc(p.priority)}">${esc(p.priority)}</span>` : ""}
            ${canEdit() ? `<button class="btn btn-green" data-approve="${p.id}">Aprovar</button>
            <button class="btn" data-reopen="${p.id}">↩ Central</button>` : ""}
            <button class="btn" data-open="${p.id}">Abrir card</button></div>`).join("")}` : ""}
      </section>
      <div class="toolbar"><h2 style="margin:0">Fluxo de produção</h2>
        <span class="muted queue-line">${FLOW_COLUMNS.map(([s,l]) =>
          `${l} <strong>${pautas.filter((p) => inColumn(p, s)).length}</strong>`).join(" → ")}</span>
        <span class="spacer"></span>
        <input class="input" id="flow-search" type="search" placeholder="Buscar no fluxo…" value="${esc(flowSearch)}">
      </div>
      <div class="board board4">${FLOW_COLUMNS.map(([stage, label], i) => {
        const items = flowItems(stage);
        return `<section class="column"><h2>${label}<span class="count">${items.length}</span></h2>
          ${items.length ? items.map((p) => flowCard(p, i)).join("") : '<p class="empty">Nada aqui.</p>'}
        </section>`;
      }).join("")}</div>
      <div class="card" style="margin-top:14px"><h2>📈 Leitura de resultados · últimas 5 postagens</h2>
        ${lastPosted(5).length ? lastPosted(5).map((p) => `<div class="resultrow">
          <div class="result-head"><strong>${p.link ? `<a href="${esc(p.link)}" target="_blank" rel="noopener">${esc(p.title)}</a>` : esc(p.title)}</strong>
            ${pubIcons(p)}<span class="muted">${fmtDate(p.published_at)}</span></div>
          ${readingBoxes(p)}</div>`).join("")
          : '<p class="muted">Nenhuma postagem registrada.</p>'}
      </div>`}
      <div id="modal-root"></div>`;
    $("pv-fluxo").onclick = () => { pautasView = "fluxo"; render(); };
    $("pv-desc").onclick = () => { pautasView = "descartados"; render(); };
    m.querySelectorAll("[data-cfilter]").forEach((b) => b.onclick = () => { centralFilter = b.dataset.cfilter; render(); });
    const fs = $("flow-search");
    if (fs) fs.oninput = () => { flowSearch = fs.value; const pos = fs.selectionStart; render();
      const n = $("flow-search"); if (n) { n.focus(); n.setSelectionRange(pos, pos); } };
    m.querySelectorAll("[data-approve]").forEach((b) => b.onclick = () => movePauta(+b.dataset.approve, "aprovadas"));
    m.querySelectorAll("[data-standby]").forEach((b) => b.onclick = () => movePauta(+b.dataset.standby, "stand_by"));
    m.querySelectorAll("[data-discard]").forEach((b) => b.onclick = () => discardPauta(+b.dataset.discard));
    m.querySelectorAll("[data-del]").forEach((b) => b.onclick = () => deletePauta(+b.dataset.del));
    m.querySelectorAll("[data-reopen]").forEach((b) => b.onclick = () => reopenPauta(+b.dataset.reopen));
    m.querySelectorAll("[data-open]").forEach((b) => b.onclick = () =>
      openPautaEditor(pautas.find((x) => x.id === +b.dataset.open)));
    m.querySelectorAll("[data-move-select]").forEach((s) => s.onchange = () =>
      movePauta(+s.dataset.moveSelect, s.value));
    m.querySelectorAll("[data-accept-sug]").forEach((b) => b.onclick = () => acceptSuggestion(+b.dataset.acceptSug));
    m.querySelectorAll("[data-embed]").forEach((b) => b.onclick = () => {
      const p = pautas.find((x) => x.id === +b.dataset.embed);
      const slot = $("embed-" + p.id);
      const url = igEmbed(p.link || (p.published_networks || {}).instagram_feed?.url);
      slot.innerHTML = slot.innerHTML ? "" :
        `<iframe class="ig-embed" src="${esc(url)}" loading="lazy" title="Post real no Instagram"></iframe>`;
    });
    if (highlightPauta) {
      const el = m.querySelector(`[data-card="${highlightPauta}"]`);
      if (el) { el.classList.add("highlight"); if (el.scrollIntoView) el.scrollIntoView({ behavior: "smooth", block: "center" }); }
      highlightPauta = null;
    }
  }

  async function acceptSuggestion(id) {
    const p = pautas.find((x) => x.id === id); if (!p) return;
    const sug = suggestionOf(p);
    if (sug.conflict) return toast("⚠️ Sugestão em conflito com o prazo sazonal — defina a data manualmente.");
    const { error } = await supabase.from("pautas").update({
      planned_date: sug.postDate, production_due: sug.productionDeadline,
      payload: { ...(p.payload || {}), suggestion: { ...sug, accepted: true } },
      updated_by: me.email }).eq("id", id);
    if (error) return toast("Não agendou: " + error.message);
    await audit("pauta.agendar", "pautas", id, { suggestion: sug });
    toast(`📆 Agendada: postar ${fmtDate(sug.postDate)} · produzir até ${fmtDate(sug.productionDeadline)}.`);
    await loadPautas(); render();
  }
  async function discardPauta(id) {
    const p = pautas.find((x) => x.id === id);
    const { error } = await supabase.from("pautas")
      .update({ stage: "descartada", discarded_reason: "descartada na Central",
        payload: { ...(p.payload || {}), discarded_at: new Date().toISOString() },
        updated_by: me.email })
      .eq("id", id);
    if (error) return toast("Não descartou: " + error.message);
    await audit("pauta.descartar", "pautas", id, { title: p.title });
    await loadPautas(); renderTabs(); render();
  }

  // ---------- editor de pauta (modal; mobile tela cheia) ----------
  const STATUS8 = [["radar","Radar / Central","materiais"],["standby","Stand by","stand_by"],
    ["aprovada","Aprovada","aprovadas"],["producao","Em produção","em_producao"],
    ["pronta","Pronta para postar","pronta"],["postada","Postada","postada"],
    ["leitura","Leitura de resultados","postada"],["descartada","Descartada","descartada"]];
  const CHECKLIST = ["Gancho fechado","Verificação conferida","CTA único","Legenda pronta","Capa pronta"];
  function openPautaEditor(p) {
    let root = $("modal-root");
    if (!root) { root = document.createElement("div"); root.id = "modal-root"; $("main").appendChild(root); }
    const isNew = !p;
    p = p || { title: "", stage: "materiais", origin: "Planejamento", priority: "media",
      objective: "", format: "Reel", network: "instagram", cta: "", link: "",
      next_step: "", verification: "", deadline: null, planned_date: null,
      published_networks: {}, readings: {}, payload: {} };
    const inn = interno(p);
    const status8 = (STATUS8.find(([, , s]) => s === p.stage &&
      (inn.status ? STATUS8.some(([v]) => v === inn.status) ? inn.status === STATUS8.find((x) => x[2] === s && x[0] === inn.status)?.[0] : true : true)) || STATUS8[0])[0];
    const curStatus = STATUS8.some(([v]) => v === inn.status) ? inn.status : status8;
    const checklist = Array.isArray(inn.checklist) ? inn.checklist : [];
    const owners = [...new Set(["Hard","Social media","Analista","Equipe",
      ...profiles.map((x) => x.name).filter(Boolean)])];
    const field = (label, html) => `<label class="efield"><span>${label}</span>${html}</label>`;
    const inp = (id, val, extra = "") => `<input class="input" id="${id}" value="${esc(val || "")}" ${extra}>`;
    const sel = (id, opts, val) => `<select class="input" id="${id}">${opts.map(([v,l]) =>
      `<option value="${esc(v)}" ${v === val ? "selected" : ""}>${esc(l)}</option>`).join("")}</select>`;
    const pn = p.published_networks || {};
    root.innerHTML = `<div class="modal-backdrop" id="modal-backdrop">
      <div class="card modal modal-editor" role="dialog" aria-modal="true">
        <div class="toolbar" style="margin:0"><h2 style="margin:0">${isNew ? "+ Nova pauta" : "Abrir card"}</h2>
          <span class="spacer"></span><button class="btn" id="modal-close">✕</button></div>
        <div class="eform">
          ${field("Título", inp("e-title", p.title, 'placeholder="Título da pauta"'))}
          ${field("Objetivo", inp("e-objective-text", inn.objective || "", 'placeholder="O que esta pauta precisa entregar"'))}
          <div class="efield"><span>Rede principal</span><div class="netpick" id="e-network">
            ${Object.entries(NETWORKS).filter(([k]) => k !== "linkedin").map(([k,[label,glyph,bg]]) =>
              `<button type="button" class="netpick-btn ${p.network === k ? "sel" : ""}" data-net="${k}" title="${label}">
                <span class="netlogo" style="background:${bg}">${glyph}</span>${label}</button>`).join("")}
          </div></div>
          ${field("Formato", sel("e-format", ["Reel","Carrossel","Estático","Story","Motion","Reel bastidor"].map((x) => [x,x]), p.format || "Reel"))}
          ${field("Etapa", sel("e-status", STATUS8.map(([v,l]) => [v,l]), curStatus))}
          ${field("Data planejada", `<input class="input" id="e-planned" type="date" value="${esc(String(p.planned_date || "").slice(0,10))}">`)}
          ${field("Prazo sazonal", `<input class="input" id="e-deadline" type="date" value="${esc(String(p.deadline || "").slice(0,10))}">`)}
          ${field("Responsável", `<input class="input" id="e-owner" list="e-owners" value="${esc(ownerOf(p))}" placeholder="Sem responsável">
            <datalist id="e-owners">${owners.map((o) => `<option value="${esc(o)}">`).join("")}</datalist>`)}
          ${field("Prioridade", sel("e-priority", [["urgente","Urgente"],["alta","Alta"],["media","Média"],["baixa","Baixa"]], p.priority || "media"))}
          ${field("Objetivo principal", sel("e-objective",
            [["","—"],["descoberta","Descoberta"],["lead","Lead"],["autoridade","Autoridade"],
             ["vinculo","Vínculo"],["salvamento","Salvamento"],["comentario","Comentário"],
             ["clique","Clique"],["utilidade","Utilidade"],["relacionamento","Relacionamento"]], p.objective || ""))}
          ${field("CTA (palavra-chave)", inp("e-cta", p.cta, 'placeholder="DIAGNOSTICO" style="text-transform:uppercase"'))}
          ${field("Link do post", inp("e-link", p.link, 'placeholder="https://…"'))}
          ${field("Próximo passo", inp("e-next", p.next_step))}
          ${field("Verificação / fontes", `<textarea class="input" id="e-verification" rows="2">${esc(p.verification || "")}</textarea>`)}
          ${field("Trava / motivo", inp("e-blocked", blockedOf(p), 'placeholder="Vazio = sem trava"'))}
          <div class="efield efield-wide"><span>Checklist para “Pronta”</span>
            <div class="checklist">${CHECKLIST.map((c) =>
              `<label><input type="checkbox" data-check="${esc(c)}" ${checklist.includes(c) ? "checked" : ""}> ${esc(c)}</label>`).join("")}</div></div>
          <div class="efield efield-wide"><span>Onde já saiu</span>
            ${PUB_SLOTS.map(([k,label,glyph,bg]) => `<div class="pubrow">
              <label><input type="checkbox" data-pub="${k}" ${pn[k] && pn[k].done ? "checked" : ""}>
              <span class="netlogo" style="background:${bg}">${glyph}</span> ${label}</label>
              <input class="input" data-pub-url="${k}" value="${esc((pn[k] || {}).url || "")}" placeholder="Link"></div>`).join("")}
            ${igEmbed(p.link || (pn.instagram_feed || {}).url)
              ? `<iframe class="ig-embed" src="${esc(igEmbed(p.link || (pn.instagram_feed || {}).url))}" loading="lazy" title="Post real no Instagram"></iframe>` : ""}
          </div>
          ${p.stage === "postada" ? `<div class="efield efield-wide"><span>Desempenho</span>${readingBoxes(p)}</div>
            ${field("Diagnóstico", `<textarea class="input" id="e-diagnosis" rows="2">${esc(p.diagnosis || inn.diagnosis || "")}</textarea>`)}` : ""}
        </div>
        <div class="actions modal-actions">
          ${canEdit() ? `<button class="btn primary" id="e-save">Salvar</button>` : ""}
          <button class="btn" id="e-cancel">Cancelar</button>
          <button class="btn" id="e-conversa">Abrir conversa do criativo</button>
          <span class="spacer"></span>
          ${canEdit() && !isNew ? `<button class="btn danger" id="e-remove">Remover</button>` : ""}
        </div>
      </div></div>`;
    const close = () => { root.innerHTML = ""; };
    $("modal-close").onclick = close;
    $("e-cancel").onclick = close;
    $("modal-backdrop").onclick = (e) => { if (e.target.id === "modal-backdrop") close(); };
    let network = p.network || "instagram";
    root.querySelectorAll("[data-net]").forEach((b) => b.onclick = () => {
      network = b.dataset.net;
      root.querySelectorAll("[data-net]").forEach((x) => x.classList.toggle("sel", x === b));
    });
    $("e-cta").oninput = (e) => { e.target.value = e.target.value.toUpperCase(); };
    $("e-conversa").onclick = async () => {
      const brief = `Criativo: ${$("e-title").value}\nObjetivo: ${$("e-objective").value || "—"} · Rede: ${network} · Formato: ${$("e-format").value}\nCTA: ${$("e-cta").value || "—"}\nPróximo passo: ${$("e-next").value || "—"}\nO que vocês querem com este criativo?`;
      try { await navigator.clipboard.writeText(brief);
        toast("💬 Briefing copiado — cole na conversa do criativo. (O externo não abre conversa sozinho.)");
      } catch { toast(brief); }
    };
    const rm = $("e-remove");
    if (rm) rm.onclick = async () => {
      if (!confirm(`Remover a pauta "${p.title}" de vez?`)) return;
      const { error } = await supabase.from("pautas").delete().eq("id", p.id);
      if (error) { // sem permissão de apagar: descarta (não reoferecida)
        await discardPauta(p.id); close(); return;
      }
      await audit("pauta.remover", "pautas", p.id, { title: p.title });
      close(); await loadPautas(); renderTabs(); render();
    };
    const save = $("e-save");
    if (save) save.onclick = async () => {
      const title = $("e-title").value.trim();
      if (!title) return toast("Título é obrigatório.");
      const status = $("e-status").value;
      const stage = STATUS8.find(([v]) => v === status)[2];
      const checked = [...root.querySelectorAll("[data-check]:checked")].map((x) => x.dataset.check);
      if (stage === "pronta" && checked.length < CHECKLIST.length)
        return toast(`⚠️ “Pronta” exige o checklist completo (${checked.length}/${CHECKLIST.length}).`);
      const published_networks = {};
      PUB_SLOTS.forEach(([k]) => {
        published_networks[k] = {
          done: root.querySelector(`[data-pub="${k}"]`).checked,
          url: root.querySelector(`[data-pub-url="${k}"]`).value.trim() };
      });
      const row = {
        title, stage, network, format: $("e-format").value,
        priority: $("e-priority").value, objective: $("e-objective").value || null,
        cta: $("e-cta").value.trim().toUpperCase() || null,
        link: $("e-link").value.trim() || null,
        next_step: $("e-next").value.trim() || null,
        verification: $("e-verification").value.trim() || null,
        planned_date: $("e-planned").value || null,
        deadline: $("e-deadline").value || null,
        published_networks,
        diagnosis: $("e-diagnosis") ? $("e-diagnosis").value.trim() || null : (p.diagnosis || null),
        payload: { ...(p.payload || {}), interno: { ...inn, status,
          owner: $("e-owner").value.trim(), objective: $("e-objective-text").value.trim(),
          blockedReason: $("e-blocked").value.trim(), checklist: checked } },
        updated_by: me.email,
      };
      if (stage === "postada" && !p.published_at) row.published_at = new Date().toISOString();
      let error;
      if (isNew) {
        row.origin = "Planejamento"; row.created_by = me.email;
        ({ error } = await supabase.from("pautas").insert(row));
      } else {
        ({ error } = await supabase.from("pautas").update(row).eq("id", p.id));
      }
      if (error) return toast("Não salvou: " + error.message);
      await audit(isNew ? "pauta.criar" : "pauta.editar", "pautas", p.id || title, { title, stage });
      toast(isNew ? "✅ Pauta criada na Central." : "✅ Card salvo.");
      close(); await loadPautas(); renderTabs(); render();
    };
  }

  async function movePauta(id, stage) {
    const p = pautas.find((x) => x.id === id);
    const patch = { stage, updated_by: me.email };
    let sug = null;
    if (stage === "aprovadas" && ["materiais","stand_by"].includes(p.stage)) {
      sug = suggestDates(p);
      if (!p.planned_date && !sug.conflict) patch.planned_date = sug.postDate;
      patch.payload = { ...(p.payload || {}), suggestion: sug };
    }
    if (stage === "postada" && !p.published_at) patch.published_at = new Date().toISOString();
    if (stage === "descartada") patch.payload = { ...(p.payload || {}),
      discarded_at: new Date().toISOString() };
    const { error } = await supabase.from("pautas").update(patch).eq("id", id);
    if (error) return toast("Não moveu: " + error.message);
    await audit("pauta.move", "pautas", id, { from: p.stage, to: stage, title: p.title, suggestion: sug });
    if (sug && sug.conflict) toast(`⚠️ Aprovada, mas o prazo sazonal (${fmtDate(sug.seasonalDeadline)}) não tem dia viável antes dele — sugestão ${fmtDate(sug.postDate)} cairia depois. Defina a data manualmente.`);
    else if (sug) toast(`✅ Aprovada. Sugestão: postar ${fmtDate(sug.postDate)} · produzir até ${fmtDate(sug.productionDeadline)}.`);
    await loadPautas(); render();
  }

  async function reopenPauta(id) {
    const p = pautas.find((x) => x.id === id);
    const { error } = await supabase.from("pautas")
      .update({ stage: "materiais", discarded_reason: null,
        payload: { ...(p.payload || {}), discarded_at: null },
        updated_by: me.email }).eq("id", id);
    if (error) return toast("Não reabriu: " + error.message);
    await audit("pauta.reabrir", "pautas", id, { title: p.title });
    toast("↩ Pauta reaberta na Central.");
    await loadPautas(); render();
  }

  async function deletePauta(id) {
    const p = pautas.find((x) => x.id === id);
    if (!confirm(`Excluir a pauta "${p.title}"?\nEla sai do fluxo e fica registrada como descartada.`)) return;
    // editor descarta (não reoferecida pelas rotinas); admin pode apagar de vez no banco
    const { error } = await supabase.from("pautas")
      .update({ stage: "descartada", discarded_reason: "excluída pela equipe",
        payload: { ...(p.payload || {}), discarded_at: new Date().toISOString() },
        updated_by: me.email })
      .eq("id", id);
    if (error) return toast("Não excluiu: " + error.message);
    await audit("pauta.delete", "pautas", id, { title: p.title, from: p.stage });
    await loadPautas(); render();
  }

  // ---------- importação do seed (admin, idempotente) ----------
  async function importSeed(auto = false) {
    if (importing) return; importing = true;
    const btn = $("btn-import"), rep = $("import-report");
    if (btn) { btn.disabled = true; btn.textContent = "⏳ Importando…"; }
    const lines = [];
    const progress = (msg) => {
      importReportHtml = `<div class="card" style="margin-bottom:14px;border-color:var(--amber)">
        <h2>⏳ ${auto ? "Banco vazio detectado — importando o painel interno automaticamente…" : "Importando o painel interno…"}</h2>
        ${lines.map((l) => `<p>${l}</p>`).join("")}<p class="muted">${esc(msg)}</p></div>`;
      const r = $("import-report"); if (r) r.innerHTML = importReportHtml;
    };
    progress("Baixando os dados…");
    try {
      const seedRes = await fetch("sql/seed-dados.json?v=20261229-1356");
      if (!seedRes.ok) throw new Error("O arquivo de importação não está mais publicado (removido por segurança: continha leituras das redes). Os dados vivos estão no Supabase, atrás do login; nada a importar por aqui.");
      const seed = await seedRes.json();
      progress(`Dados recebidos (${seed.pautas.length} pautas). Gravando…`);
      const existingRefs = async (table) => {
        const { data, error } = await supabase.from(table).select("payload");
        if (error) throw new Error(table + ": " + error.message);
        return new Set((data || []).map((r) => r.payload && r.payload.seed_ref).filter(Boolean));
      };
      const insertMissing = async (table, rows, label) => {
        const have = await existingRefs(table);
        const fresh = rows.filter((r) => !have.has(r.payload.seed_ref));
        let inserted = 0;
        for (let i = 0; i < fresh.length; i += 50) {
          const chunk = fresh.slice(i, i + 50);
          const { error } = await supabase.from(table).insert(chunk);
          if (error) throw new Error(label + ": " + error.message);
          inserted += chunk.length;
        }
        lines.push(`${label}: <strong>${inserted}</strong> novos · ${rows.length - inserted} já existiam`);
        progress("Gravando o restante…");
        return inserted;
      };
      // pautas: dedupe também por source_ref
      const { data: haveP } = await supabase.from("pautas").select("source_ref");
      const haveRefs = new Set((haveP || []).map((r) => r.source_ref).filter(Boolean));
      const freshP = seed.pautas.filter((r) => !haveRefs.has(r.source_ref));
      for (let i = 0; i < freshP.length; i += 50) {
        const { error } = await supabase.from("pautas").insert(freshP.slice(i, i + 50));
        if (error) throw new Error("pautas: " + error.message);
      }
      lines.push(`Pautas: <strong>${freshP.length}</strong> novas · ${seed.pautas.length - freshP.length} já existiam`);
      progress("Pautas gravadas. Boletim, leituras, stories e calendário…");
      await insertMissing("bulletin_editions", seed.bulletin_editions, "Edições do boletim");
      // itens do boletim: resolver edição e pauta pelos refs
      const { data: eds } = await supabase.from("bulletin_editions").select("id,edition_date");
      const edByDate = Object.fromEntries((eds || []).map((e) => [e.edition_date, e.id]));
      const { data: ps } = await supabase.from("pautas").select("id,source_ref");
      const pautaByRef = Object.fromEntries((ps || []).map((x) => [x.source_ref, x.id]));
      const items = seed.bulletin_items.map(({ _edition_date, _pauta_ref, ...r }) => ({
        ...r, edition_id: edByDate[_edition_date] || null,
        pauta_id: _pauta_ref ? (pautaByRef[_pauta_ref] || null) : null,
      }));
      await insertMissing("bulletin_items", items, "Itens do boletim");
      await insertMissing("readings", seed.readings, "Leituras");
      await insertMissing("stories", seed.stories, "Stories");
      await insertMissing("calendar_contents", seed.calendar_contents, "Conteúdos do calendário");
      await audit("dados.importar", "seed", seed.gerado_em, { linhas: lines });
      await loadAll();
      importReportHtml = `<div class="card" style="margin-bottom:14px;border-color:var(--green)"><h2>✅ Painel atualizado com o estado do painel interno</h2>
        ${lines.map((l) => `<p>${l}</p>`).join("")}
        <p class="muted">Foto de ${esc(seed.gerado_em)}. Rodar de novo não duplica: o que já existe é reconhecido e pulado.</p></div>`;
      toast("Dados importados.");
      render();
    } catch (e) {
      importReportHtml = `<div class="card" style="margin-bottom:14px;border-color:var(--red)"><h2>⚠️ Importação interrompida</h2>
        ${lines.map((l) => `<p>${l}</p>`).join("")}<p class="error">${esc(e.message)}</p>
        <p class="muted">Use o botão vermelho “Atualizar com o painel interno” para tentar de novo: o que já entrou não duplica.</p></div>`;
      const r = $("import-report"); if (r) r.innerHTML = importReportHtml;
    }
    importing = false;
    const b2 = $("btn-import");
    if (b2) { b2.disabled = false; b2.textContent = "⬇ Atualizar com o painel interno"; }
  }

  // ---------- Calendário ----------
  function renderCalendario(m) {
    const y = calCursor.getFullYear(), mo = calCursor.getMonth();
    const first = new Date(y, mo, 1), days = new Date(y, mo + 1, 0).getDate();
    const lead = (first.getDay() + 6) % 7;
    const monthName = first.toLocaleDateString("pt-BR", { month: "long", year: "numeric" });
    const key = (d) => d ? String(d).slice(0, 10) : null;
    const events = {};
    const add = (date, html) => { if (date) (events[date] = events[date] || []).push(html); };
    const seenPost = new Set();
    calendarContents.forEach((c) => {
      seenPost.add(key(c.published_at) + "|" + (c.title || "").toLowerCase());
      add(key(c.published_at),
        `<div class="calevent done">✅ ${c.link ? `<a href="${esc(c.link)}" target="_blank" rel="noopener">${esc(c.title)}</a>` : esc(c.title)}
          <div class="meta">${netBadge(c.network)}${c.format ? `<span class="pill">${esc(c.format)}</span>` : ""}
          ${c.views != null ? `<span class="pill">👁 ${fmt(c.views)}</span>` : ""}
          ${c.likes != null ? `<span class="pill">❤️ ${fmt(c.likes)}</span>` : ""}</div></div>`);
    });
    pautas.filter((p) => p.stage !== "descartada").forEach((p) => {
      if (p.published_at) {
        if (!seenPost.has(key(p.published_at) + "|" + (p.title || "").toLowerCase()))
          add(key(p.published_at), `<div class="calevent done">✅ ${esc(p.title)}
            <div class="meta">${pubIcons(p)}${bestReading(p) && bestReading(p).views != null ? `<span class="pill">👁 ${fmt(bestReading(p).views)}</span>` : ""}</div></div>`);
      } else {
        if (p.planned_date) add(key(p.planned_date),
          `<div class="calevent ${p.priority === "urgente" ? "urgent" : ""}">📌 ${esc(p.title)}
            <div class="meta"><span class="pill">${esc(STAGE_LABEL[p.stage] || p.stage)}</span>${p.network ? netBadge(p.network) : ""}</div></div>`);
        if (p.deadline && p.deadline !== p.planned_date) add(key(p.deadline),
          `<div class="calevent ${p.priority === "urgente" ? "urgent" : ""}">⏰ prazo · ${esc(p.title)}</div>`);
      }
    });
    const storyDays = {};
    stories.forEach((st) => {
      const k = key(st.posted_at); if (!k) return;
      (storyDays[k] = storyDays[k] || []).push(st);
    });
    const inMonth = (k) => k && k.startsWith(`${y}-${String(mo+1).padStart(2,"0")}`);
    const nPosts = Object.keys(events).filter(inMonth).reduce((a,k) => a + events[k].length, 0);
    const nStories = Object.keys(storyDays).filter(inMonth).reduce((a,k) => a + storyDays[k].length, 0);
    let cells = "";
    for (let i = 0; i < lead; i++) cells += `<div class="calcell off"></div>`;
    for (let d = 1; d <= days; d++) {
      const k = `${y}-${String(mo + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
      const today = k === isoDay(new Date());
      const sts = storyDays[k] || [];
      cells += `<div class="calcell ${today ? "today" : ""}"><div class="calday">${d}
        ${sts.length ? `<span class="pill">⭕ ${sts.length}</span>` : ""}</div>
        ${(events[k] || []).join("")}
        ${sts.slice(0, 3).map((st) => `<div class="calevent story">⭕ ${esc(st.title || "Story")}</div>`).join("")}
        ${sts.length > 3 ? `<div class="muted calmore">+${sts.length - 3} stories</div>` : ""}</div>`;
    }
    m.innerHTML = `<div class="toolbar"><h1 style="margin:0;text-transform:capitalize">📅 ${monthName}</h1>
      <span class="muted">${nPosts} conteúdos/pautas · ⭕ ${nStories} stories</span>
      <span class="spacer"></span>
      <button class="btn" id="cal-prev">←</button><button class="btn" id="cal-today">Hoje</button>
      <button class="btn" id="cal-next">→</button></div>
      <div class="calgrid">${["seg","ter","qua","qui","sex","sáb","dom"].map((d) => `<div class="calhead">${d}</div>`).join("")}${cells}</div>
      <p class="muted">✅ saiu · 📌 postagem planejada · ⏰ prazo sazonal · ⭕ stories do dia</p>`;
    // Agenda + alertas + resumo do mês + sem data
    const monthPrefix = `${y}-${String(mo+1).padStart(2,"0")}`;
    const saiuMes = calendarContents.filter((c) => String(c.published_at || "").startsWith(monthPrefix));
    const saiuPautas = pautas.filter((p) => String(p.published_at || "").startsWith(monthPrefix));
    const viewsMes = saiuMes.reduce((a,c) => a + (c.views || 0), 0)
      + saiuPautas.reduce((a,p) => a + ((bestReading(p) || {}).views || 0), 0);
    const likesMes = saiuMes.reduce((a,c) => a + (c.likes || 0), 0)
      + saiuPautas.reduce((a,p) => a + ((bestReading(p) || {}).likes || 0), 0);
    const plannedByDay = {};
    pautas.filter((p) => p.planned_date && !["postada","descartada"].includes(p.stage))
      .forEach((p) => { const k = String(p.planned_date).slice(0,10);
        (plannedByDay[k] = plannedByDay[k] || []).push(p); });
    const alerts = [];
    Object.entries(plannedByDay).forEach(([k, ps]) => {
      if (ps.length >= 2) alerts.push(`📆 ${fmtDate(k)}: ${ps.length} postagens no mesmo dia (${ps.map((p) => esc(p.title)).join(" · ")})`);
      const ctas = ps.map((p) => p.cta).filter(Boolean);
      const dup = ctas.find((c, i) => ctas.indexOf(c) !== i);
      if (dup) alerts.push(`🔁 ${fmtDate(k)}: CTA ${esc(dup)} repetido no mesmo dia`);
    });
    const agenda = pautas.filter((p) => (p.planned_date || p.deadline) &&
        !["postada","descartada"].includes(p.stage) &&
        String(p.planned_date || p.deadline).slice(0,10) >= isoDay(new Date()))
      .sort((a,b) => String(a.planned_date || a.deadline).localeCompare(String(b.planned_date || b.deadline)))
      .slice(0, 10);
    const semData = pautas.filter((p) => !p.planned_date && !p.deadline &&
      !["postada","descartada"].includes(p.stage));
    const extra = `
      <div class="grid2" style="margin-top:14px">
        <div class="card"><h2>🗓 Agenda</h2>
          ${agenda.length ? agenda.map((p) => `<div class="deadline-row">
            <strong>${fmtDate(p.planned_date || p.deadline)}</strong>
            <span class="deadline-title">${esc(p.title)}</span>
            <span class="pill">${esc(STAGE_LABEL[p.stage] || p.stage)}</span>
            ${p.cta ? `<span class="pill cta">CTA ${esc(p.cta)}</span>` : ""}</div>`).join("")
            : '<p class="muted">Nada agendado.</p>'}
        </div>
        <div class="card ${alerts.length ? "card-amber" : ""}"><h2>⚠️ Alertas</h2>
          ${alerts.length ? alerts.map((a) => `<div class="deadline-row">${a}</div>`).join("")
            : '<p class="muted">Sem conflito de dia ou CTA repetido.</p>'}
          <h2 style="margin-top:14px">📤 Saíram no mês</h2>
          <div class="meta"><span class="pill">✅ ${saiuMes.length + saiuPautas.length} conteúdos</span>
            <span class="pill">👁 ${fmt(viewsMes)}</span><span class="pill">❤️ ${fmt(likesMes)}</span>
            <span class="pill">⭕ ${nStories} stories no mês</span></div>
        </div>
      </div>
      ${semData.length ? `<div class="card" style="margin-top:14px"><h2>📌 Sem data (${semData.length})</h2>
        <div class="meta">${semData.slice(0, 24).map((p) =>
          `<button class="pill pill-link" data-open-cal="${p.id}">${esc(p.title)}</button>`).join("")}</div></div>` : ""}
      <div id="modal-root"></div>`;
    m.innerHTML += extra;
    m.querySelectorAll("[data-open-cal]").forEach((b) => b.onclick = () =>
      openPautaEditor(pautas.find((x) => x.id === +b.dataset.openCal)));
    $("cal-prev").onclick = () => { calCursor.setMonth(mo - 1); render(); };
    $("cal-next").onclick = () => { calCursor.setMonth(mo + 1); render(); };
    $("cal-today").onclick = () => { calCursor = new Date(); calCursor.setDate(1); render(); };
  }

  // ---------- Boletim (acervo + itens) ----------
  function renderBoletim(m) {
    const today = isoDay(new Date());
    const edToday = editions.find((e) => String(e.edition_date).slice(0,10) === today);
    const ed = editions.find((e) => e.id === selectedEdition) || editions[0] || null;
    const seen = seenEditions();
    const edNew = ed && !seen.has(String(ed.edition_date));
    const pautaOf = (i) => pautas.find((p) => p.id === i.pauta_id) || null;
    const itemLink = (i) => i.link || (i.payload && i.payload.interno && i.payload.interno.linkUrl) || null;
    const hardReading = (i) => (i.payload && i.payload.interno && i.payload.interno.hardReading) || "";
    const itemHtml = (i) => {
      const p = pautaOf(i);
      return `<article class="bitem">
        <div class="meta"><span class="pill">${esc(i.kind)}</span>
        ${i.rank ? `<span class="pill">ranking ${i.rank}</span>` : ""}
        ${p ? `<span class="pill">📌 ${esc(p.title)} · ${esc(STAGE_LABEL[p.stage] || p.stage)}</span>` : ""}
        ${itemLink(i) ? `<a class="pill" href="${esc(itemLink(i))}" target="_blank" rel="noopener">fonte ↗</a>` : ""}</div>
        <div class="title">${esc(i.title)}</div>
        ${i.detail ? `<p class="muted">${esc(i.detail)}</p>` : ""}
        ${hardReading(i) ? `<div class="hard-reading"><strong>Leitura para a HARD</strong><p>${esc(hardReading(i))}</p></div>` : ""}
        ${canEdit() ? `<div class="actions">
          ${p ? `<button class="btn" data-item-pautas>Ver pautas</button>
            ${p.stage !== "stand_by" && p.stage !== "descartada" ? `<button class="btn" data-item-stage="${p.id}:stand_by">Stand by</button>` : ""}
            ${p.stage !== "descartada" ? `<button class="btn danger" data-item-stage="${p.id}:descartada">Descartar</button>`
              : `<button class="btn" data-item-stage="${p.id}:materiais">↩ Reabrir</button>`}`
          : `<button class="btn btn-green" data-item-virar="${i.id}">Virar pauta</button>`}
        </div>` : ""}
      </article>`;
    };
    const itemsOf = (editionId) => bulletinItems.filter((i) => i.edition_id === editionId)
      .sort((a,b) => (a.rank ?? 99) - (b.rank ?? 99));
    m.innerHTML = `
      <div class="toolbar"><h1 style="margin:0">📰 Boletim</h1><span class="spacer"></span>
        <button class="btn ${boletimView === "dia" ? "primary" : ""}" id="bv-dia">Boletim do dia${unseenEditions().length ? ` · ${unseenEditions().length}` : ""}</button>
        <button class="btn ${boletimView === "itens" ? "primary" : ""}" id="bv-itens">Itens e oportunidades</button>
      </div>
      ${!edToday ? `<div class="card card-amber" style="margin-bottom:14px">⚠️ A edição de hoje (${fmtDate(today)}) ainda não entrou no painel externo.</div>` : ""}
      ${boletimView === "dia" ? `
        ${ed ? `<div class="editions">${editions.map((e) =>
          `<button class="btn ${e.id === ed.id ? "primary" : ""}" data-ed="${e.id}">${fmtDate(e.edition_date)}${!seen.has(String(e.edition_date)) ? ' <span class="newdot" title="Edição nova"></span>' : ""}</button>`).join("")}</div>
        <div class="card" style="margin-top:14px">
          <div class="toolbar" style="margin:0"><h2 style="margin:0">${esc(ed.title)}${edNew ? ' <span class="pill cta">novo</span>' : ""}</h2>
            <span class="spacer"></span>
            ${ed.pdf_url ? `<a class="btn primary" href="${esc(ed.pdf_url)}" target="_blank" rel="noopener">Baixar PDF</a>` : ""}</div>
          ${ed.summary ? `<p class="muted">${esc(ed.summary)}</p>` : ""}
          ${ed.pdf_url
            ? `<iframe class="pdf-viewer" src="${esc(ed.pdf_url)}" title="PDF do boletim"></iframe>`
            : `<div class="pdf-missing">📄 PDF desta edição ainda não migrado para o painel externo — os itens abaixo são o registro disponível aqui.</div>`}
          ${itemsOf(ed.id).length ? itemsOf(ed.id).map(itemHtml).join("")
            : '<p class="muted">Sem itens registrados nesta edição.</p>'}
        </div>`
        : `<div class="card empty"><p>Nenhuma edição ainda.${me.role === "admin" ? " Use <strong>Atualizar com o painel interno</strong> na aba Hoje." : ""}</p></div>`}`
      : `
        ${canEdit() && ed ? `<div class="card" style="margin-bottom:14px"><h2>+ Item</h2>
          <form id="item-form" class="accform">
            <select class="input" id="item-kind"><option value="oportunidade">Oportunidade</option>
              <option value="noticia">Notícia</option><option value="destaque">Destaque</option>
              <option value="descoberta">Descoberta</option><option value="prazo">Prazo</option></select>
            <input class="input" id="item-title" placeholder="Título do item" required style="flex:2">
            <input class="input" id="item-detail" placeholder="Detalhe (opcional)" style="flex:2">
            <button class="btn primary" type="submit">Adicionar à edição atual</button>
          </form></div>` : ""}
        ${editions.map((e) => `<div class="card" style="margin-bottom:14px">
          <h2>${fmtDate(e.edition_date)} · ${esc(e.title)}</h2>
          ${itemsOf(e.id).length ? itemsOf(e.id).map(itemHtml).join("")
            : '<p class="muted">Sem itens.</p>'}</div>`).join("")}
      `}
      <div id="modal-root"></div>`;
    $("bv-dia").onclick = () => { boletimView = "dia"; render(); };
    $("bv-itens").onclick = () => { boletimView = "itens"; render(); };
    m.querySelectorAll("[data-ed]").forEach((b) => b.onclick = () => {
      selectedEdition = +b.dataset.ed;
      const chosen = editions.find((e) => e.id === selectedEdition);
      if (chosen) markEditionSeen(chosen);
      renderTabs(); render();
    });
    if (boletimView === "dia" && edNew) { markEditionSeen(ed); renderTabs(); }
    m.querySelectorAll("[data-item-pautas]").forEach((b) => b.onclick = () => {
      pautasView = "fluxo"; activeTab = "pautas"; renderTabs(); render();
    });
    m.querySelectorAll("[data-item-stage]").forEach((b) => b.onclick = async () => {
      const [pid, stage] = b.dataset.itemStage.split(":");
      await movePauta(+pid, stage);
      activeTab = "boletim"; renderTabs(); render();
    });
    m.querySelectorAll("[data-item-virar]").forEach((b) => b.onclick = async () => {
      const i = bulletinItems.find((x) => x.id === +b.dataset.itemVirar); if (!i) return;
      const { data, error } = await supabase.from("pautas").insert({
        title: i.title, stage: "materiais", origin: "Boletim", priority: "media",
        next_step: i.detail || null, link: itemLink(i),
        source_ref: "boletim-item:" + i.id, created_by: me.email,
        payload: { interno: { status: "radar", hardReading: hardReading(i) } },
      }).select("id").single();
      if (error) return toast("Não virou pauta: " + error.message);
      await supabase.from("bulletin_items").update({ pauta_id: data.id }).eq("id", i.id);
      await audit("boletim.virar_pauta", "bulletin_items", i.id, { pauta_id: data.id });
      toast("✅ Item virou pauta na Central.");
      await loadAll(); renderTabs(); render();
    });
    const form = $("item-form");
    if (form) form.onsubmit = async (e) => {
      e.preventDefault();
      const { error } = await supabase.from("bulletin_items").insert({
        edition_id: ed.id, kind: $("item-kind").value,
        title: $("item-title").value.trim(), detail: $("item-detail").value.trim() || null,
        payload: { interno: { status: "novo" } } });
      if (error) return toast("Não adicionou: " + error.message);
      await loadAll(); render();
    };
  }

  // ---------- Acessos (só admin) ----------
  const ROLES = [["admin", "Admin"], ["editor", "Editor"], ["leitor", "Leitor"]];
  const roleOptions = (sel) => ROLES.map(([v, l]) =>
    `<option value="${v}" ${v === sel ? "selected" : ""}>${l}</option>`).join("");
  const when = (d) => d ? new Date(d).toLocaleString("pt-BR",
    { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "—";
  const avatarHtml = (r) => r.avatar_url
    ? `<img class="avatar" src="${esc(r.avatar_url)}" alt="">`
    : `<span class="avatar fallback">${esc((r.name || r.email || "?").slice(0, 1).toUpperCase())}</span>`;

  function renderAcessos(m) {
    if (me.role !== "admin") { m.innerHTML = `<div class="card empty"><p>Só o admin gerencia acessos.</p></div>`; return; }
    const pending = accessRequests.filter((r) => r.status === "pending");
    const blocked = accessRequests.filter((r) => r.status === "blocked");
    m.innerHTML = `
      <div class="toolbar"><h1 style="margin:0">🔐 Acessos</h1><span class="spacer"></span>
        <button class="btn" id="btn-acc-refresh">Atualizar</button></div>

      <div class="card" style="margin-bottom:14px;${pending.length ? "border-color:var(--amber)" : ""}">
        <h2>🙋 Solicitações pendentes ${pending.length ? `<span class="tabcount">${pending.length}</span>` : ""}</h2>
        ${pending.length ? pending.map((r) => `
          <div class="accrow">${avatarHtml(r)}
            <div class="accinfo"><strong>${esc(r.name || "—")}</strong>
              <div class="muted">${esc(r.email)} · solicitou ${when(r.requested_at)}</div></div>
            <select class="input" id="role-${esc(r.email)}">${roleOptions("editor")}</select>
            <button class="btn primary" data-approve="${esc(r.email)}">✅ Liberar</button>
            <button class="btn danger" data-block="${esc(r.email)}">⛔ Bloquear</button>
          </div>`).join("")
          : '<p class="muted">Nenhuma solicitação aguardando. Quem logar com Google sem acesso aparece aqui automaticamente.</p>'}
      </div>

      <div class="card" style="margin-bottom:14px">
        <h2>➕ Liberar um e-mail direto</h2>
        <div class="accform">
          <input class="input" id="acc-email" type="email" placeholder="email@empresa.com.br">
          <input class="input" id="acc-name" type="text" placeholder="Nome (opcional)">
          <select class="input" id="acc-role">${roleOptions("editor")}</select>
          <button class="btn primary" id="btn-acc-add">Liberar acesso</button>
        </div>
        <p class="muted">A pessoa entra com o Google desse e-mail e cai direto no painel. Editor move/edita pautas; leitor só vê; admin faz tudo, inclusive gerenciar acessos.</p>
      </div>

      <div class="card" style="margin-bottom:14px">
        <h2>👥 Quem tem acesso (${profiles.filter((p) => p.active).length} ativos)</h2>
        ${profiles.map((p) => { const self = p.email === me.email; return `
          <div class="accrow ${p.active ? "" : "inactive"}">${avatarHtml(p)}
            <div class="accinfo"><strong>${esc(p.name || "—")}</strong>${self ? ' <span class="pill">você</span>' : ""}
              <div class="muted">${esc(p.email)}${p.active ? "" : " · desativado"}</div></div>
            <select class="input" data-role-for="${esc(p.email)}" ${self ? "disabled title='Você não pode mudar o próprio papel'" : ""}>${roleOptions(p.role)}</select>
            <button class="btn" data-toggle="${esc(p.email)}" ${self ? "disabled title='Você não pode se desativar'" : ""}>${p.active ? "Desativar" : "Ativar"}</button>
            <button class="btn danger" data-remove="${esc(p.email)}" ${self ? "disabled title='Você não pode se remover'" : ""}>Remover</button>
          </div>`; }).join("")}
      </div>

      ${blocked.length ? `<div class="card">
        <h2>⛔ Bloqueados (${blocked.length})</h2>
        ${blocked.map((r) => `
          <div class="accrow inactive">${avatarHtml(r)}
            <div class="accinfo"><strong>${esc(r.name || "—")}</strong>
              <div class="muted">${esc(r.email)} · bloqueado ${when(r.decided_at)}</div></div>
            <select class="input" id="role-${esc(r.email)}">${roleOptions("editor")}</select>
            <button class="btn primary" data-approve="${esc(r.email)}">✅ Liberar</button>
          </div>`).join("")}
        <p class="muted">Bloqueado não gera solicitação nova a cada login. Só volta se você liberar aqui.</p>
      </div>` : ""}`;

    $("btn-acc-refresh").onclick = () => loadAcessos();
    $("btn-acc-add").onclick = addAccess;
    m.querySelectorAll("[data-approve]").forEach((b) => b.onclick = () => approveRequest(b.dataset.approve));
    m.querySelectorAll("[data-block]").forEach((b) => b.onclick = () => blockRequest(b.dataset.block));
    m.querySelectorAll("[data-role-for]").forEach((s) => s.onchange = () => changeRole(s.dataset.roleFor, s.value));
    m.querySelectorAll("[data-toggle]").forEach((b) => b.onclick = () => toggleActive(b.dataset.toggle));
    m.querySelectorAll("[data-remove]").forEach((b) => b.onclick = () => removeProfile(b.dataset.remove));
  }

  async function approveRequest(email) {
    const role = ($("role-" + email) || {}).value || "editor";
    const req = accessRequests.find((r) => r.email === email) || {};
    const { error } = await supabase.from("profiles").upsert(
      { email, name: req.name || null, role, active: true }, { onConflict: "email" });
    if (error) return toast("Não liberou: " + error.message);
    await supabase.from("access_requests").update(
      { status: "approved", role_granted: role, decided_by: me.email, decided_at: new Date().toISOString() })
      .eq("email", email);
    await audit("acesso.liberar", "profiles", email, { role, via: "solicitacao" });
    toast(`✅ ${email} liberado como ${role}. É só a pessoa recarregar o painel.`);
    await loadAcessos();
  }

  async function blockRequest(email) {
    if (email === me.email) return toast("Você não pode se bloquear.");
    const { error } = await supabase.from("access_requests").update(
      { status: "blocked", decided_by: me.email, decided_at: new Date().toISOString() }).eq("email", email);
    if (error) return toast("Não bloqueou: " + error.message);
    if (email !== me.email)
      await supabase.from("profiles").update({ active: false }).eq("email", email);
    await audit("acesso.bloquear", "access_requests", email, {});
    toast(`⛔ ${email} bloqueado.`);
    await loadAcessos();
  }

  async function addAccess() {
    const email = $("acc-email").value.trim().toLowerCase();
    const name = $("acc-name").value.trim() || null;
    const role = $("acc-role").value;
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return toast("E-mail inválido.");
    const { error } = await supabase.from("profiles").upsert(
      { email, name, role, active: true }, { onConflict: "email" });
    if (error) return toast("Não liberou: " + error.message);
    await supabase.from("access_requests").update(
      { status: "approved", role_granted: role, decided_by: me.email, decided_at: new Date().toISOString() })
      .eq("email", email);
    await audit("acesso.liberar", "profiles", email, { role, via: "direto" });
    toast(`✅ ${email} liberado como ${role}.`);
    await loadAcessos();
  }

  async function changeRole(email, role) {
    if (email === me.email) return toast("Você não pode mudar o próprio papel.");
    const { error } = await supabase.from("profiles").update({ role }).eq("email", email);
    if (error) return toast("Não trocou: " + error.message);
    await audit("acesso.papel", "profiles", email, { role });
    toast(`${email} agora é ${role}.`);
    await loadAcessos();
  }

  async function toggleActive(email) {
    if (email === me.email) return toast("Você não pode se desativar.");
    const p = profiles.find((x) => x.email === email);
    if (p.active && !confirm(`Desativar ${email}? A pessoa perde o acesso na hora.`)) return;
    const { error } = await supabase.from("profiles").update({ active: !p.active }).eq("email", email);
    if (error) return toast("Não alterou: " + error.message);
    await audit(p.active ? "acesso.desativar" : "acesso.ativar", "profiles", email, {});
    toast(`${email} ${p.active ? "desativado" : "ativado"}.`);
    await loadAcessos();
  }

  async function removeProfile(email) {
    if (email === me.email) return toast("Você não pode se remover.");
    if (!confirm(`Remover ${email} da lista de acessos?\nSe a pessoa logar de novo, vira solicitação pendente para você decidir.`)) return;
    const { error } = await supabase.from("profiles").delete().eq("email", email);
    if (error) return toast("Não removeu: " + error.message);
    await supabase.from("access_requests").delete().eq("email", email);
    await audit("acesso.remover", "profiles", email, {});
    toast(`${email} removido.`);
    await loadAcessos();
  }

  // ---------- Estatísticas (foco Instagram) ----------
  function sparkline(values, color) {
    const vals = values.filter((v) => v != null);
    if (vals.length < 2) return '<span class="muted">—</span>';
    const min = Math.min(...vals), max = Math.max(...vals), span = (max - min) || 1;
    const pts = vals.map((v, i) =>
      `${(i / (vals.length - 1) * 100).toFixed(1)},${(30 - (v - min) / span * 26).toFixed(1)}`).join(" ");
    const up = vals[vals.length - 1] >= vals[0];
    return `<svg class="spark" viewBox="0 0 100 32" preserveAspectRatio="none" aria-hidden="true">
      <polyline points="${pts}" fill="none" stroke="${color || (up ? "var(--green)" : "var(--red)")}"
        stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/></svg>`;
  }
  // barra verde quando positivo, vermelha quando negativo
  function deltaBar(cur, prev) {
    if (cur == null || prev == null || !prev) return "";
    const pct = (cur - prev) / Math.abs(prev) * 100;
    if (!pct) return "";
    const w = Math.min(100, Math.max(4, Math.abs(pct)));
    return `<div class="deltabar"><span class="${pct > 0 ? "pos" : "neg"}" style="width:${w}%"></span></div>`;
  }

  function renderEstatisticas(m) {
    const ig = readings.filter((r) => (r.network || "").toLowerCase() === "instagram")
      .sort((a, b) => String(b.period_end).localeCompare(String(a.period_end)));
    const cur = ig[0];
    // período comparável: anterior, com duração mais próxima da atual
    const dur = (r) => (parseDay(r.period_end) - parseDay(r.period_start)) / 864e5;
    const prev = cur && ig.filter((r) => r.period_end < cur.period_start)
      .sort((a,b) => Math.abs(dur(a) - dur(cur)) - Math.abs(dur(b) - dur(cur))
        || String(b.period_end).localeCompare(String(a.period_end)))[0];
    const card = (icon, label, v, pv) => `<div class="card"><div class="muted">${icon} ${label}</div>
      <div class="stat">${fmt(v)}${delta(v, pv)}</div>${deltaBar(v, pv)}</div>`;
    // ranking por views: leitura mais completa (7d → 72h → 24h) + calendário, sem duplicar
    const seen = new Set(), rank = [];
    pautas.forEach((p) => {
      const best = bestReading(p);
      if (best && best.views != null) {
        rank.push({ title: p.title, views: best.views, likes: best.likes, comments: best.comments,
          saves: best.saves, shares: best.shares, network: p.network, link: p.link, pauta: p });
        if (p.link) seen.add(p.link);
        seen.add((p.title || "").toLowerCase());
      }
    });
    calendarContents.forEach((c) => {
      if (c.views == null || (c.link && seen.has(c.link)) || seen.has((c.title || "").toLowerCase())) return;
      rank.push({ title: c.title, views: c.views, likes: c.likes, comments: c.comments,
        saves: null, shares: null, network: c.network, link: c.link, pauta: null });
    });
    rank.sort((a, b) => b.views - a.views);
    const max = rank.length ? rank[0].views : 1;
    const otherNets = [...new Set(readings.map((r) => (r.network || "").toLowerCase())
      .filter((n) => n && n !== "instagram" && n !== "linkedin"))]; // LinkedIn retirado do painel
    const others = otherNets.map((n) => {
      const rs = readings.filter((r) => (r.network || "").toLowerCase() === n)
        .sort((a,b) => String(b.period_end).localeCompare(String(a.period_end)));
      return { net: n, cur: rs[0],
        prev: rs[0] && rs.find((r) => r.period_end < rs[0].period_start) };
    }).filter((o) => o.cur);
    const igAsc = ig.slice().reverse();
    m.innerHTML = `
      <div class="toolbar"><h1 style="margin:0">📊 Estatísticas</h1>${netBadge("instagram")}
        <span class="spacer"></span>
        ${cur ? `<span class="muted">${fmtDate(cur.period_start)} – ${fmtDate(cur.period_end)}${cur.partial ? " · parcial" : ""}${prev ? ` · vs ${fmtDate(prev.period_start)} – ${fmtDate(prev.period_end)}` : ""}</span>` : ""}</div>
      ${cur ? `<div class="grid">
        ${card("👥", "Seguidores", cur.followers, prev && prev.followers)}
        ${card("👁", "Views", cur.views, prev && prev.views)}
        ${card("🧑", "Viewers", cur.viewers, prev && prev.viewers)}
        ${card("🏠", "Visitas ao perfil", cur.profile_visits, prev && prev.profile_visits)}
        ${card("🔗", "Cliques na bio", cur.bio_link_taps, prev && prev.bio_link_taps)}
        ${card("❤️", "Interações", cur.interactions, prev && prev.interactions)}
        ${cur.net_followers != null ? `<div class="card"><div class="muted">➕ Seguidores líquidos</div>
          <div class="stat" style="color:${cur.net_followers > 0 ? "var(--green)" : cur.net_followers < 0 ? "var(--red)" : "inherit"}">${cur.net_followers > 0 ? "+" : ""}${fmt(cur.net_followers)}</div>
          ${cur.net_followers !== 0 ? `<div class="deltabar"><span class="${cur.net_followers > 0 ? "pos" : "neg"}" style="width:${Math.min(100, Math.max(4, Math.abs(cur.net_followers)))}%"></span></div>` : ""}</div>` : ""}
      </div>` : `<div class="card empty"><p>Sem leituras ainda.${me.role === "admin" ? " Use <strong>Atualizar com o painel interno</strong> na aba Hoje." : ""}</p></div>`}
      ${canEdit() ? `<div class="card" style="margin-top:14px"><h2>+ Registrar leitura</h2>
        <form id="reading-form" class="reading-form">
          ${[["network","Rede","select"],["period_start","Início","date"],["period_end","Fim","date"],
             ["followers","👥 Seguidores"],["views","👁 Views"],["viewers","🧑 Viewers"],
             ["profile_visits","🏠 Visitas"],["bio_link_taps","🔗 Cliques bio"],
             ["likes","❤️ Likes"],["comments","💬 Comentários"],["saves","🔖 Saves"],
             ["shares","↗ Shares"],["interactions","Interações"],["net_followers","Saldo seguidores"]]
            .map(([k,l,type]) => type === "select"
              ? `<label>${l}<select class="input" id="rf-${k}">
                  ${["instagram","facebook","tiktok","youtube","x"].map((n) =>
                    `<option value="${n}">${NETWORKS[n][0]}</option>`).join("")}</select></label>`
              : `<label>${l}<input class="input" id="rf-${k}" type="${type || "number"}"></label>`).join("")}
          <label>Fonte<input class="input" id="rf-source" placeholder="De onde veio"></label>
          <button class="btn primary" type="submit">Registrar</button>
        </form></div>` : ""}
      ${cur ? `<div class="grid2" style="margin-top:14px">
        <div class="card"><h2>📊 Semana x semana ${prev ? `<span class="muted" style="font-size:13px">vs ${fmtDate(prev.period_start)} – ${fmtDate(prev.period_end)}</span>` : ""}</h2>
          ${[["👥 Seguidores","followers"],["👁 Views","views"],["🧑 Viewers","viewers"],
             ["🏠 Visitas ao perfil","profile_visits"],["🔗 Cliques na bio","bio_link_taps"],
             ["❤️ Likes","likes"],["💬 Comentários","comments"],["🔖 Saves","saves"],["↗ Shares","shares"]]
            .map(([l,k]) => `<div class="weekrow"><span>${l}</span>
              <strong>${fmt(cur[k])}${delta(cur[k], prev && prev[k])}</strong>
              <span class="weekbar">${deltaBar(cur[k], prev && prev[k])}</span></div>`).join("")}
        </div>
        <div class="card"><h2>👥 Seguidores</h2>
          ${sparkline(igAsc.map((r) => r.followers))}
          <div class="meta">
            <span class="pill">saldo ${cur.net_followers == null ? "—" : (cur.net_followers > 0 ? "+" : "") + fmt(cur.net_followers)}</span>
            <span class="pill">🔗 ${cur.profile_visits > 0 && cur.bio_link_taps != null
              ? (cur.bio_link_taps / cur.profile_visits * 100).toFixed(1).replace(".", ",") : "—"} cliques/100 visitas</span>
            <span class="pill">${igAsc.length ? fmt(igAsc[0].followers) + " → " + fmt(igAsc[igAsc.length-1].followers) : "—"}</span>
          </div>
          <h2 style="margin-top:14px">👁 Views por leitura</h2>
          ${sparkline(igAsc.map((r) => r.views))}
          <div class="muted">${ig.length} leituras registradas</div>
        </div>
      </div>` : ""}
      <div class="card" style="margin-top:14px"><h2>🕘 Leituras por post · 24h / 72h / 7 dias</h2>
        ${lastPosted(5).length ? lastPosted(5).map((p) => `<div class="resultrow">
          <div class="result-head"><strong>${esc(p.title)}</strong>${pubIcons(p)}
            <span class="muted">${fmtDate(p.published_at)}</span></div>
          ${readingBoxes(p)}</div>`).join("")
          : '<p class="muted">Nenhuma postagem registrada.</p>'}
      </div>
      <div class="card" style="margin-top:14px"><h2>🏆 Ranking por views</h2>
        ${rank.length ? rank.slice(0, 15).map((r, i) => `<div class="rankrow">
          <span class="rankpos${i < 3 ? " top" + (i + 1) : ""}">${i < 3 ? ["🥇","🥈","🥉"][i] : i + 1 + "º"}</span>
          <span class="ranktitle">${r.link ? `<a href="${esc(r.link)}" target="_blank" rel="noopener">${esc(r.title)}</a>` : esc(r.title)}
            <span class="meta">${r.pauta ? pubIcons(r.pauta) : netBadge(r.network)}
            <span class="pill">❤️ ${fmt(r.likes)}</span><span class="pill">💬 ${fmt(r.comments)}</span>
            <span class="pill">🔖 ${fmt(r.saves)}</span><span class="pill">↗ ${fmt(r.shares)}</span></span></span>
          <span class="rankbar"><span style="width:${Math.max(3, Math.round(r.views / max * 100))}%"></span></span>
          <strong>👁 ${fmt(r.views)}</strong></div>`).join("")
          : '<p class="muted">Sem posts com views registrados.</p>'}
      </div>
      ${others.length ? `<div class="grid" style="margin-top:14px">${others.map((o) =>
        `<div class="card">${netBadge(o.net)}<div class="stat">${fmt(o.cur.followers)}${delta(o.cur.followers, o.prev && o.prev.followers)}</div>
         ${deltaBar(o.cur.followers, o.prev && o.prev.followers)}
         <div class="meta"><span class="pill">👁 ${fmt(o.cur.views)}${delta(o.cur.views, o.prev && o.prev.views)}</span>
           <span class="pill">❤️ ${fmt(o.cur.interactions)}</span>
           <span class="pill">🏠 ${fmt(o.cur.profile_visits)}</span>
           <span class="pill">🔗 ${fmt(o.cur.bio_link_taps)}</span></div>
         <div class="muted">${fmtDate(o.cur.period_start)} – ${fmtDate(o.cur.period_end)}${o.cur.partial ? " · parcial" : ""}</div></div>`).join("")}</div>` : ""}
      <div class="card" style="margin-top:14px"><h2>🕘 Histórico de leituras ${netBadge("instagram")}</h2>
        ${ig.length ? ig.map((r, i) => { const pv = ig[i + 1]; return `<div class="histrow"><strong>${fmtDate(r.period_start)} – ${fmtDate(r.period_end)}</strong>
          ${r.partial ? '<span class="pill">parcial</span>' : ""}
          <span>👥 ${fmt(r.followers)}${delta(r.followers, pv && pv.followers)}</span><span>👁 ${fmt(r.views)}${delta(r.views, pv && pv.views)}</span>
          <span>🧑 ${fmt(r.viewers)}</span><span>🏠 ${fmt(r.profile_visits)}</span>
          <span>🔗 ${fmt(r.bio_link_taps)}</span><span>❤️ ${fmt(r.interactions)}</span>
          ${(r.source || ((r.payload || {}).interno || {}).note)
            ? `<details class="hist-source"><summary>fonte</summary>
               <span class="muted">${esc(r.source || "")} ${esc(((r.payload || {}).interno || {}).note || "")}</span></details>` : ""}
          ${canEdit() ? `<button class="btn danger" data-reading-remove="${r.id}">Remover</button>` : ""}
          </div>`; }).join("")
          : '<p class="muted">Nenhuma leitura.</p>'}
      </div>`;
    const rf = $("reading-form");
    if (rf) rf.onsubmit = async (e) => {
      e.preventDefault();
      const num = (k) => { const v = $("rf-" + k).value; return v === "" ? null : +v; };
      const row = { network: $("rf-network").value,
        period_start: $("rf-period_start").value || null,
        period_end: $("rf-period_end").value || null,
        source: $("rf-source").value.trim() || null, partial: false, payload: {} };
      ["followers","views","viewers","profile_visits","bio_link_taps","likes",
       "comments","saves","shares","interactions","net_followers"]
        .forEach((k) => { row[k] = num(k); });
      const { error } = await supabase.from("readings").insert(row);
      if (error) return toast("Não registrou: " + error.message);
      await audit("leitura.registrar", "readings", row.network, row);
      toast("✅ Leitura registrada.");
      await loadAll(); render();
    };
    m.querySelectorAll("[data-reading-remove]").forEach((b) => b.onclick = async () => {
      if (!confirm("Remover esta leitura do histórico?")) return;
      const { error } = await supabase.from("readings").delete().eq("id", +b.dataset.readingRemove);
      if (error) return toast("Não removeu: " + error.message);
      await loadAll(); render();
    });
  }
}
