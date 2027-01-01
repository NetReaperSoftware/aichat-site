-- AiChat: the average stars of several characters at once, for the character cards.
-- Run once in the SQL Editor, after 006_character_ratings.sql.

begin;

-- Runs with the owner's rights, because it counts the ratings of all users. It never says who gave them.
-- Returns an object with an entry for each of the given characters that has ratings.
create function public.character_averages(p_character_ids text[])
returns jsonb language sql stable security definer set search_path = '' as $$
    select coalesce(jsonb_object_agg(t.character_id, jsonb_build_object('average', t.average, 'count', t.count)), '{}')
    from (
        select r.character_id, round(avg(r.stars), 1) as average, count(*) as count
        from public.character_ratings r where r.character_id = any (p_character_ids)
        group by r.character_id
    ) t;
$$;

revoke execute on function public.character_averages(text[]) from public, anon;
grant execute on function public.character_averages(text[]) to authenticated;

notify pgrst, 'reload schema';

commit;
