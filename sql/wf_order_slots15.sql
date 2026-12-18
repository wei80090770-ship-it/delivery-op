create or replace function public.wf_order_slots15(p_dates date[], p_ids bigint[], p_start integer, p_end integer)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select coalesce(jsonb_agg(to_jsonb(a)), '[]'::jsonb)
  from (
    select restaurant_id, minute, sum(self_tc)::bigint as self_tc, sum(third_tc)::bigint as third_tc, count(distinct date)::int as days
    from public.wf_tc15
    where date = any(p_dates) and restaurant_id = any(p_ids)
      and minute between p_start and p_end
      and cardinality(p_dates) <= 731
    group by restaurant_id, minute
  ) a;
$$;
revoke execute on function public.wf_order_slots15(date[],bigint[],integer,integer) from public, anon;
grant execute on function public.wf_order_slots15(date[],bigint[],integer,integer) to authenticated;