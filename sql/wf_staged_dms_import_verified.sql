-- Upload batches hold only hashed identifiers and operational facts, never raw order IDs.
create table public.wf_dms_import_batches(
 owner_id uuid not null, job_id uuid not null, batch_no integer not null check(batch_no>=-1),
 payload jsonb not null, created_at timestamptz not null default now(),
 primary key(owner_id,job_id,batch_no)
);
alter table public.wf_dms_import_batches enable row level security;
revoke all on public.wf_dms_import_batches from public,anon,authenticated;
grant select,insert,delete on public.wf_dms_import_batches to authenticated;
create policy wf_dms_batches_admin_owner on public.wf_dms_import_batches for all to authenticated
 using (owner_id=(select auth.uid()) and (select public.is_op_admin()))
 with check (owner_id=(select auth.uid()) and (select public.is_op_admin()));
create function public.wf_stage_dms_batch(p_job uuid,p_batch integer,p_orders jsonb)
returns integer language plpgsql security invoker set search_path='' as $$
declare facts jsonb; prior jsonb;
begin
 if not public.is_op_admin() or auth.uid() is null then raise exception 'OP admin only'; end if;
 if p_job is null or p_batch is null or p_batch<0 or p_batch>=2000 or jsonb_typeof(p_orders) is distinct from 'array' then raise exception 'Invalid batch'; end if;
 if jsonb_array_length(p_orders) not between 1 and 500 then raise exception 'Invalid batch size'; end if;
 if exists(select 1 from jsonb_to_recordset(p_orders) x(order_id text) where nullif(trim(order_id),'') is null) then raise exception 'Invalid order ID'; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_job::text,82499));
 if p_batch=0 then delete from public.wf_dms_import_batches where owner_id=auth.uid() and job_id<>p_job and created_at<now()-interval '1 day'; end if;
 if exists(select 1 from public.wf_dms_import_batches where owner_id=auth.uid() and job_id=p_job and batch_no=-1) then raise exception 'Import already committed'; end if;
 select jsonb_agg(jsonb_build_object('order_id',encode(sha256(convert_to(trim(x.order_id),'UTF8')),'hex'),'source_day',x.source_day,'restaurant_id',x.restaurant_id,'promised_min',x.promised_min,'promised_15',x.promised_15,'actual_day',x.actual_day,'actual_min',x.actual_min,'is_third',x.is_third,'placed_day',x.placed_day,'placed_min',x.placed_min,'d25_hit',x.d25_hit) order by x.order_id) into facts
 from jsonb_to_recordset(p_orders) x(order_id text,source_day date,restaurant_id bigint,promised_min integer,promised_15 integer,actual_day date,actual_min integer,is_third boolean,placed_day date,placed_min integer,d25_hit boolean);
 select payload into prior from public.wf_dms_import_batches where owner_id=auth.uid() and job_id=p_job and batch_no=p_batch;
 if found then
   if prior is distinct from facts then raise exception 'Batch retry differs'; end if;
 else
   insert into public.wf_dms_import_batches(owner_id,job_id,batch_no,payload) values(auth.uid(),p_job,p_batch,facts);
 end if;
 return jsonb_array_length(facts);
