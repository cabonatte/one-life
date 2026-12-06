-- One Life · Closet: armazenamento das fotos (rodar uma vez no SQL Editor do Supabase)
-- Cria a pasta de arquivos "closet" (privada). Cada conta só lê e grava dentro da própria pasta.
insert into storage.buckets (id, name, public, file_size_limit)
values ('closet', 'closet', false, 26214400)
on conflict (id) do nothing;

drop policy if exists "closet_ler" on storage.objects;
drop policy if exists "closet_gravar" on storage.objects;
drop policy if exists "closet_mover" on storage.objects;
drop policy if exists "closet_apagar" on storage.objects;

create policy "closet_ler" on storage.objects for select to authenticated
  using (bucket_id = 'closet' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "closet_gravar" on storage.objects for insert to authenticated
  with check (bucket_id = 'closet' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "closet_mover" on storage.objects for update to authenticated
  using (bucket_id = 'closet' and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id = 'closet' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "closet_apagar" on storage.objects for delete to authenticated
  using (bucket_id = 'closet' and (storage.foldername(name))[1] = auth.uid()::text);

-- Não é mais usada (era da conexão com o Google Drive). Pode remover:
drop table if exists public.closet_google;
