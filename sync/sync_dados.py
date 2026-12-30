#!/usr/bin/env python3
"""Sincroniza DADOS do painel interno -> Supabase (painel externo).

Regra de Hard (30/12/2026): atualização de dados acontece nos dois
painéis automaticamente; só atualização estrutural depende de aprovação.

Uso: python3 sync_dados.py <snapshot.json> [--source boletim_9h|varredura_13h|varredura_15h|refresh_30min|manual] [--dry-run]
Snapshot no formato do seed: {pautas, bulletin_editions, bulletin_items,
readings, stories, calendar_contents} (campos como no seed-dados.json).

- Dedupe: pautas por source_ref (fallback interno:<id>), edições por
  edition_date, itens por edição+kind+rank+título, leituras por
  rede+período, stories/calendário por data+título.
- Nunca apaga nem sobrescreve decisão da equipe no externo: pauta já
  existente só recebe campos de dado (leituras, diagnóstico, publicação,
  prazos); stage/título/prioridade existentes ficam.
- Chave secreta só via cofre (custom.supabase-painel-hard); nunca em
  arquivo, argumento ou log.
"""
import argparse, json, sys, urllib.parse, urllib.request
sys.path.insert(0, "/opt/muse/skills/custom-connector-setup/bin")
from dynamic_credentials import add_surrogate_to_request, read_json_response

BASE = "https://yquakkygxedcjymjihkb.supabase.co/rest/v1"
HOST = "yquakkygxedcjymjihkb.supabase.co"
# publishable key é pública por desenho (identifica o projeto; RLS protege)
import re, pathlib
_cfg = pathlib.Path(__file__).resolve().parent.parent / "js" / "config.js"
PUBLISHABLE = re.search(r'sb_publishable_[A-Za-z0-9_-]+', _cfg.read_text()).group(0)

class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *a):
        raise RuntimeError("redirect refused")

def call(method, path, body=None, prefer=None):
    req = urllib.request.Request(BASE + path, method=method,
        data=json.dumps(body).encode() if body is not None else None,
        # chave secreta vai no header apikey via cofre (placement
        # custom_header:apikey); publishable aqui conflitaria e o
        # Authorization Bearer com sb_secret_ retorna 401 (não é JWT)
        headers={"Content-Type": "application/json",
                 **({"Prefer": prefer} if prefer else {})})
    add_surrogate_to_request(req, "custom.supabase-painel-hard", allowed_hosts=[HOST])
    with urllib.request.build_opener(NoRedirect()).open(req, timeout=60) as r:
        txt = r.read().decode()
        return json.loads(txt) if txt else []

def q(v): return urllib.parse.quote(str(v), safe="")

