-- ============================================================
-- Painel Hard externo — solicitações de acesso + trava do próprio perfil
-- Rode UMA vez no SQL Editor do Supabase (idempotente, pode repetir).
-- Quem loga com Google sem estar autorizado gera solicitação pendente;
-- o admin libera ou bloqueia na aba Acessos do painel.
-- ============================================================

create table if not exists public.access_requests (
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
