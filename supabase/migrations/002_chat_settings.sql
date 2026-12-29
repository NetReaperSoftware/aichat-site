-- AiChat: optional reply settings for each chat. Run once in the SQL Editor, after 001_chats.sql.
-- An empty value means the site's default. The limits match settingLimits in backend/src/config.ts.

begin;

alter table public.chats
    add column temperature double precision check (temperature between 0.1 and 2),
    add column reply_tokens integer check (reply_tokens between 50 and 800),
    add column min_p double precision check (min_p between 0 and 0.3),
    add column repetition_penalty double precision check (repetition_penalty between 1 and 1.3);

grant update (temperature, reply_tokens, min_p, repetition_penalty) on public.chats to authenticated;

-- Lets the site use the new columns right away.
notify pgrst, 'reload schema';

commit;
