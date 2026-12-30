/* Adaptador de dados do painel EXTERNO (v4.0, 30/12/2026).

   O painel externo é o painel interno transplantado exatamente:
   o bundle compila o App.tsx real (Hoje, Pautas, Agentes, Calendário,
   Estatísticas, Boletim e Agência) da fonte única interna. A única
   troca é esta camada: onde o interno chama as ações do servidor
   (api.*), aqui as mesmas chamadas leem/gravam no Supabase atrás do
   login Google, com os papéis admin/editor/leitor travados por RLS.

   Convenção de dados (a mesma da sincronização interno -> externo):
   as colunas do Supabase guardam o essencial e payload.interno guarda
   a linha interna completa, para nenhum campo se perder na ida/volta. */

type Rec = Record<string, any>;
const rec = (v: unknown): Rec => (v && typeof v === "object" && !Array.isArray(v) ? (v as Rec) : {});
const arr = (v: unknown): Rec[] => (Array.isArray(v) ? v.map(rec) : []);
const str = (v: unknown, fallback = ""): string => (typeof v === "string" ? v : v == null ? fallback : String(v));
const strOrNull = (v: unknown): string | null => (typeof v === "string" && v ? v : null);
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const interno = (row: Rec): Rec => rec(rec(row.payload).interno);
const dateOnly = (v: unknown): string | null => {
  const s = strOrNull(v);
  return s ? s.slice(0, 10) : null;
};

const NETWORK_NAMES: Record<string, string> = {
  instagram: "Instagram", facebook: "Facebook", tiktok: "TikTok",
  youtube: "YouTube", x: "X", linkedin: "LinkedIn", whatsapp: "WhatsApp",
};
const networkName = (v: unknown, fallback = "Instagram"): string => {
  const s = str(v).trim();
  return NETWORK_NAMES[s.toLowerCase()] ?? (s || fallback);
};
const PRIORITIES: Record<string, string> = {
  urgente: "Urgente", alta: "Alta", media: "Média", média: "Média", baixa: "Baixa",
};
const priorityName = (v: unknown): string => PRIORITIES[str(v).trim().toLowerCase()] ?? "Média";
const priorityKey = (v: unknown): string =>
  ({ Urgente: "urgente", Alta: "alta", Média: "media", Baixa: "baixa" } as Record<string, string>)[str(v)] ?? "media";

/* status interno <-> stage do externo */
const STAGE_OF: Record<string, string> = {
  radar: "materiais", aprovacao: "materiais", aprovada: "aprovadas",
  producao: "em_producao", pronta: "pronta", postada: "postada",
  leitura: "postada", standby: "descartada",
};
function statusOf(row: Rec, inn: Rec): string {
  const stage = str(row.stage);
  const inner = str(inn.status);
  switch (stage) {
    case "materiais": return inner === "aprovacao" ? "aprovacao" : "radar";
    case "aprovadas": return "aprovada";
    case "em_producao": return "producao";
    case "pronta": return "pronta";
    case "postada": return inner === "leitura" ? "leitura" : "postada";
    case "descartada":
    case "stand_by": return "standby";
    default: return inner || "radar";
  }
}

const PUB_SLOTS: [string, string][] = [
  ["instagram_feed", "Instagram feed"], ["instagram_story", "Instagram story"],
  ["facebook", "Facebook"], ["tiktok", "TikTok"], ["x", "X"],
  ["youtube_shorts", "YouTube Shorts"],
];
const SLOT_KEY: Record<string, string> = Object.fromEntries(PUB_SLOTS.map(([k, n]) => [n, k]));

function postReading(v: unknown): Rec | null {
  const r = rec(v);
  if (!Object.keys(r).length) return null;
  return {
    views: num(r.views), likes: num(r.likes), comments: num(r.comments),
    shares: num(r.shares), saves: num(r.saves),
    keywordComments: num(r.keywordComments), profileVisits: num(r.profileVisits),
    bioTaps: num(r.bioTaps), newFollowers: num(r.newFollowers),
    note: str(r.note), readAt: strOrNull(r.readAt),
  };
}