def main():
    ap = argparse.ArgumentParser(); ap.add_argument("snapshot")
    ap.add_argument("--source", default="manual"); ap.add_argument("--dry-run", action="store_true")
    a = ap.parse_args()
    snap = json.load(open(a.snapshot))
    stats = {}
    def bump(k): stats[k] = stats.get(k, 0) + 1

    # pautas
    for p in snap.get("pautas", []):
        ref = p.get("source_ref") or (f"interno:{p['id']}" if p.get("id") else None)
        if not ref: bump("pautas_sem_ref"); continue
        row = {k: p.get(k) for k in ("title","stage","origin","priority","objective","format",
               "network","cta","link","next_step","notes","verification","deadline",
               "planned_date","published_at","published_networks","readings","diagnosis","payload")
               if p.get(k) is not None}
        row["source_ref"] = ref
        if a.dry_run: bump("pautas_dry"); continue
        existing = call("GET", f"/pautas?source_ref=eq.{q(ref)}&select=id,stage")
        if existing:
            upd = {k: row[k] for k in ("readings","diagnosis","published_at","published_networks","deadline","planned_date") if k in row}
            if upd: call("PATCH", f"/pautas?id=eq.{existing[0]['id']}", upd); bump("pautas_atualizadas")
            else: bump("pautas_iguais")
        else:
            call("POST", "/pautas", row, "return=minimal"); bump("pautas_novas")

    # edições + itens
    edition_ids = {}
    for e in snap.get("bulletin_editions", []):
        row = {k: e.get(k) for k in ("edition_date","title","pages","summary","payload") if e.get(k) is not None}
        if a.dry_run: bump("edicoes_dry"); continue
        got = call("POST", "/bulletin_editions?on_conflict=edition_date", row,
                   "resolution=merge-duplicates,return=representation")
        edition_ids[e["edition_date"]] = got[0]["id"]; bump("edicoes")
    for it in snap.get("bulletin_items", []):
        ed = edition_ids.get(it.get("_edition_date"))
        if not ed and not a.dry_run:
            r = call("GET", f"/bulletin_editions?edition_date=eq.{q(it.get('_edition_date'))}&select=id")
            ed = r[0]["id"] if r else None
        if a.dry_run: bump("itens_dry"); continue
        if not ed: bump("itens_sem_edicao"); continue
        ex = call("GET", f"/bulletin_items?edition_id=eq.{ed}&kind=eq.{q(it['kind'])}"
                         f"&title=eq.{q(it['title'])}&select=id")
        if ex: bump("itens_iguais"); continue
        call("POST", "/bulletin_items",
             {"edition_id": ed, "kind": it["kind"], "rank": it.get("rank"),
              "title": it["title"], "detail": it.get("detail"), "payload": it.get("payload") or {}},
             "return=minimal"); bump("itens_novos")

    # leituras / stories / calendário: insere só o que falta
    def insert_missing(table, rows, keyfn, fields):
        for r in rows:
            if a.dry_run: bump(table + "_dry"); continue
            if call("GET", f"/{table}?{keyfn(r)}&select=id"): bump(table + "_iguais"); continue
            call("POST", f"/{table}", {k: r.get(k) for k in fields if r.get(k) is not None},
                 "return=minimal"); bump(table + "_novos")
    def eq_or_null(field, value):
        return f"{field}=is.null" if value is None else f"{field}=eq.{q(value)}"
    insert_missing("readings", snap.get("readings", []),
        lambda r: f"network=eq.{q(r.get('network','instagram'))}&{eq_or_null('period_start', r.get('period_start'))}&{eq_or_null('period_end', r.get('period_end'))}",
        ("network","period_start","period_end","partial","followers","views","viewers","profile_visits",
         "bio_link_taps","likes","comments","saves","shares","interactions","net_followers","source","payload"))
    insert_missing("stories", snap.get("stories", []),
        lambda r: f"{eq_or_null('posted_at', r.get('posted_at'))}&title=eq.{q(r.get('title'))}",
        ("network","posted_at","title","link","views","payload"))
    insert_missing("calendar_contents", snap.get("calendar_contents", []),
        lambda r: f"{eq_or_null('published_at', r.get('published_at'))}&title=eq.{q(r.get('title'))}",
        ("title","network","format","published_at","link","views","likes","comments","payload"))

    # virais (box Viralizou ontem) + histórico do conselho (v4.0):
    # snapshot traz viral_posts/council_history no formato interno;
    # dedupe por source_ref interno:<id>. Tabela ainda não criada
    # (sql/v4-virais-conselho.sql pendente) não derruba o resto.
    for v in snap.get("viral_posts", []):
        ref = v.get("source_ref") or (f"interno:{v['id']}" if v.get("id") else None)
        if not ref: bump("virais_sem_ref"); continue
        if a.dry_run: bump("virais_dry"); continue
        try:
            if call("GET", f"/viral_posts?source_ref=eq.{q(ref)}&select=id"):
                bump("virais_iguais"); continue
            call("POST", "/viral_posts", {
                "network": v.get("network") or "Instagram", "author": v.get("author") or "",
                "title": v.get("title"), "mechanism": v.get("mechanism") or "",
                "reading": v.get("reading") or "", "hard_hook": v.get("hardHook") or v.get("hard_hook") or "",
                "views": v.get("views"), "format": v.get("format") or "",
                "category": v.get("category") or "", "link_url": v.get("linkUrl") or v.get("link_url") or "",
                "post_date": v.get("postDate") or v.get("post_date"),
                "read_date": v.get("readDate") or v.get("read_date"),
                "source": v.get("source") or "", "status": v.get("status") or "novo",
                "source_ref": ref}, "return=minimal")
            bump("virais_novos")
        except Exception:
            bump("virais_sem_tabela")
    for c in snap.get("council_history", []):
        ref = c.get("source_ref") or (f"interno:{c['id']}" if c.get("id") else None)
        if not ref: bump("conselho_sem_ref"); continue
        if a.dry_run: bump("conselho_dry"); continue
        try:
            if call("GET", f"/council_history?source_ref=eq.{q(ref)}&select=id"):
                bump("conselho_iguais"); continue
            call("POST", "/council_history", {
                "pauta_title": c.get("pautaTitle") or c.get("pauta_title") or "",
                "question": c.get("question") or "",
                "agents": c.get("agents") or [], "synthesis": c.get("synthesis") or {},
                "source_ref": ref}, "return=minimal")
            bump("conselho_novos")
        except Exception:
            bump("conselho_sem_tabela")


    # concorrentes hoje (v4.1): snapshot competitor_posts formato interno;
    # dedupe source_ref; tabela ausente não derruba o resto.
    for c in snap.get("competitor_posts", []):
        ref = c.get("source_ref") or (f"interno:{c['id']}" if c.get("id") else None)
        if not ref: bump("concorrentes_sem_ref"); continue
        if a.dry_run: bump("concorrentes_dry"); continue
        try:
            if call("GET", f"/competitor_posts?source_ref=eq.{q(ref)}&select=id"):
                bump("concorrentes_iguais"); continue
            call("POST", "/competitor_posts", {
                "competitor": c.get("competitor"), "account_kind": c.get("accountKind") or c.get("account_kind") or "empresa",
                "handle": c.get("handle") or "", "network": c.get("network") or "Instagram",
                "format": c.get("format") or "", "title": c.get("title"),
                "views": c.get("views"), "likes": c.get("likes"), "comments": c.get("comments"),
                "shares": c.get("shares"), "saves": c.get("saves"),
                "link_url": c.get("linkUrl") or c.get("link_url") or "",
                "post_date": c.get("postDate") or c.get("post_date"),
                "read_date": c.get("readDate") or c.get("read_date"),
                "source": c.get("source") or "", "status": c.get("status") or "novo",
                "source_ref": ref}, "return=minimal")
            bump("concorrentes_novos")
        except Exception:
            bump("concorrentes_sem_tabela")

    if not a.dry_run:
        call("POST", "/refresh_log", {"source": a.source, "status": "ok",
             "detail": "sync dados interno->externo", "payload": stats}, "return=minimal")
    print(json.dumps(stats, ensure_ascii=False))

if __name__ == "__main__":
    main()
