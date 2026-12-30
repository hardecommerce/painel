// Painel de Pautas Hard — externo (v4.0, 30/12/2026)
// O painel em si é o interno transplantado exatamente (js/interno.js,
// compilado do App.tsx real: Agência abrindo no login + todas as abas).
// Este shell cuida só do que é do externo: login Google via Supabase,
// papéis admin/editor/leitor, Acessos (admin) e envio do PDF do
// boletim para o bucket privado. Dados: Supabase atrás do login (RLS).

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
const esc = (s) => String(s ?? "").replace(/[&<>\"']/g,
  (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '\"': "&quot;", "'": "&#39;" }[c]));

// Solicitação de acesso automática: quem loga com Google e não está
// autorizado gera (ou atualiza) a própria solicitação; admin decide em
// Acessos. Bloqueado não gera solicitação nova a cada login.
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
    } else if (req.status === "blocked") {
      msg.innerHTML = "⛔ Seu acesso foi <strong>bloqueado</strong> pelo admin. Fale com a equipe Hard se achar que foi engano.";
      return;
    } else {
      await supabase.from("access_requests")
        .update({ status: "pending", name, avatar_url: avatar, last_seen_at: new Date().toISOString() })
        .eq("email", email);
    }
    msg.innerHTML = "✅ <strong>Solicitação enviada.</strong> Aguarde a liberação do admin — quando liberar, é só recarregar esta página.";
  } catch (e) {
    console.error("access_requests", e);
    msg.innerHTML = "Peça ao admin para liberar seu e-mail no painel (Acessos).";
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
  let me = null; // { email, name, role }
  let profiles = [], accessRequests = [], editions = [];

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
    try {
      await supabase.from("audit_log").insert({
        actor_email: me.email, action, entity, entity_id: String(entityId ?? ""), detail: detail || {},
      });
    } catch { /* auditoria nunca trava a ação */ }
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
  if (!profile.user_id) {
    await supabase.from("profiles").update({ user_id: session.user.id, name: me.name }).eq("email", email);
  }

  // ---------- chip do usuário + overlays do externo ----------
  $("user-chip-name").textContent = me.name;
  $("user-chip-role").textContent = me.role;
  $("btn-acessos").classList.toggle("hidden", me.role !== "admin");
  $("btn-pdf").classList.toggle("hidden", me.role === "leitor");
  show("app");

  const overlay = $("overlay");
  const closeOverlay = () => { overlay.classList.add("hidden"); overlay.innerHTML = ""; };
  overlay.addEventListener("click", (e) => { if (e.target === overlay) closeOverlay(); });
  const openOverlay = (html) => {
    overlay.innerHTML = `<div class="overlay-card">${html}</div>`;
    overlay.classList.remove("hidden");
    const back = $("overlay-back");
    if (back) back.onclick = closeOverlay;
  };

  // ---------- painel transplantado ----------
  if (window.HardPainel && typeof window.HardPainel.mount === "function") {
    window.HardPainel.mount($("painel-root"), { supabase, me });
  } else {
    $("painel-root").innerHTML = `<div class="card empty" style="margin:24px">
      <h2>O painel não carregou</h2>
      <p class="muted">Recarregue a página. Se continuar, avise a equipe Hard.</p></div>`;
  }
  async function paintPending() {
    if (me.role !== "admin") return;
    const { data } = await supabase.from("access_requests")
      .select("email").eq("status", "pending");
    const n = (data || []).length;
    const badge = $("acessos-badge");
    badge.textContent = n;
    badge.classList.toggle("hidden", !n);
  }
  paintPending();
  setInterval(paintPending, 5 * 60 * 1000);

  // ---------- Acessos (só admin) ----------
  const ROLES = [["admin", "Admin"], ["editor", "Editor"], ["leitor", "Leitor"]];
  const roleOptions = (sel) => ROLES.map(([v, l]) =>
    `<option value="${v}" ${v === sel ? "selected" : ""}>${l}</option>`).join("");
  const when = (d) => d ? new Date(d).toLocaleString("pt-BR",
    { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "—";
  const avatarHtml = (r) => r.avatar_url
    ? `<img class="avatar" src="${esc(r.avatar_url)}" alt="">`
    : `<span class="avatar fallback">${esc((r.name || r.email || "?").slice(0, 1).toUpperCase())}</span>`;

  async function loadAcessos() {
    const { data: ps } = await supabase.from("profiles").select("*").order("created_at", { ascending: true });
    profiles = ps || [];
    const { data: rs, error } = await supabase.from("access_requests")
      .select("*").order("requested_at", { ascending: false });
    accessRequests = error ? [] : (rs || []);
    paintPending();
  }

  async function renderAcessos() {
    await loadAcessos();
    const pending = accessRequests.filter((r) => r.status === "pending");
    const blocked = accessRequests.filter((r) => r.status === "blocked");
    openOverlay(`
      <div class="toolbar"><h1 style="margin:0">🔐 Acessos</h1><span class="spacer"></span>
        <button class="btn" id="overlay-back">Voltar ao painel</button></div>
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
      </div>` : ""}`);
    $("btn-acc-add").onclick = addAccess;
    overlay.querySelectorAll("[data-approve]").forEach((b) => b.onclick = () => approveRequest(b.dataset.approve));
    overlay.querySelectorAll("[data-block]").forEach((b) => b.onclick = () => blockRequest(b.dataset.block));
    overlay.querySelectorAll("[data-role-for]").forEach((s) => s.onchange = () => changeRole(s.dataset.roleFor, s.value));
    overlay.querySelectorAll("[data-toggle]").forEach((b) => b.onclick = () => toggleActive(b.dataset.toggle));
    overlay.querySelectorAll("[data-remove]").forEach((b) => b.onclick = () => removeProfile(b.dataset.remove));
  }
  $("btn-acessos").onclick = renderAcessos;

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
    renderAcessos();
  }
  async function blockRequest(email) {
    if (email === me.email) return toast("Você não pode se bloquear.");
    const { error } = await supabase.from("access_requests").update(
      { status: "blocked", decided_by: me.email, decided_at: new Date().toISOString() }).eq("email", email);
    if (error) return toast("Não bloqueou: " + error.message);
    await supabase.from("profiles").update({ active: false }).eq("email", email);
    await audit("acesso.bloquear", "access_requests", email, {});
    toast(`⛔ ${email} bloqueado.`);
    renderAcessos();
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
    renderAcessos();
  }
  async function changeRole(email, role) {
    if (email === me.email) return toast("Você não pode mudar o próprio papel.");
    const { error } = await supabase.from("profiles").update({ role }).eq("email", email);
    if (error) return toast("Não trocou: " + error.message);
    await audit("acesso.papel", "profiles", email, { role });
    toast(`${email} agora é ${role}.`);
    renderAcessos();
  }
  async function toggleActive(email) {
    if (email === me.email) return toast("Você não pode se desativar.");
    const p = profiles.find((x) => x.email === email);
    if (p.active && !confirm(`Desativar ${email}? A pessoa perde o acesso na hora.`)) return;
    const { error } = await supabase.from("profiles").update({ active: !p.active }).eq("email", email);
    if (error) return toast("Não alterou: " + error.message);
    await audit(p.active ? "acesso.desativar" : "acesso.ativar", "profiles", email, {});
    toast(`${email} ${p.active ? "desativado" : "ativado"}.`);
    renderAcessos();
  }
  async function removeProfile(email) {
    if (email === me.email) return toast("Você não pode se remover.");
    if (!confirm(`Remover ${email} da lista de acessos?\nSe a pessoa logar de novo, vira solicitação pendente para você decidir.`)) return;
    const { error } = await supabase.from("profiles").delete().eq("email", email);
    if (error) return toast("Não removeu: " + error.message);
    await supabase.from("access_requests").delete().eq("email", email);
    await audit("acesso.remover", "profiles", email, {});
    toast(`${email} removido.`);
    renderAcessos();
  }

  // ---------- PDF do boletim (bucket privado) ----------
  async function renderPdfUpload() {
    const { data, error } = await supabase.from("bulletin_editions")
      .select("*").order("edition_date", { ascending: false });
    editions = error ? [] : (data || []);
    const fmtDay = (d) => d ? new Date(String(d).slice(0, 10) + "T12:00:00")
      .toLocaleDateString("pt-BR", { day: "2-digit", month: "short", year: "numeric" }) : "—";
    openOverlay(`
      <div class="toolbar"><h1 style="margin:0">📄 PDF do boletim</h1><span class="spacer"></span>
        <button class="btn" id="overlay-back">Voltar ao painel</button></div>
      <p class="muted">O PDF fica no armazenamento privado, atrás do login — só a equipe autorizada abre e baixa, na aba Boletim. Envie ou troque o arquivo de cada edição:</p>
      ${editions.length ? editions.map((e) => `
        <div class="accrow">
          <div class="accinfo"><strong>${fmtDay(e.edition_date)}</strong>
            <div class="muted">${esc(e.title)} · ${e.pdf_path ? "PDF no painel ✅" : "sem PDF ainda"}</div></div>
          <label class="btn ${e.pdf_path ? "" : "primary"}">${e.pdf_path ? "Trocar PDF" : "Enviar PDF"}
            <input type="file" accept="application/pdf" data-pdf-for="${e.id}" hidden>
          </label>
        </div>`).join("")
        : '<p class="muted">Nenhuma edição do boletim no painel ainda.</p>'}`);
    overlay.querySelectorAll("[data-pdf-for]").forEach((input) => {
      input.onchange = async () => {
        const file = input.files && input.files[0];
        const ed = editions.find((e) => e.id === +input.dataset.pdfFor);
        if (!file || !ed) return;
        if (file.type !== "application/pdf") return toast("Envie o arquivo em PDF.");
        const path = `${String(ed.edition_date).slice(0, 10)}.pdf`;
        toast("Enviando o PDF para o armazenamento privado…");
        const { error: upErr } = await supabase.storage.from("boletins")
          .upload(path, file, { upsert: true, contentType: "application/pdf" });
        if (upErr) return toast("Não enviou: " + upErr.message + " (o bucket privado já foi criado? sql/boletins-pdf-storage.sql)");
        const { error: linkErr } = await supabase.from("bulletin_editions")
          .update({ pdf_path: path }).eq("id", ed.id);
        if (linkErr) return toast("PDF enviado, mas não ligou à edição: " + linkErr.message);
        await audit("boletim.pdf", "bulletin_editions", ed.id, { path });
        toast("PDF da edição no painel, atrás do login.");
        if (window.HardPainel) window.HardPainel.refresh();
        renderPdfUpload();
      };
    });
  }
  $("btn-pdf").onclick = renderPdfUpload;
}
