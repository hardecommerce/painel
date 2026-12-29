-- Correção do acesso negado no primeiro login (idempotente, pode rodar de novo).
-- Causa: tabelas criadas pelo SQL Editor não ganham GRANT automático para o
-- papel authenticated; sem GRANT, a API devolve "permission denied" mesmo
-- com RLS e seed corretos. O RLS continua restringindo linha a linha.

grant usage on schema public to authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant usage, select on all sequences in schema public to authenticated;

-- garante o admin ativo
insert into public.profiles (email, name, role, active)
values ('escritorio@hardads.com.br', 'Hard', 'admin', true)
on conflict (email) do update set role = 'admin', active = true;

-- amarra o user_id se o usuário já fez login alguma vez
update public.profiles p
set user_id = u.id
from auth.users u
where lower(u.email) = p.email and p.user_id is null;
