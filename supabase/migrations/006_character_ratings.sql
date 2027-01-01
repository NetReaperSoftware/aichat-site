-- AiChat: users give characters one to five stars. Run once in the SQL Editor, after 005_characters.sql.
-- Each user can only read their own stars. Everyone signed in can see the average and the number of ratings.

begin;

create table public.character_ratings (
    user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
    character_id text not null check (char_length(character_id) between 1 and 100),
    stars smallint not null check (stars between 1 and 5),
    primary key (user_id, character_id)
);
create index character_ratings_character_idx on public.character_ratings (character_id);

alter table public.character_ratings enable row level security;
create policy "Own ratings" on public.character_ratings for all to authenticated
    using (user_id = (select auth.uid()))
    with check (user_id = (select auth.uid()));

revoke all on public.character_ratings from public, anon, authenticated;
grant select, delete, insert (character_id, stars), update (stars) on public.character_ratings to authenticated;

-- Runs with the owner's rights, because it counts the ratings of all users. It never says who gave them.
create function public.character_rating(p_character_id text)
returns jsonb language sql stable security definer set search_path = '' as $$
    select jsonb_build_object(
        'average', round(avg(r.stars), 1),
        'count', count(*),
        'mine', max(r.stars) filter (where r.user_id = (select auth.uid()))
    )
    from public.character_ratings r where r.character_id = p_character_id;
$$;

-- Saves the user's stars, or removes them when none are given. Returns the new totals.
create function public.rate_character(p_character_id text, p_stars integer)
returns jsonb language plpgsql security invoker set search_path = '' as $$
begin
    if p_stars is null then
        delete from public.character_ratings where user_id = auth.uid() and character_id = p_character_id;
    else
        insert into public.character_ratings (character_id, stars) values (p_character_id, p_stars)
        on conflict (user_id, character_id) do update set stars = excluded.stars;
    end if;
    return public.character_rating(p_character_id);
end;
$$;

revoke execute on function public.character_rating(text) from public, anon;
revoke execute on function public.rate_character(text, integer) from public, anon;
grant execute on function public.character_rating(text) to authenticated;
grant execute on function public.rate_character(text, integer) to authenticated;

notify pgrst, 'reload schema';

commit;
