-- ============================================================
-- Painel de Pautas Hard — externo v4.0 (30/12/2026)
-- Tabelas novas do transplante completo do painel interno:
--   viral_posts     -> box "Viralizou ontem" da aba Hoje
--   council_history -> histórico do conselho da aba Agentes
-- Rode este arquivo inteiro uma vez no SQL Editor do Supabase.
-- Papéis: autorizado lê; editor/admin escreve; admin exclui.
-- A chave secreta das rotinas ignora RLS por padrão.
-- ============================================================

create table if not exists public.viral_posts (
  id          bigint generated always as identity primary key,
  network     text not null default 'Instagram',
  author      text not null default '',
  title       text not null,
  mechanism   text not null default '',
  reading     text not null default '',
  hard_hook   text not null default '',
  views       bigint,
  format      text not null default '',
  category    text not null default '',
  link_url    text not null default '',
  post_date   date not null,
  read_date   date not null,
  source      text not null default '',
  status      text not null default 'novo'
              check (status in ('novo','pauta','descartado')),
  pauta_id    bigint references public.pautas(id) on delete set null,
  source_ref  text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create unique index if not exists viral_posts_source_ref_uniq
  on public.viral_posts (source_ref) where source_ref is not null;
create index if not exists viral_posts_post_date_idx
  on public.viral_posts (post_date desc);

create table if not exists public.council_history (
  id           bigint generated always as identity primary key,
  pauta_id     bigint references public.pautas(id) on delete set null,
  pauta_title  text not null default '',
  question     text not null default '',
  agents       jsonb not null default '[]'::jsonb,
  synthesis    jsonb not null default '{}'::jsonb,
  source_ref   text,
  created_at   timestamptz not null default now()
);
create unique index if not exists council_history_source_ref_uniq
  on public.council_history (source_ref) where source_ref is not null;
create index if not exists council_history_created_idx
  on public.council_history (created_at desc);

drop trigger if exists viral_posts_touch on public.viral_posts;
create trigger viral_posts_touch before update on public.viral_posts
  for each row execute function public.touch_updated_at();

alter table public.viral_posts     enable row level security;
alter table public.council_history enable row level security;

drop policy if exists viral_posts_select on public.viral_posts;
create policy viral_posts_select on public.viral_posts
  for select using (public.is_authorized());
drop policy if exists viral_posts_insert on public.viral_posts;
create policy viral_posts_insert on public.viral_posts
  for insert with check (public.is_editor());
drop policy if exists viral_posts_update on public.viral_posts;
create policy viral_posts_update on public.viral_posts
  for update using (public.is_editor()) with check (public.is_editor());
drop policy if exists viral_posts_delete on public.viral_posts;
create policy viral_posts_delete on public.viral_posts
  for delete using (public.is_admin());

drop policy if exists council_history_select on public.council_history;
create policy council_history_select on public.council_history
  for select using (public.is_authorized());
drop policy if exists council_history_insert on public.council_history;
create policy council_history_insert on public.council_history
  for insert with check (public.is_editor());
drop policy if exists council_history_update on public.council_history;
create policy council_history_update on public.council_history
  for update using (public.is_editor()) with check (public.is_editor());
drop policy if exists council_history_delete on public.council_history;
create policy council_history_delete on public.council_history
  for delete using (public.is_editor());

grant usage on schema public to authenticated;
grant select, insert, update, delete
  on public.viral_posts, public.council_history to authenticated;
grant usage, select on all sequences in schema public to authenticated;

-- Conferência: deve listar as duas tabelas com rls = true.
select relname as tabela, relrowsecurity as rls
from pg_class
where relname in ('viral_posts', 'council_history');
