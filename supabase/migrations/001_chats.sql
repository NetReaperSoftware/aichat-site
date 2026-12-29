-- AiChat: profiles, chats, messages and message versions.
-- Run once in the SQL Editor of the AiChat project (not FitSync).
-- Every table uses row-level security: a signed-in user reaches only their own rows.

begin;

create table public.profiles (
    user_id uuid primary key references auth.users (id) on delete cascade,
    display_name text not null default 'User' check (char_length(btrim(display_name)) between 1 and 40)
);

create table public.chats (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
    character_id text not null check (char_length(character_id) between 1 and 100),
    title text not null check (char_length(btrim(title)) between 1 and 100),
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);
create index chats_user_updated_idx on public.chats (user_id, updated_at desc);

create table public.messages (
    id uuid primary key default gen_random_uuid(),
    chat_id uuid not null references public.chats (id) on delete cascade,
    position integer not null check (position >= 0),
    role text not null check (role in ('user', 'assistant')),
    selected_variant integer not null default 0 check (selected_variant >= 0),
    created_at timestamptz not null default now(),
    unique (chat_id, position)
);

create table public.message_variants (
    id uuid primary key default gen_random_uuid(),
    message_id uuid not null references public.messages (id) on delete cascade,
    variant_index integer not null check (variant_index >= 0),
    content text not null check (char_length(content) between 1 and 8000),
    created_at timestamptz not null default now(),
    unique (message_id, variant_index)
);

alter table public.profiles enable row level security;
alter table public.chats enable row level security;
alter table public.messages enable row level security;
alter table public.message_variants enable row level security;

create policy "Own profile" on public.profiles for all to authenticated
    using (user_id = (select auth.uid()))
    with check (user_id = (select auth.uid()));

create policy "Own chats" on public.chats for all to authenticated
    using (user_id = (select auth.uid()))
    with check (user_id = (select auth.uid()));

create policy "Messages in own chats" on public.messages for all to authenticated
    using (exists (select 1 from public.chats c where c.id = chat_id and c.user_id = (select auth.uid())))
    with check (exists (select 1 from public.chats c where c.id = chat_id and c.user_id = (select auth.uid())));

create policy "Versions in own chats" on public.message_variants for all to authenticated
    using (exists (
        select 1 from public.messages m join public.chats c on c.id = m.chat_id
        where m.id = message_id and c.user_id = (select auth.uid())))
    with check (exists (
        select 1 from public.messages m join public.chats c on c.id = m.chat_id
        where m.id = message_id and c.user_id = (select auth.uid())));

-- Start from nothing, then allow only what the site needs.
revoke all on public.profiles, public.chats, public.messages, public.message_variants from public, anon, authenticated;
grant select, update (display_name) on public.profiles to authenticated;
grant select, delete, insert (character_id, title), update (title, updated_at) on public.chats to authenticated;
grant select, delete, insert (chat_id, position, role), update (selected_variant) on public.messages to authenticated;
grant select, insert (message_id, variant_index, content), update (content) on public.message_variants to authenticated;

-- These functions run with the caller's own rights, so row-level security still applies.
-- They keep a message and its text together: both are saved, or neither is.

create function public.append_message(p_chat_id uuid, p_role text, p_content text)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare
    v_message_id uuid;
begin
    -- Also locks the chat, so two messages cannot take the same position.
    update public.chats set updated_at = now() where id = p_chat_id;
    if not found then
        raise exception 'Chat not found' using errcode = 'P0002';
    end if;
    insert into public.messages (chat_id, position, role)
    select p_chat_id, coalesce(max(m.position) + 1, 0), p_role
    from public.messages m where m.chat_id = p_chat_id
    returning id into v_message_id;
    insert into public.message_variants (message_id, variant_index, content)
    values (v_message_id, 0, p_content);
    return v_message_id;
end;
$$;

create function public.add_variant(p_message_id uuid, p_content text)
returns integer language plpgsql security invoker set search_path = '' as $$
declare
    v_index integer;
begin
    update public.chats set updated_at = now()
    where id = (select m.chat_id from public.messages m where m.id = p_message_id);
    if not found then
        raise exception 'Message not found' using errcode = 'P0002';
    end if;
    select coalesce(max(v.variant_index) + 1, 0) into v_index
    from public.message_variants v where v.message_id = p_message_id;
    insert into public.message_variants (message_id, variant_index, content)
    values (p_message_id, v_index, p_content);
    update public.messages set selected_variant = v_index where id = p_message_id;
    return v_index;
end;
$$;

-- Alternate greetings become versions of the first message, so they can be swiped.
create function public.create_chat(p_character_id text, p_title text, p_greetings text[])
returns uuid language plpgsql security invoker set search_path = '' as $$
declare
    v_chat_id uuid;
    v_message_id uuid;
begin
    if coalesce(cardinality(p_greetings), 0) = 0 then
        raise exception 'A chat needs a greeting' using errcode = '22023';
    end if;
    insert into public.chats (character_id, title) values (p_character_id, p_title)
    returning id into v_chat_id;
    insert into public.messages (chat_id, position, role) values (v_chat_id, 0, 'assistant')
    returning id into v_message_id;
    insert into public.message_variants (message_id, variant_index, content)
    select v_message_id, g.n - 1, g.content
    from unnest(p_greetings) with ordinality as g (content, n);
    return v_chat_id;
end;
$$;

revoke execute on function public.append_message(uuid, text, text) from public, anon;
revoke execute on function public.add_variant(uuid, text) from public, anon;
revoke execute on function public.create_chat(text, text, text[]) from public, anon;
grant execute on function public.append_message(uuid, text, text) to authenticated;
grant execute on function public.add_variant(uuid, text) to authenticated;
grant execute on function public.create_chat(text, text, text[]) to authenticated;

-- Every account gets a profile, including accounts added before this file was run.
create function public.create_profile()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
    insert into public.profiles (user_id) values (new.id) on conflict do nothing;
    return new;
end;
$$;
revoke execute on function public.create_profile() from public, anon, authenticated;

create trigger on_auth_user_created after insert on auth.users
    for each row execute function public.create_profile();

insert into public.profiles (user_id) select id from auth.users on conflict do nothing;

commit;
