-- ============================================================
-- Painel de Pautas Hard — externo v4.1 (30/12/2026)
-- Tabela nova: competitor_posts -> box "Concorrentes hoje"
-- (posts dos 14 Tier 1; empresa/fundador/collab em linhas
-- separadas, nunca somados). Rode uma vez no SQL Editor.
-- Papéis: autorizado lê; editor/admin escreve; admin exclui.
-- service_role (rotinas) recebe grant explícito abaixo.
-- ============================================================

create table if not exists public.competitor_posts (
  id           bigint generated always as identity primary key,
  competitor   text not null,
  account_kind text not null default 'empresa'
               check (account_kind in ('empresa','fundador','collab')),
  handle       text not null default '',
  network      text not null default 'Instagram',
  format       text not null default '',
  title        text not null,
  views        bigint,
  likes        bigint,
  comments     bigint,
  shares       bigint,
  saves        bigint,
  link_url     text not null default '',
  post_date    date not null,
  read_date    date not null,
  source       text not null default '',
  status       text not null default 'novo'
               check (status in ('novo','descartado')),
  source_ref   text,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create unique index if not exists competitor_posts_source_ref_uniq
  on public.competitor_posts (source_ref) where source_ref is not null;
create index if not exists competitor_posts_post_date_idx
  on public.competitor_posts (post_date desc);

drop trigger if exists competitor_posts_touch on public.competitor_posts;
create trigger competitor_posts_touch before update on public.competitor_posts
  for each row execute function public.touch_updated_at();

alter table public.competitor_posts enable row level security;

drop policy if exists competitor_posts_select on public.competitor_posts;
create policy competitor_posts_select on public.competitor_posts
  for select using (public.is_authorized());
drop policy if exists competitor_posts_insert on public.competitor_posts;
create policy competitor_posts_insert on public.competitor_posts
  for insert with check (public.is_editor());
drop policy if exists competitor_posts_update on public.competitor_posts;
create policy competitor_posts_update on public.competitor_posts
  for update using (public.is_editor()) with check (public.is_editor());
drop policy if exists competitor_posts_delete on public.competitor_posts;
create policy competitor_posts_delete on public.competitor_posts
  for delete using (public.is_admin());

grant usage on schema public to authenticated;
grant select, insert, update, delete
  on public.competitor_posts to authenticated;
grant usage, select on all sequences in schema public to authenticated;
grant select, insert, update, delete
  on public.competitor_posts to service_role;

-- Conferência: deve listar a tabela com rls = true.
select relname as tabela, relrowsecurity as rls
from pg_class
where relname in ('competitor_posts');
