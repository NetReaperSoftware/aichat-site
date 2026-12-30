-- AiChat: a chat can have no, one or two characters, and each message knows who wrote it.
-- Run once in the SQL Editor, after 003_profile_appearance.sql. Existing chats keep their character.

begin;

alter table public.chats add column character_ids text[] not null default '{}';
update public.chats set character_ids = array[character_id];
alter table public.chats add constraint chats_character_ids_check check (
    cardinality(character_ids) <= 2
    and array_position(character_ids, null) is null
    and (cardinality(character_ids) < 2 or character_ids[1] <> character_ids[2])
);

alter table public.messages add column character_id text check (char_length(character_id) between 1 and 100);
update public.messages m set character_id = c.character_id
from public.chats c where c.id = m.chat_id and m.role = 'assistant';

-- Its value now lives in character_ids.
alter table public.chats drop column character_id;

grant insert (character_ids), update (character_ids) on public.chats to authenticated;
grant insert (character_id) on public.messages to authenticated;

drop function public.append_message(uuid, text, text);
create function public.append_message(p_chat_id uuid, p_role text, p_content text, p_character_id text default null)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare
    v_message_id uuid;
begin
    -- Also locks the chat, so two messages cannot take the same position.
    update public.chats set updated_at = now() where id = p_chat_id;
    if not found then
        raise exception 'Chat not found' using errcode = 'P0002';
    end if;
    insert into public.messages (chat_id, position, role, character_id)
    select p_chat_id, coalesce(max(m.position) + 1, 0), p_role, p_character_id
    from public.messages m where m.chat_id = p_chat_id
    returning id into v_message_id;
    insert into public.message_variants (message_id, variant_index, content)
    values (v_message_id, 0, p_content);
    return v_message_id;
end;
$$;

-- Adds a character to a chat. Their greetings, if given, become versions of one new message.
create function public.add_character(p_chat_id uuid, p_character_id text, p_title text, p_greetings text[])
returns void language plpgsql security invoker set search_path = '' as $$
declare
    v_message_id uuid;
begin
    update public.chats
    set character_ids = array_append(character_ids, p_character_id), title = p_title, updated_at = now()
    where id = p_chat_id;
    if not found then
        raise exception 'Chat not found' using errcode = 'P0002';
    end if;
    if cardinality(p_greetings) > 0 then
        v_message_id := public.append_message(p_chat_id, 'assistant', p_greetings[1], p_character_id);
        insert into public.message_variants (message_id, variant_index, content)
        select v_message_id, g.n - 1, g.content
        from unnest(p_greetings) with ordinality as g (content, n) where g.n > 1;
    end if;
end;
$$;

-- Creates a chat with one character and their greetings, or an empty one.
drop function public.create_chat(text, text, text[]);
create function public.create_chat(p_title text, p_character_id text default null, p_greetings text[] default '{}')
returns uuid language plpgsql security invoker set search_path = '' as $$
declare
    v_chat_id uuid;
begin
    insert into public.chats (title) values (p_title) returning id into v_chat_id;
    if p_character_id is not null then
        perform public.add_character(v_chat_id, p_character_id, p_title, p_greetings);
    end if;
    return v_chat_id;
end;
$$;

revoke execute on function public.append_message(uuid, text, text, text) from public, anon;
revoke execute on function public.add_character(uuid, text, text, text[]) from public, anon;
revoke execute on function public.create_chat(text, text, text[]) from public, anon;
grant execute on function public.append_message(uuid, text, text, text) to authenticated;
grant execute on function public.add_character(uuid, text, text, text[]) to authenticated;
grant execute on function public.create_chat(text, text, text[]) to authenticated;

notify pgrst, 'reload schema';

commit;