function mapPauta(row: Rec): Rec {
  const inn = interno(row);
  const readings = rec(row.readings);
  const innerPost = rec(inn.postReadings);
  const publishedNetworks = rec(row.published_networks);
  const networks = PUB_SLOTS.map(([key, name]) => {
    const slot = rec(publishedNetworks[key]);
    const innerSlot = arr(inn.networks).find((n) => n.name === name);
    return {
      name,
      done: slot.done === true || innerSlot?.done === true,
      url: str(slot.url) || str(innerSlot?.url),
    };
  });
  const result = rec(inn.result);
  return {
    id: num(row.id) ?? num(inn.id) ?? 0,
    title: str(row.title, str(inn.title)),
    objective: str(inn.objective),
    audience: str(inn.audience),
    origin: str(row.origin, str(inn.origin, "Planejamento")),
    network: networkName(row.network ?? inn.network),
    format: str(row.format, str(inn.format, "Reel")),
    cta: str(row.cta, str(inn.cta)),
    delivery: str(inn.delivery),
    status: statusOf(row, inn),
    dueDate: dateOnly(row.planned_date) ?? dateOnly(inn.dueDate) ?? dateOnly(row.deadline),
    owner: str(inn.owner),
    nextStep: str(row.next_step, str(inn.nextStep)),
    verification: str(inn.verification, "Sem número"),
    sourcePrimary: str(inn.sourcePrimary),
    sourceSecondary: str(inn.sourceSecondary),
    linkUrl: str(row.link, str(inn.linkUrl)),
    blockedReason: str(inn.blockedReason),
    checklist: Array.isArray(inn.checklist) ? inn.checklist : [],
    priority: priorityName(row.priority ?? inn.priority),
    mainObjective: str(inn.mainObjective),
    effort: str(inn.effort),
    publishedAt: strOrNull(row.published_at) ?? strOrNull(inn.publishedAt),
    placement: str(inn.placement),
    networks,
    postReadings: {
      h24: postReading(readings["24h"]) ?? postReading(innerPost.h24),
      h72: postReading(readings["72h"]) ?? postReading(innerPost.h72),
      d7: postReading(readings["7d"]) ?? postReading(innerPost.d7),
    },
    diagnosis: str(row.diagnosis, str(inn.diagnosis)),
    files: Array.isArray(inn.files) ? inn.files : [],
    result: {
      views: num(result.views), likes: num(result.likes), comments: num(result.comments),
      shares: num(result.shares), saves: num(result.saves),
      keywordComments: num(result.keywordComments),
      profileVisits: num(result.profileVisits), bioTaps: num(result.bioTaps),
      verdict: str(result.verdict),
    },
    createdAt: str(row.created_at, str(inn.createdAt)),
    updatedAt: str(row.updated_at, str(inn.updatedAt)),
    discardedAt: strOrNull(inn.discardedAt),
  };
}

function mapReading(row: Rec): Rec {
  const inn = interno(row);
  const periodEnd = dateOnly(row.period_end) ?? dateOnly(inn.periodEnd);
  return {
    id: num(row.id) ?? num(inn.id) ?? 0,
    network: networkName(row.network ?? inn.network),
    periodLabel: str(inn.periodLabel, periodEnd ?? ""),
    periodStart: dateOnly(row.period_start) ?? dateOnly(inn.periodStart),
    periodEnd,
    readDate: str(inn.readDate, periodEnd ?? ""),
    followers: num(row.followers) ?? num(inn.followers),
    netFollowers: num(row.net_followers) ?? num(inn.netFollowers),
    viewers: num(row.viewers) ?? num(inn.viewers),
    views: num(row.views) ?? num(inn.views),
    interactions: num(row.interactions) ?? num(inn.interactions),
    likes: num(row.likes) ?? num(inn.likes),
    comments: num(row.comments) ?? num(inn.comments),
    shares: num(row.shares) ?? num(inn.shares),
    saves: num(row.saves) ?? num(inn.saves),
    profileVisits: num(row.profile_visits) ?? num(inn.profileVisits),
    bioTaps: num(row.bio_link_taps) ?? num(inn.bioTaps),
    contentCount: num(inn.contentCount),
    complete: typeof inn.complete === "boolean" ? inn.complete : row.partial !== true,
    note: str(inn.note, str(row.source)),
  };
}

/* ---------- sessão / cliente ---------- */
type Ctx = { supabase: any; me: { email: string; name: string; role: string } };
let ctx: Ctx | null = null;
export function setExternoCtx(c: Ctx) { ctx = c; }
const sb = () => {
  if (!ctx?.supabase) throw new Error("Sessão do painel externo não carregou. Recarregue a página.");
  return ctx.supabase;
};
const guardWrite = () => {
  if (ctx?.me?.role === "leitor") throw new Error("Seu acesso é de leitor: dá para ver tudo, mas não alterar.");
};
async function audit(action: string, entity: string, entityId: unknown, detail: Rec = {}) {
  try {
    await sb().from("audit_log").insert({
      actor_email: ctx?.me?.email ?? "", action, entity,
      entity_id: String(entityId ?? ""), detail,
    });
  } catch { /* auditoria nunca trava a ação */ }
}
const fail = (error: any, what: string): never => {
  throw new Error(`${what}: ${error?.message || error}`);
};

/* ctx cru para o motor do conselho (js/agentes-motor.js lê as linhas
   do Supabase no formato do externo). */
let motorCtx: Rec = {};

async function selectAll(table: string, order?: [string, boolean], limit?: number): Promise<Rec[]> {
  let q = sb().from(table).select("*");
  if (order) q = q.order(order[0], { ascending: order[1], nullsFirst: false });
  if (limit) q = q.limit(limit);
  const { data, error } = await q;
  if (error) fail(error, `Não consegui ler ${table}`);
  return data || [];
}
/* Tabela nova ainda não criada (SQL da v4.0 pendente): lê vazio sem
   derrubar o painel; a escrita avisa o passo que falta. */
