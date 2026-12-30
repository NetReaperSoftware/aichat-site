-- AiChat: characters that users create themselves. Run once in the SQL Editor, after 004_chat_characters.sql.
-- Only the answers from the form are stored. The backend turns them into a character card.

begin;

create table public.characters (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
    form jsonb not null check (
        jsonb_typeof(form) = 'object'
        and octet_length(form::text) <= 60000
        and coalesce((form -> 'age')::numeric, 0) >= 18
    ),
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);
create index characters_user_created_idx on public.characters (user_id, created_at desc);

alter table public.characters enable row level security;
create policy "Own characters" on public.characters for all to authenticated
    using (user_id = (select auth.uid()))
    with check (user_id = (select auth.uid()));

revoke all on public.characters from public, anon, authenticated;
grant select, delete, insert (form), update (form, updated_at) on public.characters to authenticated;

notify pgrst, 'reload schema';

commit;
