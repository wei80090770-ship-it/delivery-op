
create table public.wf_import_source_day (
  source_day date primary key,
  has_d25 boolean not null
);
create table public.wf_import_order (
  order_hash text primary key,
  source_day date not null references public.wf_import_source_day(source_day),
  restaurant_id bigint not null references public.restaurants(id),
  promised_min integer not null check(promised_min between 0 and 1410 and promised_min%30=0),
  promised_15 integer not null check(promised_15 between 0 and 1440 and promised_15%15=0),
  actual_day date not null,
  actual_min integer not null check(actual_min between 0 and 1410 and actual_min%30=0),
  is_third boolean not null,
  placed_day date,
  placed_min integer check(placed_min between 0 and 1410 and placed_min%30=0),
  d25_hit boolean,
  check(d25_hit is null or (placed_day is not null and placed_min is not null))
);
create index wf_import_order_source_idx on public.wf_import_order(source_day);
create index wf_import_order_actual_idx on public.wf_import_order(actual_day);
create index wf_import_order_placed_idx on public.wf_import_order(placed_day);
create index wf_import_order_restaurant_idx on public.wf_import_order(restaurant_id);
alter table public.wf_import_source_day enable row level security;
alter table public.wf_import_order enable row level security;
revoke all on public.wf_import_source_day,public.wf_import_order from public,anon,authenticated;
grant select,insert,update,delete on public.wf_import_source_day,public.wf_import_order to authenticated;
create policy wf_source_admin on public.wf_import_source_day for all to authenticated using ((select public.is_op_admin())) with check ((select public.is_op_admin()));
create policy wf_order_admin on public.wf_import_order for all to authenticated using ((select public.is_op_admin())) with check ((select public.is_op_admin()));

create function public.wf_import_dms_snapshot(p_dates date[],p_orders jsonb,p_has_d25 boolean)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  impacted_actual date[];
  impacted_d25 date[];
  pending_actual date[];
  pending_d25 date[];
  n integer;
