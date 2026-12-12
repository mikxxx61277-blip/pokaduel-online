begin;
create function pd_social_v370301.rank_names_370306() returns jsonb language plpgsql stable security definer set search_path='' as $$
declare me uuid:=auth.uid(); b jsonb;
begin
 if me is null or not exists(select 1 from auth.users where id=me and email_confirmed_at is not null) then raise exception 'AUTH_REQUIRED'; end if;
 select coalesce(jsonb_agg(jsonb_build_object('position',q.position,'alias',pd_social_v370301.alias_of(q.uid),'rating',q.rating,'played',q.played,'wins',q.wins) order by q.position),'[]'::jsonb) into b
 from (select uid,row_number() over(order by rating desc,played desc,alias) position,rating,played,wins from public.pd_rank_profiles_v3600 where played>=5 order by rating desc,played desc,alias limit 50) q;
 return jsonb_build_object('ok',true,'alias',pd_social_v370301.alias_of(me),'board',b);
end $$;
revoke all on function pd_social_v370301.rank_names_370306() from public,anon,authenticated;
grant execute on function pd_social_v370301.rank_names_370306() to authenticated;
create function public.pd_rank_names_v370306() returns jsonb language sql stable security invoker set search_path='' as $$ select pd_social_v370301.rank_names_370306() $$;
revoke all on function public.pd_rank_names_v370306() from public,anon,authenticated;
grant execute on function public.pd_rank_names_v370306() to authenticated;
notify pgrst,'reload schema';
commit;