-- ============================================================
-- Painel de Pautas Hard — externo (GitHub Pages + Supabase)
-- Fase 1: schema completo com RLS.
-- Rode este arquivo inteiro no SQL Editor do Supabase.
-- Papéis: admin (tudo) · editor (lê e move/edita pautas) · leitor (só lê)
-- A chave service_role (rotinas do Muse) ignora RLS por padrão.
-- ============================================================

create extension if not exists pgcrypto;

-- ---------- helpers ----------
create or replace function public.current_email()
returns text language sql stable as
$$ select lower(coalesce(auth.jwt() ->> 'email', '')) $$;

-- ---------- profiles (e-mails autorizados + papel) ----------
create table if not exists public.profiles (
  email      text primary key,
  user_id    uuid unique,
  name       text,
  role       text not null default 'leitor' check (role in ('admin','editor','leitor')),
  active     boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create or replace function public.current_role()
returns text language sql stable security definer set search_path = public as
$$ select role from public.profiles
   where email = public.current_email() and active $$;

create or replace function public.is_authorized()
returns boolean language sql stable as
$$ select public.current_role() is not null $$;

create or replace function public.is_editor()
returns boolean language sql stable as
$$ select public.current_role() in ('editor','admin') $$;

create or replace function public.is_admin()
returns boolean language sql stable as
$$ select public.current_role() = 'admin' $$;

-- ---------- pautas ----------
create table if not exists public.pautas (
  id                bigint generated always as identity primary key,
  title             text not null,
  stage             text not null default 'materiais'
                    check (stage in ('materiais','aprovadas','em_producao','pronta','postada','descartada','stand_by')),
  origin            text,            -- boletim | varredura_13h | varredura_15h | planejamento | concorrente | noticia | teste
  priority          text default 'media' check (priority in ('urgente','alta','media','baixa')),
  objective         text,            -- descoberta | salvamento | comentario | clique | lead | vinculo
  format            text,            -- reel | carrossel | estatico | story | motion
  network           text default 'instagram',
  cta               text,
  link              text,
  next_step         text,
  notes             text,
  verification      text,            -- fontes/checagem (fora da tela, guardado)
  deadline          date,
  planned_date      date,
  suggested_date    date,
  production_due    date,
  published_at      timestamptz,
  published_networks jsonb not null default '{}'::jsonb,  -- {"instagram_feed":{"url":...},...}
  readings          jsonb not null default '{}'::jsonb,  -- {"24h":{...},"72h":{...},"7d":{...}}
  diagnosis         text,
  source_ref        text,            -- dedupe: edição/item do boletim, URL da notícia etc.
  discarded_reason  text,
  payload           jsonb not null default '{}'::jsonb,  -- campos futuros sem migração
  created_by        text,
  updated_by        text,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);
create index if not exists pautas_stage_idx    on public.pautas (stage);
create index if not exists pautas_deadline_idx on public.pautas (deadline);
create unique index if not exists pautas_source_ref_uniq
  on public.pautas (source_ref) where source_ref is not null;

-- ---------- boletim ----------
create table if not exists public.bulletin_editions (
  id           bigint generated always as identity primary key,
  edition_date date not null unique,
  title        text not null,
  pdf_path     text,                 -- caminho no bucket PRIVADO 'boletins' (nunca URL pública)
  pages        int,
  summary      text,
  payload      jsonb not null default '{}'::jsonb,
  created_at   timestamptz not null default now()
);

create table if not exists public.bulletin_items (
  id          bigint generated always as identity primary key,
  edition_id  bigint references public.bulletin_editions(id) on delete cascade,
  kind        text not null,         -- oportunidade | destaque | descoberta | leitura
  rank        int,
  title       text not null,
  detail      text,
  pauta_id    bigint references public.pautas(id) on delete set null,
  payload     jsonb not null default '{}'::jsonb,
  created_at  timestamptz not null default now()
);
create index if not exists bulletin_items_edition_idx on public.bulletin_items (edition_id);

-- ---------- leituras das redes ----------
create table if not exists public.readings (
  id            bigint generated always as identity primary key,
  network       text not null default 'instagram',
  period_start  date,
  period_end    date,
  partial       boolean not null default false,
  followers     int,
  views         int,
  viewers       int,
  profile_visits int,
  bio_link_taps int,
  likes         int,
  comments      int,
  saves         int,
  shares        int,
  interactions  int,
  net_followers int,
  source        text,
  payload       jsonb not null default '{}'::jsonb,
  created_at    timestamptz not null default now()
);
create index if not exists readings_network_idx on public.readings (network, period_end desc);

-- ---------- stories ----------
create table if not exists public.stories (
  id           bigint generated always as identity primary key,
  network      text not null default 'instagram',
  posted_at    timestamptz,
  title        text,
  link         text,
  views        int,
  payload      jsonb not null default '{}'::jsonb,
  created_at   timestamptz not null default now()
);

-- ---------- calendário (conteúdos publicados, incl. retroativo) ----------
create table if not exists public.calendar_contents (
  id           bigint generated always as identity primary key,
  title        text not null,
  network      text not null default 'instagram',
  format       text,
  published_at timestamptz,
  link         text,
  views        int,
  likes        int,
  comments     int,
  pauta_id     bigint references public.pautas(id) on delete set null,
  payload      jsonb not null default '{}'::jsonb,
  created_at   timestamptz not null default now()
);
create index if not exists calendar_published_idx on public.calendar_contents (published_at desc);

-- ---------- log das rotinas de atualização ----------
create table if not exists public.refresh_log (
  id         bigint generated always as identity primary key,
  source     text not null,          -- boletim_9h | varredura_13h | varredura_15h | refresh_30min | manual
  status     text not null default 'ok',
  detail     text,
  payload    jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

-- ---------- auditoria: quem fez o quê ----------
create table if not exists public.audit_log (
  id         bigint generated always as identity primary key,
  actor_email text not null,
  action     text not null,          -- pauta.move | pauta.delete | pauta.create | pauta.edit | login ...
  entity     text,
  entity_id  text,
  detail     jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists audit_created_idx on public.audit_log (created_at desc);

-- ---------- updated_at automático ----------
create or replace function public.touch_updated_at()
returns trigger language plpgsql as
$$ begin new.updated_at = now(); return new; end $$;

drop trigger if exists profiles_touch on public.profiles;
create trigger profiles_touch before update on public.profiles
  for each row execute function public.touch_updated_at();
drop trigger if exists pautas_touch on public.pautas;
create trigger pautas_touch before update on public.pautas
  for each row execute function public.touch_updated_at();

-- ============================================================
-- RLS
-- ============================================================
alter table public.profiles          enable row level security;
alter table public.pautas            enable row level security;
alter table public.bulletin_editions enable row level security;
alter table public.bulletin_items    enable row level security;
alter table public.readings          enable row level security;
alter table public.stories           enable row level security;
alter table public.calendar_contents enable row level security;
alter table public.refresh_log       enable row level security;
alter table public.audit_log         enable row level security;

-- profiles: cada um lê o próprio; admin lê e gerencia todos
drop policy if exists profiles_select on public.profiles;
create policy profiles_select on public.profiles for select
  using (email = public.current_email() or public.is_admin());
drop policy if exists profiles_admin_write on public.profiles;
create policy profiles_admin_write on public.profiles for all
  using (public.is_admin()) with check (public.is_admin());
-- primeiro login: gravar user_id/nome no próprio registro
drop policy if exists profiles_self_update on public.profiles;
create policy profiles_self_update on public.profiles for update
  using (email = public.current_email())
  with check (email = public.current_email());

-- pautas: autorizado lê; editor cria/edita/move; admin exclui
-- (excluir nas colunas do meio: editor marca descartada; delete físico é admin)
drop policy if exists pautas_select on public.pautas;
create policy pautas_select on public.pautas for select using (public.is_authorized());
drop policy if exists pautas_insert on public.pautas;
create policy pautas_insert on public.pautas for insert with check (public.is_editor());
drop policy if exists pautas_update on public.pautas;
create policy pautas_update on public.pautas for update
  using (public.is_editor()) with check (public.is_editor());
drop policy if exists pautas_delete on public.pautas;
create policy pautas_delete on public.pautas for delete using (public.is_admin());

-- demais tabelas de conteúdo: autorizado lê; só admin escreve pela tela
-- (rotinas gravam com service_role, que ignora RLS)
do $$
declare t text;
begin
  foreach t in array array['bulletin_editions','bulletin_items','readings',
                           'stories','calendar_contents','refresh_log']
  loop
    execute format('drop policy if exists %I_select on public.%I', t, t);
    execute format('create policy %I_select on public.%I for select using (public.is_authorized())', t, t);
    execute format('drop policy if exists %I_admin_write on public.%I', t, t);
    execute format('create policy %I_admin_write on public.%I for all using (public.is_admin()) with check (public.is_admin())', t, t);
  end loop;
end $$;

-- audit_log: autorizado registra a própria ação; admin lê tudo
drop policy if exists audit_insert on public.audit_log;
create policy audit_insert on public.audit_log for insert
  with check (public.is_authorized() and actor_email = public.current_email());
drop policy if exists audit_select on public.audit_log;
create policy audit_select on public.audit_log for select using (public.is_admin());

-- GRANTs da API: tabelas criadas pelo SQL Editor não ganham permissão
-- automática para o papel authenticated; sem isto a API devolve
-- "permission denied" mesmo com RLS correto. RLS restringe as linhas.
grant usage on schema public to authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant usage, select on all sequences in schema public to authenticated;

-- ============================================================
-- Primeiro admin — ajuste o e-mail se necessário e rode de novo.
-- ============================================================
insert into public.profiles (email, name, role)
values ('escritorio@hardads.com.br', 'Hard', 'admin')
on conflict (email) do update set role = 'admin', active = true;

-- ---------- solicitações de acesso (aba Acessos) ----------
  email        text primary key,
  name         text,
  avatar_url   text,
  status       text not null default 'pending'
               check (status in ('pending','approved','blocked')),
  role_granted text check (role_granted in ('admin','editor','leitor')),
  requested_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  decided_by   text,
  decided_at   timestamptz
);

alter table public.access_requests enable row level security;

-- cada um lê a própria solicitação; admin lê todas
drop policy if exists access_requests_select on public.access_requests;
create policy access_requests_select on public.access_requests for select
  using (email = public.current_email() or public.is_admin());
-- logado sem acesso cria a própria solicitação (sempre pendente)
drop policy if exists access_requests_insert on public.access_requests;
create policy access_requests_insert on public.access_requests for insert
  with check (email = public.current_email() and status = 'pending');
-- o próprio usuário só atualiza nome/foto/última visita, nunca o status
-- para aprovado/bloqueado (decisão é do admin)
drop policy if exists access_requests_self_update on public.access_requests;
create policy access_requests_self_update on public.access_requests for update
  using (email = public.current_email() and status = 'pending')
  with check (email = public.current_email() and status = 'pending');
-- admin decide: aprova, bloqueia, remove
drop policy if exists access_requests_admin_write on public.access_requests;
create policy access_requests_admin_write on public.access_requests for all
  using (public.is_admin()) with check (public.is_admin());

grant usage on schema public to authenticated;
grant select, insert, update, delete on public.access_requests to authenticated;

-- Trava: ninguém muda o próprio papel/ativo/e-mail pela tela.
-- (a política de self-update existe só para amarrar user_id/nome no 1º login)
create or replace function public.guard_profile_self_update()
returns trigger language plpgsql security definer set search_path = public as
$$ begin
  if coalesce(auth.role(), '') = 'service_role'
     or public.current_email() = '' or public.is_admin() then
    return new;
  end if;
  if new.role <> old.role or new.active <> old.active or new.email <> old.email then
    raise exception 'sem permissão para alterar papel/ativo/e-mail do próprio perfil';
  end if;
  return new;
end $$;
drop trigger if exists profiles_guard on public.profiles;
create trigger profiles_guard before update on public.profiles
  for each row execute function public.guard_profile_self_update();

-- ---------- PDFs dos boletins (bucket privado) ----------
-- Mesmo conteúdo de sql/boletins-pdf-storage.sql (para banco já criado,
-- rode aquele arquivo). PDF nunca público: só logado autorizado abre,
-- por URL assinada temporária.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('boletins', 'boletins', false, 26214400, array['application/pdf'])
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists boletins_select on storage.objects;
create policy boletins_select on storage.objects for select
  using (bucket_id = 'boletins' and public.is_authorized());
drop policy if exists boletins_insert on storage.objects;
create policy boletins_insert on storage.objects for insert
  with check (bucket_id = 'boletins' and public.is_editor());
drop policy if exists boletins_update on storage.objects;
create policy boletins_update on storage.objects for update
  using (bucket_id = 'boletins' and public.is_editor())
  with check (bucket_id = 'boletins' and public.is_editor());
drop policy if exists boletins_delete on storage.objects;
create policy boletins_delete on storage.objects for delete
  using (bucket_id = 'boletins' and public.is_admin());