begin
  if not public.is_op_admin() then raise exception 'OP admin only'; end if;
  if coalesce(cardinality(p_dates),0)=0 or jsonb_typeof(p_orders) is distinct from 'array' or p_has_d25 is null then raise exception 'Invalid import payload'; end if;
  perform pg_catalog.pg_advisory_xact_lock(82499213);
  select count(*) into n from jsonb_to_recordset(p_orders) as x(order_id text,source_day date,restaurant_id bigint,promised_min integer,promised_15 integer,actual_day date,actual_min integer,is_third boolean,placed_day date,placed_min integer,d25_hit boolean);
  if n=0 or exists(select 1 from unnest(p_dates) d where d is null or not exists(select 1 from jsonb_to_recordset(p_orders) as x(source_day date) where x.source_day=d)) then raise exception 'Each source day must contain recognized orders'; end if;
  if exists(select 1 from jsonb_to_recordset(p_orders) as x(order_id text,source_day date) where nullif(trim(order_id),'') is null or source_day is null or not(source_day=any(p_dates))) then raise exception 'Invalid order ID or source date'; end if;
  if exists(select 1 from jsonb_to_recordset(p_orders) as x(order_id text) group by trim(order_id) having count(*)>1) then raise exception 'Duplicate order IDs in payload'; end if;
  if exists(select 1 from jsonb_to_recordset(p_orders) as x(order_id text) join public.wf_import_order o on o.order_hash=encode(sha256(convert_to(trim(x.order_id),'UTF8')),'hex') where not(o.source_day=any(p_dates))) then raise exception 'Order ID already belongs to another source date; import both complete dates to reconcile'; end if;
  if not p_has_d25 and exists(select 1 from public.wf_import_source_day where source_day=any(p_dates) and has_d25) then raise exception 'Previously imported D25 data exists; include the D25 column on replacement'; end if;
  select array(select distinct d from (select unnest(p_dates) d union all select actual_day from public.wf_import_order where source_day=any(p_dates) union all select actual_day from jsonb_to_recordset(p_orders) as x(actual_day date)) q where d is not null) into impacted_actual;
  select array(select distinct d from (select unnest(p_dates) d union all select placed_day from public.wf_import_order where source_day=any(p_dates) and d25_hit is not null union all select placed_day from jsonb_to_recordset(p_orders) as x(placed_day date,d25_hit boolean) where d25_hit is not null) q where d is not null) into impacted_d25;
  insert into public.wf_import_source_day(source_day,has_d25) select distinct d,p_has_d25 from unnest(p_dates) d on conflict(source_day) do update set has_d25=excluded.has_d25;
  delete from public.wf_import_order where source_day=any(p_dates);
  insert into public.wf_import_order
  select encode(sha256(convert_to(trim(order_id),'UTF8')),'hex'),source_day,restaurant_id,promised_min,promised_15,actual_day,actual_min,is_third,placed_day,placed_min,case when p_has_d25 then d25_hit end
  from jsonb_to_recordset(p_orders) as x(order_id text,source_day date,restaurant_id bigint,promised_min integer,promised_15 integer,actual_day date,actual_min integer,is_third boolean,placed_day date,placed_min integer,d25_hit boolean);
  -- Only operator-confirmed source dates may replace planned TC.
  with stores as (
    select d as date,r.id restaurant_id from unnest(p_dates) d cross join public.restaurants r where r.active is distinct from false and r.center_id is not null
    union select source_day,restaurant_id from public.wf_import_order where source_day=any(p_dates)
    union select date,restaurant_id from public.wf_tc where date=any(p_dates)
  ), agg as (
    select source_day,restaurant_id,promised_min,count(*) filter(where not is_third)::int s,count(*) filter(where is_third)::int t from public.wf_import_order where source_day=any(p_dates) group by 1,2,3
  )
  insert into public.wf_tc(date,restaurant_id,minute,self_tc,third_tc)
  select st.date,st.restaurant_id,m,coalesce(a.s,0),coalesce(a.t,0) from stores st cross join generate_series(0,1410,30) m left join agg a on a.source_day=st.date and a.restaurant_id=st.restaurant_id and a.promised_min=m
  on conflict(date,restaurant_id,minute) do update set self_tc=excluded.self_tc,third_tc=excluded.third_tc;
  with stores as (
    select distinct date,restaurant_id from public.wf_tc where date=any(p_dates)
    union select date,restaurant_id from public.wf_tc15 where date=any(p_dates)
  ), agg as (
    select source_day,restaurant_id,promised_15,count(*) filter(where not is_third)::int s,count(*) filter(where is_third)::int t from public.wf_import_order where source_day=any(p_dates) group by 1,2,3
  )
  insert into public.wf_tc15(date,restaurant_id,minute,self_tc,third_tc)
  select st.date,st.restaurant_id,m,coalesce(a.s,0),coalesce(a.t,0) from stores st cross join generate_series(0,1440,15) m left join agg a on a.source_day=st.date and a.restaurant_id=st.restaurant_id and a.promised_15=m
  on conflict(date,restaurant_id,minute) do update set self_tc=excluded.self_tc,third_tc=excluded.third_tc;
  -- Only recompute actual/D25 where a complete source snapshot exists. Never
  -- zero or add to an old aggregate whose individual orders are unknown.
  with agg as (
    select actual_day,restaurant_id,actual_min,count(*) filter(where not is_third)::int s,count(*) filter(where is_third)::int t from public.wf_import_order where actual_day=any(impacted_actual) group by 1,2,3
  ), target as (
    select w.date,w.restaurant_id,w.minute,coalesce(a.s,0) s,coalesce(a.t,0) t from public.wf_tc w join public.wf_import_source_day d on d.source_day=w.date left join agg a on a.actual_day=w.date and a.restaurant_id=w.restaurant_id and a.actual_min=w.minute where w.date=any(impacted_actual)
  )
  update public.wf_tc w set actual_self_tc=t.s,actual_third_tc=t.t from target t where (w.date,w.restaurant_id,w.minute)=(t.date,t.restaurant_id,t.minute);
  if p_has_d25 then
    with agg as (
      select placed_day,restaurant_id,placed_min,count(*) filter(where not is_third)::int s,count(*) filter(where not is_third and d25_hit)::int sh,count(*) filter(where is_third)::int t,count(*) filter(where is_third and d25_hit)::int th from public.wf_import_order where placed_day=any(impacted_d25) and d25_hit is not null group by 1,2,3
    ), target as (
      select w.date,w.restaurant_id,w.minute,coalesce(a.s,0) s,coalesce(a.sh,0) sh,coalesce(a.t,0) t,coalesce(a.th,0) th from public.wf_tc w join public.wf_import_source_day d on d.source_day=w.date and d.has_d25 left join agg a on a.placed_day=w.date and a.restaurant_id=w.restaurant_id and a.placed_min=w.minute where w.date=any(impacted_d25)
    )
    update public.wf_tc w set self_d25_tc=t.s,self_d25_hit=t.sh,third_d25_tc=t.t,third_d25_hit=t.th from target t where (w.date,w.restaurant_id,w.minute)=(t.date,t.restaurant_id,t.minute);
  end if;
  select array(select distinct x from unnest(impacted_actual) x where not exists(select 1 from public.wf_import_source_day d where d.source_day=x) order by x) into pending_actual;
  select array(select distinct x from unnest(impacted_d25) x where not exists(select 1 from public.wf_import_source_day d where d.source_day=x and d.has_d25) order by x) into pending_d25;
  return jsonb_build_object('orders',n,'pending_actual',pending_actual,'pending_d25',pending_d25);
end;
$$;
revoke all on function public.wf_import_dms_snapshot(date[],jsonb,boolean) from public,anon,authenticated;
grant execute on function public.wf_import_dms_snapshot(date[],jsonb,boolean) to authenticated;