async function selectOptional(table: string, order?: [string, boolean], limit?: number): Promise<Rec[]> {
  try { return await selectAll(table, order, limit); } catch { return []; }
}
const SQL_V4 = "sql/v4-virais-conselho.sql";
const SQL_V41 = "sql/v4.1-concorrentes.sql";
const missingTable = (error: any) =>
  /does not exist|not find the table|schema cache/i.test(String(error?.message || ""));


/* Dedupe viral/concorrente igual ao interno (correção 30/12/2026):
   link normalizado OU perfil+data+núcleo do título (sufixo ignorado). */
function normalizeLink(raw: unknown): string {
  const trimmed = str(raw).trim();
  if (!trimmed) return "";
  try {
    const url = new URL(trimmed);
    const drop = /^(utm_|igsh|_t$|_r$|si$|feature$|fbclid$|gclid$|ref$|source$)/i;
    const params: [string, string][] = [];
    url.searchParams.forEach((value, key) => { params.push([key, value]); });
    const kept = params.filter(([k]) => !drop.test(k)).sort(([a], [b]) => a.localeCompare(b));
    const query = kept.length > 0 ? `?${new URLSearchParams(kept).toString()}` : "";
    return `${url.hostname.replace(/^www\./, "").toLowerCase()}${url.pathname.replace(/\/+$/, "")}${query}`;
  } catch { return trimmed.toLowerCase().replace(/\/+$/, ""); }
}
const normalizeProfile = (raw: unknown): string =>
  str(raw).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/^@/, "").replace(/[^a-z0-9]/g, "");