end;
$$;
revoke all on function public.wf_stage_dms_batch(uuid,integer,jsonb) from public,anon,authenticated;
grant execute on function public.wf_stage_dms_batch(uuid,integer,jsonb) to authenticated;
CREATE FUNCTION public.wf_commit_dms_batches(p_job uuid, p_dates date[], p_expected jsonb, p_batches integer, p_total integer, p_has_d25 boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
 SET statement_timeout TO '55s'
 SET enable_nestloop TO 'off'
AS $function$
declare
  impacted_actual date[];
  impacted_d25 date[];
  pending_actual date[];
  pending_d25 date[];
  n integer;
  p_orders jsonb;
  receipt jsonb;
  verified jsonb;
  existing_count integer;
begin
  if not public.is_op_admin() then raise exception 'OP admin only'; end if;
  if p_job is null or p_total is null or p_total<1 or p_batches is null or p_batches<1 or p_batches>2000 or jsonb_typeof(p_expected) is distinct from 'object' then raise exception 'Invalid import manifest'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_job::text, 82499));
  select payload into receipt from public.wf_dms_import_batches where owner_id=auth.uid() and job_id=p_job and batch_no=-1;
  if found then
    if receipt->'expected' is distinct from p_expected or (receipt->>'orders')::integer<>p_total or (receipt->>'has_d25')::boolean is distinct from p_has_d25 then raise exception 'Import receipt manifest differs'; end if;
    return receipt;
  end if;
  if (select count(*) from public.wf_dms_import_batches where owner_id=auth.uid() and job_id=p_job and batch_no>=0)<>p_batches
     or exists(select 1 from generate_series(0,p_batches-1) i where not exists(select 1 from public.wf_dms_import_batches b where b.owner_id=auth.uid() and b.job_id=p_job and b.batch_no=i))
     then raise exception 'Incomplete upload batches'; end if;
  select jsonb_agg(x.order_fact order by b.batch_no,x.ord) into p_orders from public.wf_dms_import_batches b cross join lateral jsonb_array_elements(b.payload) with ordinality x(order_fact,ord) where b.owner_id=auth.uid() and b.job_id=p_job and b.batch_no>=0;
  if jsonb_array_length(p_orders)<>p_total then raise exception 'Staged order count mismatch'; end if;
  if (select jsonb_object_agg(q.source_day::text,q.n) from (select source_day,count(*) n from jsonb_to_recordset(p_orders) x(source_day date) group by source_day) q) is distinct from p_expected then raise exception 'Staged date counts mismatch'; end if;
  if coalesce(cardinality(p_dates),0)=0 or jsonb_typeof(p_orders) is distinct from 'array' or p_has_d25 is null then raise exception 'Invalid import payload'; end if;
  perform pg_catalog.pg_advisory_xact_lock(82499213);
  select count(*) into n from jsonb_to_recordset(p_orders) as x(order_id text,source_day date,restaurant_id bigint,promised_min integer,promised_15 integer,actual_day date,actual_min integer,is_third boolean,placed_day date,placed_min integer,d25_hit boolean);
  if n=0 or exists(select 1 from unnest(p_dates) d where d is null or not exists(select 1 from jsonb_to_recordset(p_orders) as x(source_day date) where x.source_day=d)) then raise exception 'Each source day must contain recognized orders'; end if;
  if exists(select 1 from jsonb_to_recordset(p_orders) as x(order_id text,source_day date) where nullif(trim(order_id),'') is null or source_day is null or not(source_day=any(p_dates))) then raise exception 'Invalid order ID or source date'; end if;
  if exists(select 1 from jsonb_to_recordset(p_orders) as x(order_id text) group by trim(order_id) having count(*)>1) then raise exception 'Duplicate order IDs in payload'; end if;
  if exists(select 1 from jsonb_to_recordset(p_orders) as x(order_id text) join public.wf_import_order o on o.order_hash=x.order_id where not(o.source_day=any(p_dates))) then raise exception 'Order ID already belongs to another source date; import both complete dates to reconcile'; end if;
  if not p_has_d25 and exists(select 1 from public.wf_import_source_day where source_day=any(p_dates) and has_d25) then raise exception 'Previously imported D25 data exists; include the D25 column on replacement'; end if;
  select array(select distinct d from (select unnest(p_dates) d union all select actual_day from public.wf_import_order where source_day=any(p_dates) union all select actual_day from jsonb_to_recordset(p_orders) as x(actual_day date)) q where d is not null) into impacted_actual;
  select array(select distinct d from (select unnest(p_dates) d union all select placed_day from public.wf_import_order where source_day=any(p_dates) and d25_hit is not null union all select placed_day from jsonb_to_recordset(p_orders) as x(placed_day date,d25_hit boolean) where d25_hit is not null) q where d is not null) into impacted_d25;
  insert into public.wf_import_source_day(source_day,has_d25) select distinct d,p_has_d25 from unnest(p_dates) d on conflict(source_day) do update set has_d25=excluded.has_d25 where wf_import_source_day.has_d25 is distinct from excluded.has_d25;
  select count(*) into existing_count from public.wf_import_order o join jsonb_to_recordset(p_orders) x(order_id text) on o.order_hash=x.order_id;
  delete from public.wf_import_order where source_day=any(p_dates);
  insert into public.wf_import_order
  select order_id,source_day,restaurant_id,promised_min,promised_15,actual_day,actual_min,is_third,placed_day,placed_min,case when p_has_d25 then d25_hit end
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
  left join public.wf_tc old on (old.date,old.restaurant_id,old.minute)=(st.date,st.restaurant_id,m)
  where (old.self_tc,old.third_tc) is distinct from (coalesce(a.s,0),coalesce(a.t,0))
  on conflict(date,restaurant_id,minute) do update set self_tc=excluded.self_tc,third_tc=excluded.third_tc where (wf_tc.self_tc,wf_tc.third_tc) is distinct from (excluded.self_tc,excluded.third_tc);
  with stores as (
    select distinct date,restaurant_id from public.wf_tc where date=any(p_dates)
    union select date,restaurant_id from public.wf_tc15 where date=any(p_dates)
  ), agg as (
    select source_day,restaurant_id,promised_15,count(*) filter(where not is_third)::int s,count(*) filter(where is_third)::int t from public.wf_import_order where source_day=any(p_dates) group by 1,2,3
  )
  insert into public.wf_tc15(date,restaurant_id,minute,self_tc,third_tc)
  select st.date,st.restaurant_id,m,coalesce(a.s,0),coalesce(a.t,0) from stores st cross join generate_series(0,1440,15) m left join agg a on a.source_day=st.date and a.restaurant_id=st.restaurant_id and a.promised_15=m
  left join public.wf_tc15 old on (old.date,old.restaurant_id,old.minute)=(st.date,st.restaurant_id,m)
  where (old.self_tc,old.third_tc) is distinct from (coalesce(a.s,0),coalesce(a.t,0))
  on conflict(date,restaurant_id,minute) do update set self_tc=excluded.self_tc,third_tc=excluded.third_tc where (wf_tc15.self_tc,wf_tc15.third_tc) is distinct from (excluded.self_tc,excluded.third_tc);
  -- Only recompute actual/D25 where a complete source snapshot exists. Never
  -- zero or add to an old aggregate whose individual orders are unknown.
  with agg as materialized (
    select actual_day,restaurant_id,actual_min,count(*) filter(where not is_third)::int s,count(*) filter(where is_third)::int t from public.wf_import_order where actual_day=any(impacted_actual) group by 1,2,3
  ), target as materialized (
    select w.date,w.restaurant_id,w.minute,coalesce(a.s,0) s,coalesce(a.t,0) t from public.wf_tc w join public.wf_import_source_day d on d.source_day=w.date left join agg a on a.actual_day=w.date and a.restaurant_id=w.restaurant_id and a.actual_min=w.minute where w.date=any(impacted_actual)
  )
  update public.wf_tc w set actual_self_tc=t.s,actual_third_tc=t.t from target t where w.date=any(impacted_actual) and (w.date,w.restaurant_id,w.minute)=(t.date,t.restaurant_id,t.minute) and (w.actual_self_tc,w.actual_third_tc) is distinct from (t.s,t.t);
  if p_has_d25 then
    with agg as materialized (
      select placed_day,restaurant_id,placed_min,count(*) filter(where not is_third)::int s,count(*) filter(where not is_third and d25_hit)::int sh,count(*) filter(where is_third)::int t,count(*) filter(where is_third and d25_hit)::int th from public.wf_import_order where placed_day=any(impacted_d25) and d25_hit is not null group by 1,2,3
    ), target as materialized (
      select w.date,w.restaurant_id,w.minute,coalesce(a.s,0) s,coalesce(a.sh,0) sh,coalesce(a.t,0) t,coalesce(a.th,0) th from public.wf_tc w join public.wf_import_source_day d on d.source_day=w.date and d.has_d25 left join agg a on a.placed_day=w.date and a.restaurant_id=w.restaurant_id and a.placed_min=w.minute where w.date=any(impacted_d25)
    )
    update public.wf_tc w set self_d25_tc=t.s,self_d25_hit=t.sh,third_d25_tc=t.t,third_d25_hit=t.th from target t where w.date=any(impacted_d25) and (w.date,w.restaurant_id,w.minute)=(t.date,t.restaurant_id,t.minute) and (w.self_d25_tc,w.self_d25_hit,w.third_d25_tc,w.third_d25_hit) is distinct from (t.s,t.sh,t.t,t.th);
  end if;
  select array(select distinct x from unnest(impacted_actual) x where not exists(select 1 from public.wf_import_source_day d where d.source_day=x) order by x) into pending_actual;
  select array(select distinct x from unnest(impacted_d25) x where not exists(select 1 from public.wf_import_source_day d where d.source_day=x and d.has_d25) order by x) into pending_d25;
  -- Verify source index, 30-minute and 15-minute planned totals before commit.
  select jsonb_object_agg(d::text,jsonb_build_object('orders',o.n,'tc30',t.n,'tc15',f.n)) into verified
  from (select distinct unnest(p_dates) d) dates
  cross join lateral (select count(*) n from public.wf_import_order where source_day=d) o
  cross join lateral (select coalesce(sum(self_tc+third_tc),0) n from public.wf_tc where date=d) t
  cross join lateral (select coalesce(sum(self_tc+third_tc),0) n from public.wf_tc15 where date=d) f;
  if exists(select 1 from jsonb_each(verified) v where (v.value->>'orders')::bigint is distinct from (p_expected->>v.key)::bigint or (v.value->>'tc30')::bigint is distinct from (p_expected->>v.key)::bigint or (v.value->>'tc15')::bigint is distinct from (p_expected->>v.key)::bigint) then raise exception 'Database verification mismatch, no snapshot committed'; end if;
  receipt:=jsonb_build_object('orders',n,'new_orders',n-existing_count,'existing_orders',existing_count,'verified',verified,'expected',p_expected,'has_d25',p_has_d25,'pending_actual',pending_actual,'pending_d25',pending_d25);
  delete from public.wf_dms_import_batches where owner_id=auth.uid() and job_id=p_job;
  insert into public.wf_dms_import_batches(owner_id,job_id,batch_no,payload) values(auth.uid(),p_job,-1,receipt);
  return receipt;
end;
$function$;
revoke all on function public.wf_commit_dms_batches(uuid,date[],jsonb,integer,integer,boolean) from public,anon,authenticated;
grant execute on function public.wf_commit_dms_batches(uuid,date[],jsonb,integer,integer,boolean) to authenticated;
notify pgrst, 'reload schema';
