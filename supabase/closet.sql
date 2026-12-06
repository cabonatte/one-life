-- One Life · Closet: conexão com o Google Drive (rodar uma vez no SQL Editor do Supabase)
-- Guarda o token de acesso ao Drive. Só a função "closet" (chave de serviço) lê esta tabela:
-- RLS ligado e nenhuma regra = o app e a chave anon não enxergam nada.
create table if not exists public.closet_google (
  user_id uuid primary key references auth.users(id) on delete cascade,
  refresh_token text,
  state text,
  return_to text,
  folders jsonb,
  updated_at timestamptz default now()
);
alter table public.closet_google enable row level security;
revoke all on public.closet_google from anon, authenticated;
