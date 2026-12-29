-- ============================================================
-- PDFs dos boletins no painel externo — armazenamento PRIVADO
-- Rode este arquivo inteiro uma vez no SQL Editor do Supabase.
--
-- Regra de Hard (29/12/2026): criativo e dado sensível nunca
-- públicos. O PDF de cada edição fica num bucket privado do
-- Supabase Storage; só quem está logado E autorizado (profiles
-- ativo: admin, editor ou leitor) consegue abrir, por URL
-- assinada temporária gerada na hora. Sem login, o arquivo não
-- existe para a internet: nada de link público nem de PDF no
-- GitHub Pages.
-- ============================================================

-- 1) Bucket privado "boletins" (só PDF, até 25 MB por edição)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('boletins', 'boletins', false, 26214400, array['application/pdf'])
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- 2) Caminho do PDF na edição (ex.: '2026-12-29.pdf'), nunca URL pública
alter table public.bulletin_editions
  add column if not exists pdf_path text;

-- 3) Quem pode o quê no bucket (RLS do Storage, mesmos papéis do painel)
--    Ler/abrir: qualquer autorizado ativo (admin, editor, leitor).
--    Enviar/trocar/apagar: editor e admin.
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

-- Conferência rápida (opcional, rode depois):
--   select id, public from storage.buckets where id = 'boletins';
--   -- esperado: boletins | false