function titleCore(raw: unknown): string {
  const head = str(raw).split(/\s+[—–|]\s+|\s+-\s+|\(/)[0] ?? "";
  return head.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
    .replace(/[\d.,]+\s*(mil|k|mi|m)?\s*(views|visualizacoes|visualizações)?\s*$/g, "")
    .replace(/[^a-z0-9]+/g, " ").trim();
}
function sameTitleCore(a: unknown, b: unknown): boolean {
  const ca = titleCore(a), cb = titleCore(b);
  if (!ca || !cb) return false;
  if (ca === cb || ca.includes(cb) || cb.includes(ca)) return true;
  const ta = new Set(ca.split(" ").filter((w) => w.length > 2));
  const tb = new Set(cb.split(" ").filter((w) => w.length > 2));
  if (!ta.size || !tb.size) return false;
  return [...ta].filter((w) => tb.has(w)).length / Math.min(ta.size, tb.size) >= 0.8;
}

/* ---------- leitura ---------- */
async function getDashboard(): Promise<Rec> {
  const [pautas, editions, items, readings, stories, calendar, refresh, virals, council, competitors] =
    await Promise.all([
      selectAll("pautas", ["created_at", true]),
      selectAll("bulletin_editions", ["edition_date", false]),
      selectAll("bulletin_items", ["created_at", true]),
      selectAll("readings", ["period_end", false]),
      selectAll("stories", ["posted_at", true]),
      selectAll("calendar_contents", ["published_at", true]),
      selectOptional("refresh_log", ["created_at", false], 8),
      selectOptional("viral_posts", ["post_date", false], 60),
      selectOptional("council_history", ["created_at", false], 60),
      selectOptional("competitor_posts", ["post_date", false], 80),
    ]);
  motorCtx = {
    pautas, readings, bulletinEditions: editions, bulletinItems: items,
    stories, calendarContents: calendar, role: ctx?.me?.role,
  };
  const editionDateById = new Map(editions.map((e) => [num(e.id), dateOnly(e.edition_date)]));
  /* PDF do boletim: URL assinada temporária do bucket privado — a
     exibição e o download leem exatamente o mesmo arquivo. */
  const bulletinEditions = await Promise.all(editions.map(async (e) => {
    const inn = interno(e);
    let url = "";
    if (e.pdf_path) {
      try {
        const { data } = await sb().storage.from("boletins").createSignedUrl(e.pdf_path, 3600);
        url = data?.signedUrl || "";
      } catch { url = ""; }
    }
    return {
      id: num(e.id) ?? 0,
      editionDate: dateOnly(e.edition_date) ?? "",
      title: str(e.title),
      fileName: str(inn.fileName, `boletim-hard-${dateOnly(e.edition_date) ?? ""}.pdf`),
      sizeBytes: num(inn.sizeBytes) ?? 0,
      url,
    };
  }));
  const refreshLog = refresh.length
    ? refresh.map((r) => {
        const inn = interno(r);
        return {
          id: num(r.id) ?? 0,
          ranAt: str(inn.ranAt, str(r.created_at)),
          windowLabel: str(inn.windowLabel),
          status: str(inn.status, str(r.status, "concluído")),
          detail: str(inn.detail, str(r.detail)),
        };
      })
    : [{ id: 0, ranAt: new Date(Date.now() - 16 * 60 * 1000).toISOString(), windowLabel: "", status: "concluído", detail: "" }];
  return {
    pautas: pautas.map(mapPauta),
    readings: readings.map(mapReading)
      .sort((a, b) => str(b.readDate).localeCompare(str(a.readDate)) || (num(b.id) ?? 0) - (num(a.id) ?? 0)),
    bulletin: items.map((row) => {
      const inn = interno(row);
      const status = str(inn.status, "novo");
      return {
        id: num(row.id) ?? num(inn.id) ?? 0,
        editionDate: dateOnly(inn.editionDate) ?? editionDateById.get(num(row.edition_id)) ?? "",
        title: str(row.title, str(inn.title)),
        kind: str(inn.kind, str(row.kind, "Destaque")),
        detail: str(row.detail, str(inn.detail)),
        hardReading: str(inn.hardReading),
        deadline: dateOnly(inn.deadline),
        linkUrl: str(inn.linkUrl),
        status: ["novo", "pauta", "descartado", "standby"].includes(status) ? status : "novo",
        pautaId: num(row.pauta_id) ?? num(inn.pautaId),
        discardedAt: strOrNull(inn.discardedAt),
      };
    }).sort((a, b) => b.editionDate.localeCompare(a.editionDate) || a.id - b.id),
    stories: stories.map((row) => {
      const inn = interno(row);
      return {
        id: num(row.id) ?? num(inn.id) ?? 0,
        date: str(inn.date, dateOnly(row.posted_at) ?? ""),
        title: str(row.title, str(inn.title)),
        kind: str(inn.kind, "Bastidor"),
        status: str(inn.status, "postado"),
        owner: str(inn.owner),
        note: str(inn.note),
        linkUrl: str(row.link, str(inn.linkUrl)),
      };
    }),
    refreshLog,
    calendarContents: calendar.map((row) => {
      const inn = interno(row);
      return {
        id: num(row.id) ?? num(inn.id) ?? 0,
        externalId: str(inn.externalId, `externo-${num(row.id) ?? 0}`),
        title: str(row.title, str(inn.title)),
        format: str(row.format, str(inn.format, "Reel")),
        network: networkName(row.network ?? inn.network),
        date: str(inn.date, dateOnly(row.published_at) ?? ""),
        publishedAt: str(row.published_at, str(inn.publishedAt)),
        url: str(row.link, str(inn.url)),
        views: num(row.views) ?? num(inn.views),
        likes: num(row.likes) ?? num(inn.likes),
        comments: num(row.comments) ?? num(inn.comments),
      };
    }),
    bulletinEditions,
    councilHistory: council.map((row) => ({
      id: num(row.id) ?? 0,
      pautaId: num(row.pauta_id),
      pautaTitle: str(row.pauta_title),
      question: str(row.question),
      agents: Array.isArray(row.agents) ? row.agents : [],
      synthesis: rec(row.synthesis),
      createdAt: str(row.created_at),
    })),
    viralPosts: virals.map((row) => ({
      id: num(row.id) ?? 0,
      network: str(row.network, "Instagram"),
      author: str(row.author),
      title: str(row.title),
      mechanism: str(row.mechanism),
      reading: str(row.reading),
      hardHook: str(row.hard_hook),
      views: num(row.views),
      format: str(row.format),
      category: str(row.category),
      linkUrl: str(row.link_url),
      postDate: dateOnly(row.post_date) ?? "",
      readDate: dateOnly(row.read_date) ?? "",
      source: str(row.source),
      status: ["novo", "pauta", "descartado"].includes(str(row.status)) ? str(row.status) : "novo",
      pautaId: num(row.pauta_id),
    })),
    competitorPosts: competitors.map((row) => ({
      id: num(row.id) ?? 0,
      competitor: str(row.competitor),
      accountKind: ["empresa", "fundador", "collab"].includes(str(row.account_kind)) ? str(row.account_kind) : "empresa",
      handle: str(row.handle),
      network: str(row.network, "Instagram"),
      format: str(row.format),
      title: str(row.title),
      views: num(row.views), likes: num(row.likes), comments: num(row.comments),
      shares: num(row.shares), saves: num(row.saves),
      linkUrl: str(row.link_url),
      postDate: dateOnly(row.post_date) ?? "",
      readDate: dateOnly(row.read_date) ?? "",
      source: str(row.source),
      status: str(row.status) === "descartado" ? "descartado" : "novo",
    })),
  };
}

/* ---------- pautas: escrita ---------- */
function pautaRow(input: Rec, prevInn: Rec = {}): Rec {
  const status = str(input.status, "radar");
  const discardedAt = status === "standby"
    ? strOrNull(prevInn.discardedAt) ?? new Date().toISOString()
    : null;
  const publishedNetworks: Rec = {};
  for (const n of arr(input.networks)) {
    const key = SLOT_KEY[str(n.name)];
    if (key) publishedNetworks[key] = { done: n.done === true, url: str(n.url) };
  }
  const pr = rec(input.postReadings);
  const readings: Rec = {};
  if (pr.h24) readings["24h"] = pr.h24;
  if (pr.h72) readings["72h"] = pr.h72;
  if (pr.d7) readings["7d"] = pr.d7;
  return {
    title: str(input.title),
    stage: STAGE_OF[status] ?? "materiais",
    origin: str(input.origin, "Planejamento"),
    priority: priorityKey(input.priority),
    objective: str(input.objective),
    format: str(input.format, "Reel"),
    network: str(input.network, "Instagram").toLowerCase(),
    cta: str(input.cta),
    link: str(input.linkUrl) || null,
    next_step: str(input.nextStep),
    verification: str(input.verification),
    planned_date: dateOnly(input.dueDate),
    published_at: strOrNull(input.publishedAt),
    published_networks: publishedNetworks,
    readings,
    diagnosis: str(input.diagnosis),
    payload: { interno: { ...input, discardedAt } },
    updated_by: ctx?.me?.email ?? null,
  };
}
async function fetchPauta(id: number): Promise<Rec> {
  const { data, error } = await sb().from("pautas").select("*").eq("id", id).maybeSingle();
  if (error) fail(error, "Não consegui ler a pauta");
  if (!data) throw new Error("Pauta não encontrada.");
  return data;
}
/* Snapshot congelado: janela já registrada nunca é sobrescrita. */
function freezePostReadings(prevInn: Rec, input: Rec): Rec {
  const prev = rec(prevInn.postReadings);
  const next = rec(input.postReadings);
  return { ...input, postReadings: { h24: prev.h24 ?? next.h24 ?? null, h72: prev.h72 ?? next.h72 ?? null, d7: prev.d7 ?? next.d7 ?? null } };
}

async function createPauta(input: Rec) {
  guardWrite();
  const row = { ...pautaRow(input), created_by: ctx?.me?.email ?? null };
  const { data, error } = await sb().from("pautas").insert(row).select("id").single();
  if (error) fail(error, "Não criou a pauta");
  await audit("pauta.create", "pautas", data.id, { title: row.title });
  return { id: data.id };
}
async function updatePauta(input: Rec) {
  guardWrite();
  const { id, ...rest } = input;
  const current = await fetchPauta(id);
  const prevInn = interno(current);
  const row = pautaRow(freezePostReadings(prevInn, rest), prevInn);
  const { error } = await sb().from("pautas").update(row).eq("id", id);
  if (error) fail(error, "Não salvou a pauta");
  await audit("pauta.edit", "pautas", id, { title: row.title, stage: row.stage });
  return { ok: true };
}
async function movePauta({ id, status }: Rec) {
  guardWrite();
  const current = await fetchPauta(id);
  const inn = { ...interno(current), status };
  inn.discardedAt = status === "standby" ? new Date().toISOString() : null;
  const { error } = await sb().from("pautas")
    .update({ stage: STAGE_OF[status] ?? "materiais", payload: { ...rec(current.payload), interno: inn }, updated_by: ctx?.me?.email ?? null })
    .eq("id", id);
  if (error) fail(error, "Não moveu a pauta");
  if (status === "radar") {
    /* Reabrir descartada reabre o item do boletim ligado. */
    const { data: linked } = await sb().from("bulletin_items").select("*").eq("pauta_id", id);
    for (const item of linked || []) {
      const iInn = interno(item);
      if (iInn.status === "descartado") {
        await sb().from("bulletin_items")
          .update({ payload: { ...rec(item.payload), interno: { ...iInn, status: "pauta", discardedAt: null } } })
          .eq("id", item.id);
      }
    }
  }
  await audit("pauta.move", "pautas", id, { status });
  return { ok: true };
}
async function schedulePauta({ id, dueDate }: Rec) {
  guardWrite();
  const current = await fetchPauta(id);
  const inn = { ...interno(current), dueDate };
  const { error } = await sb().from("pautas")
    .update({ planned_date: dueDate, payload: { ...rec(current.payload), interno: inn } }).eq("id", id);
  if (error) fail(error, "Não agendou a pauta");
  return { ok: true };
}
async function deletePauta({ id }: Rec) {
  guardWrite();
  const current = await fetchPauta(id);
  const { data: linked } = await sb().from("bulletin_items").select("id")
    .or(`pauta_id.eq.${id},title.eq.${JSON.stringify(str(current.title))}`);
  const origin = str(current.origin).toLowerCase();
  const fromOpportunity = (linked || []).length > 0
    || origin.startsWith("boletim") || origin.startsWith("notícia") || origin.startsWith("noticia")
    || origin.includes("tier") || origin.includes("concorrente")
    || origin.includes("referência") || origin.includes("referencia")
    || origin.includes("viral");
  if (!fromOpportunity && ctx?.me?.role === "admin") {
    const { error } = await sb().from("pautas").delete().eq("id", id);
    if (!error) {
      await audit("pauta.delete", "pautas", id, { title: current.title });
      return { ok: true, discarded: false };
    }
  }
  /* Veio de oportunidade (ou editor sem delete físico): registra o
     descarte para a rotina não reimportar nem reoferecer. */
  const inn = { ...interno(current), status: "standby", discardedAt: new Date().toISOString(), nextStep: "Excluída do fluxo. Não reoferecer sem pedido novo." };
  const { error } = await sb().from("pautas")
    .update({ stage: "descartada", next_step: inn.nextStep, payload: { ...rec(current.payload), interno: inn } })
    .eq("id", id);
  if (error) fail(error, "Não excluiu a pauta");
  const { data: items } = await sb().from("bulletin_items").select("*").eq("pauta_id", id);
  for (const item of items || []) {
    const iInn = interno(item);
    await sb().from("bulletin_items")
      .update({ payload: { ...rec(item.payload), interno: { ...iInn, status: "descartado", discardedAt: new Date().toISOString() } } })
      .eq("id", item.id);
  }
  await audit("pauta.discard", "pautas", id, { title: current.title });
  return { ok: true, discarded: true };
}
async function recordPostSnapshot({ id, window, reading }: Rec) {
  guardWrite();
  const current = await fetchPauta(id);
  const inn = interno(current);
  const prev = rec(inn.postReadings);
  if (prev[window]) return { ok: false, frozen: true };
  const merged = { ...prev, [window]: { ...reading, readAt: reading.readAt ?? new Date().toISOString() } };
  const latest = merged.d7 ?? merged.h72 ?? merged.h24;
  const prevResult = rec(inn.result);
  const result = latest ? {
    ...prevResult,
    views: latest.views ?? prevResult.views ?? null, likes: latest.likes ?? prevResult.likes ?? null,
    comments: latest.comments ?? prevResult.comments ?? null, shares: latest.shares ?? prevResult.shares ?? null,
    saves: latest.saves ?? prevResult.saves ?? null, keywordComments: latest.keywordComments ?? prevResult.keywordComments ?? null,
    profileVisits: latest.profileVisits ?? prevResult.profileVisits ?? null, bioTaps: latest.bioTaps ?? prevResult.bioTaps ?? null,
  } : prevResult;
  const input = { ...mapPauta(current), postReadings: merged, result };
  const { error } = await sb().from("pautas").update(pautaRow(input, inn)).eq("id", id);
  if (error) fail(error, "Não registrou a leitura");
  await audit("pauta.snapshot", "pautas", id, { window });
  return { ok: true, frozen: false };
}

/* ---------- virais ---------- */
function viralRow(a: Rec): Rec {
  return {
    network: str(a.network, "Instagram"), author: str(a.author), title: str(a.title),
    mechanism: str(a.mechanism), reading: str(a.reading), hard_hook: str(a.hardHook),
    views: num(a.views), format: str(a.format), category: str(a.category),
    link_url: str(a.linkUrl), post_date: a.postDate, read_date: a.readDate, source: str(a.source),
  };
}
async function createViralPost(a: Rec) {
  guardWrite();
  const { data: rows, error: readErr } = await sb().from("viral_posts").select("*").limit(200);
  if (readErr && missingTable(readErr)) throw new Error(`O box Viralizou ontem ainda não tem tabela no externo — o admin precisa rodar ${SQL_V4} uma vez no Supabase.`);
  const link = normalizeLink(a.linkUrl);
  const profile = normalizeProfile(a.author);
  const existing = (rows || []).find((row: Rec) => {
    if (link && normalizeLink(row.link_url) === link) return true;
    if (dateOnly(row.post_date) !== a.postDate || !sameTitleCore(row.title, a.title)) return false;
    const rp = normalizeProfile(row.author);
    return !profile || !rp || profile === rp;
  });
  if (existing) {
    if (existing.status !== "descartado") {
      const row = viralRow(a);
      row.views = num(a.views) ?? existing.views;
      row.hard_hook = str(a.hardHook) || existing.hard_hook;
      await sb().from("viral_posts").update(row).eq("id", existing.id);
    }
    return { id: existing.id, created: false };
  }
  const { data, error } = await sb().from("viral_posts").insert(viralRow(a)).select("id").single();
  if (error) fail(error, "Não registrou o viral");
  return { id: data.id, created: true };
}
async function viralToPauta({ id }: Rec) {
  guardWrite();
  const { data: viral, error } = await sb().from("viral_posts").select("*").eq("id", id).maybeSingle();
  if (error) fail(error, "Não consegui ler o viral");
  if (!viral) throw new Error("Postagem viral não encontrada.");
  if (viral.pauta_id) return { pautaId: viral.pauta_id };
  const title = (viral.hard_hook ? `Hype: ${viral.title}` : `Inspiração: ${viral.title}`).slice(0, 180);
  const { data: dupe } = await sb().from("pautas").select("id,stage").eq("title", title).maybeSingle();
  if (dupe?.stage === "descartada") throw new Error("Essa ideia já foi descartada antes — não é reoferecida sem pedido novo.");
  let pautaId = dupe?.id;
  if (!dupe) {
    const created = await createPauta({
      title,
      objective: [viral.hard_hook || "Sem link direto com a Hard por enquanto: guardar como inspiração de formato/mecanismo.",
        viral.mechanism ? `Mecanismo do hype (${viral.network}${viral.author ? `, ${viral.author}` : ""}): ${viral.mechanism}` : ""].filter(Boolean).join(" "),
      origin: viral.hard_hook ? "Viral / hype" : "Viral / inspiração",
      network: str(viral.network).split("/")[0]?.trim() || "Instagram",
      format: viral.format || "Reel", status: "radar",
      nextStep: "Hard decide: aprovar ou descartar. Copiar o mecanismo, nunca baixar/repostar o vídeo de outro criador. Sem roteiro antes da escolha.",
      verification: "Aguardando fonte",
      sourcePrimary: [viral.reading, viral.source].filter(Boolean).join(" · "),
      linkUrl: viral.link_url || "",
    });
    pautaId = created.id;
  }
  await sb().from("viral_posts").update({ status: "pauta", pauta_id: pautaId }).eq("id", id);
  return { pautaId };
}
async function dismissViralPost({ id }: Rec) {
  guardWrite();
  const { error } = await sb().from("viral_posts").update({ status: "descartado" }).eq("id", id);
  if (error) fail(error, "Não descartou o viral");
  return { ok: true };
}


/* ---------- concorrentes hoje ---------- */
function competitorRow(a: Rec): Rec {
  return {
    competitor: str(a.competitor),
    account_kind: ["empresa", "fundador", "collab"].includes(str(a.accountKind)) ? str(a.accountKind) : "empresa",
    handle: str(a.handle), network: str(a.network, "Instagram"), format: str(a.format),
    title: str(a.title), views: num(a.views), likes: num(a.likes), comments: num(a.comments),
    shares: num(a.shares), saves: num(a.saves), link_url: str(a.linkUrl),
    post_date: a.postDate, read_date: a.readDate, source: str(a.source),
  };
}
async function createCompetitorPost(a: Rec) {
  guardWrite();
  const { data: rows, error: readErr } = await sb().from("competitor_posts").select("*").limit(300);
  if (readErr && missingTable(readErr)) throw new Error(`O box Concorrentes hoje ainda não tem tabela no externo — o admin precisa rodar ${SQL_V41} uma vez no Supabase.`);
  if (readErr) fail(readErr, "Não consegui ler os concorrentes");
  const link = normalizeLink(a.linkUrl);
  const profile = normalizeProfile(a.handle);
  const existing = (rows || []).find((row: Rec) => {
    if (link && normalizeLink(row.link_url) === link) return true;
    if (dateOnly(row.post_date) !== a.postDate || !sameTitleCore(row.title, a.title)) return false;
    if (normalizeProfile(row.competitor) !== normalizeProfile(a.competitor)) return false;
    const rp = normalizeProfile(row.handle);
    return !profile || !rp || profile === rp;
  });
  if (existing) {
    if (existing.status !== "descartado") {
      const row = competitorRow(a);
      row.title = existing.title;
      row.link_url = str(a.linkUrl) || existing.link_url;
      for (const k of ["views", "likes", "comments", "shares", "saves"]) row[k] = num(a[k]) ?? existing[k];
      const { error } = await sb().from("competitor_posts").update(row).eq("id", existing.id);
      if (error) fail(error, "Não atualizou o post do concorrente");
    }
    return { id: existing.id, created: false };
  }
  const { data, error } = await sb().from("competitor_posts").insert(competitorRow(a)).select("id").single();
  if (error) fail(error, "Não registrou o post do concorrente");
  return { id: data.id, created: true };
}
async function dismissCompetitorPost({ id }: Rec) {
  guardWrite();
  const { error } = await sb().from("competitor_posts").update({ status: "descartado" }).eq("id", id);
  if (error) fail(error, "Não descartou o post do concorrente");
  return { ok: true };
}

/* ---------- leituras / boletim ---------- */
async function createReading(a: Rec) {
  guardWrite();
  if (a.network === "LinkedIn" || a.network === "WhatsApp") throw new Error("LinkedIn e WhatsApp não são redes acompanhadas do painel.");
  const row: Rec = {
    network: str(a.network).toLowerCase(),
    period_start: dateOnly(a.periodStart), period_end: dateOnly(a.periodEnd),
    partial: a.complete === false,
    followers: num(a.followers), net_followers: num(a.netFollowers),
    viewers: num(a.viewers), views: num(a.views), interactions: num(a.interactions),
    likes: num(a.likes), comments: num(a.comments), shares: num(a.shares),
    saves: num(a.saves), profile_visits: num(a.profileVisits), bio_link_taps: num(a.bioTaps),
    source: str(a.note),
    payload: { interno: a },
  };
  if (a.periodStart && a.periodEnd) {
    const { data: existing } = await sb().from("readings").select("id")
      .eq("network", row.network).eq("period_start", a.periodStart).eq("period_end", a.periodEnd).maybeSingle();
    if (existing) {
      const { error } = await sb().from("readings").update(row).eq("id", existing.id);
      if (error) fail(error, "Não salvou a leitura (leituras só o admin grava pela tela)");
      return { id: existing.id };
    }
  }
  const { data, error } = await sb().from("readings").insert(row).select("id").single();
  if (error) fail(error, "Não registrou a leitura (leituras só o admin grava pela tela)");
  return { id: data.id };
}
async function deleteReading({ id }: Rec) {
  guardWrite();
  const { error } = await sb().from("readings").delete().eq("id", id);
  if (error) fail(error, "Não removeu a leitura (só o admin remove pela tela)");
  return { ok: true };
}
async function bulletinToPauta({ id }: Rec) {
  guardWrite();
  const { data: item, error } = await sb().from("bulletin_items").select("*").eq("id", id).maybeSingle();
  if (error) fail(error, "Não consegui ler o item do boletim");
  if (!item) throw new Error("Item do boletim não encontrado.");
  const inn = interno(item);
  if (item.pauta_id) {
    const linked = await sb().from("pautas").select("id,stage").eq("id", item.pauta_id).maybeSingle();
    if (linked.data) {
      if (linked.data.stage === "descartada") {
        await movePauta({ id: linked.data.id, status: "radar" });
      }
      return { pautaId: linked.data.id };
    }
  }
  const editionDate = dateOnly(inn.editionDate) ?? "";
  const created = await createPauta({
    title: item.title,
    objective: str(inn.hardReading, str(item.detail)),
    origin: `Boletim ${editionDate}`,
    network: "Instagram", format: "Reel", status: "radar",
    dueDate: dateOnly(inn.deadline),
    nextStep: "Hard decide: aprovar ou descartar. Sem roteiro antes da escolha.",
    verification: "Aguardando fonte", linkUrl: str(inn.linkUrl),
  });
  await sb().from("bulletin_items")
    .update({ pauta_id: created.id, payload: { ...rec(item.payload), interno: { ...inn, status: "pauta", discardedAt: null } } })
    .eq("id", id);
  return { pautaId: created.id };
}

/* ---------- conselho ---------- */
async function consultAgents({ pautaId, question }: Rec) {
  const motor = (window as any).HardAgentesMotor;
  if (!motor) throw new Error("Motor do conselho não carregou. Recarregue a página.");
  const res = motor.analisar(motorCtx, pautaId, question);
  const stance = (p: string) => (p === "a favor" ? "favor" : p === "contra" ? "contra" : "ajustar");
  const agents = res.agentes.map((a: Rec) => ({
    name: a.cargo, stance: stance(a.posicao),
    recommendation: a.recomendacao, risk: a.risco, evidence: (a.evidencias || []).join(" · "),
  }));
  const synthesis = {
    decision: res.sintese.resumo, nextStep: res.sintese.proximoPasso,
    disagreements: res.sintese.divergenciaTexto,
  };
  const focus = pautaId ? arr(motorCtx.pautas).find((p) => p.id === pautaId) : undefined;
  const pautaTitle = focus ? str(focus.title) : "Planejamento geral";
  let historyEntry: Rec = {
    id: 0, pautaId: pautaId ?? null, pautaTitle, question,
    agents, synthesis, createdAt: new Date().toISOString(),
  };
  try {
    const { data, error } = await sb().from("council_history")
      .insert({ pauta_id: pautaId ?? null, pauta_title: pautaTitle, question, agents, synthesis })
      .select("id,created_at").single();
    if (!error && data) historyEntry = { ...historyEntry, id: data.id, createdAt: data.created_at };
  } catch { /* sem tabela ainda: consulta vale, histórico não grava */ }
  return { agents, synthesis, historyEntry };
}
async function deleteCouncilHistory({ id }: Rec) {
  guardWrite();
  const { error } = await sb().from("council_history").delete().eq("id", id);
  if (error && !missingTable(error)) fail(error, "Não removeu a consulta");
  return { ok: true };
}

/* ---------- ações sem equivalente externo ---------- */
async function refreshPanel() {
  return { detail: "Dados recarregados do painel externo." };
}
async function startCreativeChat() {
  throw new Error("A conversa do criativo abre pelo Muse no painel interno — aqui a pauta aprovada fica salva para a equipe.");
}

export const api = {
  getDashboard, createPauta, updatePauta, movePauta, schedulePauta, deletePauta,
  recordPostSnapshot, createViralPost, viralToPauta, dismissViralPost,
  createCompetitorPost, dismissCompetitorPost,
  createReading, deleteReading, bulletinToPauta,
  consultAgents, deleteCouncilHistory, refreshPanel, startCreativeChat,
};
export type ApiResponse<T, K extends keyof T> = Awaited<ReturnType<T[K]>>;
