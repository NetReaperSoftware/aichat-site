-- AiChat: a short description of the user, which characters get to know.
-- Run once in the SQL Editor, after 002_chat_settings.sql.

begin;

alter table public.profiles
    add column appearance text not null default '' check (char_length(appearance) <= 300);

grant update (appearance) on public.profiles to authenticated;

-- Lets the site use the new column right away.
notify pgrst, 'reload schema';

commit;
