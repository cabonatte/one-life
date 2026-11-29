-- One Life · banco de dados (rodar uma vez no Supabase › SQL Editor › New query › Run)
-- Cada parte dos dados do app (tarefas, metas, hábitos, sono…) é uma linha.
-- Só a dona da conta lê e escreve as próprias linhas.

create table if not exists public.onelife_kv (
  user_id    uuid        not null default auth.uid() references auth.users(id) on delete cascade,
  key        text        not null,
  value      jsonb,
  updated_at timestamptz not null default now(),
  primary key (user_id, key)
);

alter table public.onelife_kv enable row level security;

-- libera a tabela para o app (só usuários logados; as regras abaixo limitam às próprias linhas)
revoke all on public.onelife_kv from anon;
grant select, insert, update, delete on public.onelife_kv to authenticated;

drop policy if exists "onelife: só a dona" on public.onelife_kv;
create policy "onelife: só a dona" on public.onelife_kv
  for all to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create or replace function public.onelife_touch() returns trigger
language plpgsql as $$
begin
  new.updated_at := clock_timestamp();
  return new;
end $$;

drop trigger if exists onelife_touch on public.onelife_kv;
create trigger onelife_touch before insert or update on public.onelife_kv
  for each row execute function public.onelife_touch();

create index if not exists onelife_kv_updated on public.onelife_kv (user_id, updated_at);

-- avisos em tempo real para os outros aparelhos
do $$ begin
  alter publication supabase_realtime add table public.onelife_kv;
exception when duplicate_object then null; end $$;
