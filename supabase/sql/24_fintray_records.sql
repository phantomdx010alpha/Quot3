-- Quot3 shared notebook - 24: FinTray records   (Phase 323, Milestone 27; API_CONTRACTS.md M27-6, M27-8, M27-9)
-- Safe to run more than once. Run after 23, in each COMPANY project (never on the master). NEVER RUN from the sandbox: "works on Supabase" is a
-- standing gap until the owner runs the checklist item in docs/SUPABASE_MIGRATIONS.md. Never edit this file after the owner has run it.
-- Do NOT re-run files 18, 19 or 20 after this one: they would narrow the kind list or drop the FinTray rules (run 24 again if you did).
--
--   1. The kind CHECKs of sn_records and sn_history gain fintray_txn and fintray_meta.
--   2. qt_fintray_allowed: seat 1 always; another seat only with a stored seeFintray = true (the flag itself arrives with file 25).
--   3. sn_push = the body of file 20 + the two kinds, no deletes of them, and the seeFintray refusal (Q3P03).
--   4. sn_pull = the body of file 15 but never returns the two kinds. qt_fintray_pull returns ONLY them, to an allowed seat.
--   sn_manifest is not widened: it still answers invalid_input for the FinTray kinds.

-- 1. kind CHECKs
alter table public.sn_records drop constraint if exists sn_records_kind_check;
alter table public.sn_records add constraint sn_records_kind_check
  check (kind in ('bill', 'party', 'party_merge', 'item_rule', 'price_tier', 'price_category', 'price_tab', 'price_row', 'fintray_txn', 'fintray_meta'));

alter table public.sn_history drop constraint if exists sn_history_kind_check;
alter table public.sn_history add constraint sn_history_kind_check
  check (kind in ('bill', 'party', 'party_merge', 'item_rule', 'price_tier', 'price_category', 'price_tab', 'price_row', 'fintray_txn', 'fintray_meta'));

-- 2. who may use FinTray sharing (internal)
create or replace function public.qt_fintray_allowed(p_org uuid, p_seat int)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(p_seat = 1, false)
      or coalesce((select r.flags -> 'seeFintray' = 'true'::pg_catalog.jsonb from public.sn_seat_rights r where r.org_id = p_org and r.seat_no = p_seat), false)
$$;

-- 3. sn_push
create or replace function public.sn_push(p_license text, p_branch_id uuid, p_items jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid;
  v_n int;
  v_i int;
  v_item jsonb;
  v_kind text;
  v_rec uuid;
  v_base int;
  v_payload jsonb;
  v_hash text;
  v_schema int;
  v_minr int;
  v_app text;
  v_edited timestamptz;
  v_deleted boolean;
  v_row public.sn_records%rowtype;
  v_outcome text;
  v_version int;
  v_seq bigint;
  v_wins boolean;
  v_changed boolean := false;
  v_seat int;
  v_flags jsonb;
  v_has_old boolean;
  v_req pg_catalog.text[];
  v_miss pg_catalog.text[];
  v_results jsonb := '[]'::pg_catalog.jsonb;
begin
  v_org := public.sn_member_org(p_license, p_branch_id);
  if p_items is null or pg_catalog.jsonb_typeof(p_items) <> 'array' then
    raise exception 'invalid_input' using errcode = 'Q3I01';
  end if;
  v_n := pg_catalog.jsonb_array_length(p_items);
  if v_n = 0 then
    raise exception 'invalid_input' using errcode = 'Q3I01';
  end if;
  if v_n > 200 then
    raise exception 'too_many' using errcode = 'Q3I03';
  end if;
  if pg_catalog.octet_length(p_items::text) > 8388608 then
    raise exception 'payload_too_large' using errcode = 'Q3R01';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('sn:' || v_org::text, 0));

  -- Phase 242: who is calling. The seat comes from auth.uid() (sn_members), never from the client.
  v_seat  := public.qt_price_seat();
  v_flags := public.qt_price_flags(v_org, v_seat);

  for v_i in 0..(v_n - 1) loop
    v_item := p_items -> v_i;
    begin
      if pg_catalog.jsonb_typeof(v_item) <> 'object' then
        raise exception 'invalid_input' using errcode = 'Q3I01';
      end if;
      v_kind    := v_item ->> 'kind';
      v_rec     := (v_item ->> 'rec_id')::uuid;
      v_base    := (v_item ->> 'base_version')::int;
      v_payload := v_item -> 'payload';
      v_hash    := v_item ->> 'payload_hash';
      v_schema  := coalesce((v_item ->> 'schema_ver')::int, 1);
      v_minr    := coalesce((v_item ->> 'min_reader_ver')::int, 1);
      v_app     := coalesce(v_item ->> 'app_ver', '');
      v_edited  := (v_item ->> 'edited_at')::timestamptz;
      v_deleted := coalesce((v_item ->> 'deleted')::boolean, false);
    exception
      when others then
        raise exception 'invalid_input' using errcode = 'Q3I01';
    end;
    if v_kind is null or v_kind not in ('bill', 'party', 'party_merge', 'item_rule', 'price_tier', 'price_category', 'price_tab', 'price_row', 'fintray_txn', 'fintray_meta')
       or (v_kind in ('fintray_txn', 'fintray_meta') and v_deleted)
       or v_rec is null or v_base is null or v_base < 0
       or v_payload is null or pg_catalog.jsonb_typeof(v_payload) <> 'object'
       or v_hash is null or pg_catalog.char_length(v_hash) not between 8 and 128
       or v_schema < 1 or v_minr < 1 or pg_catalog.char_length(v_app) > 40
       or v_edited is null then
      raise exception 'invalid_input' using errcode = 'Q3I01';
    end if;
    if pg_catalog.octet_length(v_payload::text) > 1048576 then
      raise exception 'payload_too_large' using errcode = 'Q3R01';
    end if;

    select * into v_row from public.sn_records r where r.org_id = v_org and r.kind = v_kind and r.rec_id = v_rec for update;
    v_has_old := found;

    -- Phase 242: Price List kinds need the seat's flags. Seat 1 is never refused. An idempotent resend (same hash) writes nothing, so it is not checked.
    -- A refused item writes nothing (no record, no history row) and does not stop the other items of the batch.
    if v_kind in ('price_tier', 'price_category', 'price_tab', 'price_row') and v_seat is distinct from 1
       and not (v_has_old and v_row.payload_hash = v_hash) then
      v_req := public.qt_price_required(v_kind, v_has_old, case when v_has_old then v_row.deleted else false end,
                                        case when v_has_old then v_row.payload else null end, v_payload, v_deleted);
      select coalesce(pg_catalog.array_agg(f.flag), '{}'::pg_catalog.text[]) into v_miss
        from pg_catalog.unnest(v_req) as f(flag)
       where coalesce(v_flags -> f.flag = 'true'::pg_catalog.jsonb, false) is not true;
      if pg_catalog.cardinality(v_miss) > 0 then
        v_results := v_results || pg_catalog.jsonb_build_object('kind', v_kind, 'rec_id', v_rec, 'outcome', 'refused', 'code', 'Q3P01',
                                                                 'missing', pg_catalog.to_jsonb(v_miss), 'version', 0, 'server_seq', 0);
        continue;
      end if;
    end if;

    -- Phase 323: FinTray kinds need the seat's seeFintray flag. Same shape as the Price List refusal: nothing is written, the batch goes on.
    if v_kind in ('fintray_txn', 'fintray_meta') and not public.qt_fintray_allowed(v_org, v_seat)
       and not (v_has_old and v_row.payload_hash = v_hash) then
      v_results := v_results || pg_catalog.jsonb_build_object('kind', v_kind, 'rec_id', v_rec, 'outcome', 'refused', 'code', 'Q3P03', 'reason', 'fintray_not_allowed',
                                                               'missing', pg_catalog.jsonb_build_array('seeFintray'), 'version', 0, 'server_seq', 0);
      continue;
    end if;

    if not v_has_old then
      insert into public.sn_records (org_id, kind, rec_id, version, deleted, payload, payload_hash, schema_ver, min_reader_ver, app_ver, edited_at, from_branch)
      values (v_org, v_kind, v_rec, 1, v_deleted, v_payload, v_hash, v_schema, v_minr, v_app, v_edited, p_branch_id)
      returning version, server_seq into v_version, v_seq;
      v_outcome := 'accepted';
      v_changed := true;

    elsif v_row.payload_hash = v_hash then
      v_outcome := 'noop';
      v_version := v_row.version;
      v_seq := v_row.server_seq;

    elsif v_base = v_row.version then
      perform public.sn_history_add(v_org, v_kind, v_rec, v_row.version, v_row.payload, v_row.from_branch, v_row.edited_at, 'superseded');
      update public.sn_records r
         set version = r.version + 1, server_seq = pg_catalog.nextval('public.sn_server_seq'), deleted = v_deleted, payload = v_payload,
             payload_hash = v_hash, schema_ver = v_schema, min_reader_ver = v_minr, app_ver = v_app, edited_at = v_edited,
             from_branch = p_branch_id, updated_at = pg_catalog.now()
       where r.org_id = v_org and r.kind = v_kind and r.rec_id = v_rec
      returning r.version, r.server_seq into v_version, v_seq;
      v_outcome := 'accepted';
      v_changed := true;

    else
      v_wins := v_edited > v_row.edited_at
                or (v_edited = v_row.edited_at and p_branch_id > coalesce(v_row.from_branch, '00000000-0000-0000-0000-000000000000'::uuid));
      if v_wins then
        perform public.sn_history_add(v_org, v_kind, v_rec, v_row.version, v_row.payload, v_row.from_branch, v_row.edited_at, 'conflict_loser');
        update public.sn_records r
           set version = r.version + 1, server_seq = pg_catalog.nextval('public.sn_server_seq'), deleted = v_deleted, payload = v_payload,
               payload_hash = v_hash, schema_ver = v_schema, min_reader_ver = v_minr, app_ver = v_app, edited_at = v_edited,
               from_branch = p_branch_id, updated_at = pg_catalog.now()
         where r.org_id = v_org and r.kind = v_kind and r.rec_id = v_rec
        returning r.version, r.server_seq into v_version, v_seq;
        v_outcome := 'won';
      else
        perform public.sn_history_add(v_org, v_kind, v_rec, v_base, v_payload, p_branch_id, v_edited, 'conflict_loser');
        update public.sn_records r
           set version = r.version + 1, server_seq = pg_catalog.nextval('public.sn_server_seq'), updated_at = pg_catalog.now()
         where r.org_id = v_org and r.kind = v_kind and r.rec_id = v_rec
        returning r.version, r.server_seq into v_version, v_seq;
        v_outcome := 'lost';
      end if;
      v_changed := true;
    end if;

    -- Phase 243: one activity-log entry per accepted or winning Price List change. Author = the seat of auth.uid(), never the client. A noop (same hash)
    -- and a lost conflict changed nothing, so they are not logged.
    if v_kind in ('price_tier', 'price_category', 'price_tab', 'price_row') and v_outcome in ('accepted', 'won') then
      perform public.qt_price_log_add(v_org, v_seat, p_branch_id, v_app, v_kind, v_rec, v_has_old,
                                      case when v_has_old then v_row.deleted else false end,
                                      case when v_has_old then v_row.payload else null end, v_payload, v_deleted);
    end if;

    v_results := v_results || pg_catalog.jsonb_build_object('kind', v_kind, 'rec_id', v_rec, 'outcome', v_outcome, 'version', v_version, 'server_seq', v_seq);
  end loop;

  if v_changed then
    insert into public.sn_ping (org_id, seq, at) values (v_org, 1, pg_catalog.now())
    on conflict (org_id) do update set seq = public.sn_ping.seq + 1, at = pg_catalog.now();
  end if;
  update public.sn_branches b set last_seen_at = pg_catalog.now() where b.branch_id = p_branch_id;
  return v_results;
end
$$;

-- 4. pulls
create or replace function public.sn_pull(p_license text, p_branch_id uuid, p_after_seq bigint default 0, p_limit int default 200)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := public.sn_member_org(p_license, p_branch_id);
  v_after bigint := coalesce(p_after_seq, 0);
  v_items jsonb := '[]'::pg_catalog.jsonb;
  v_n int := 0;
  v_bytes bigint := 0;
  v_size bigint;
  v_more boolean := false;
  r record;
begin
  if v_after < 0 or p_limit is null or p_limit not between 1 and 200 then
    raise exception 'invalid_input' using errcode = 'Q3I01';
  end if;
  for r in
    select x.kind, x.rec_id, x.version, x.server_seq, x.deleted, x.payload, x.payload_hash, x.schema_ver, x.min_reader_ver, x.app_ver, x.edited_at, x.from_branch
      from public.sn_records x
     where x.org_id = v_org and x.server_seq > v_after
       and x.kind not in ('fintray_txn', 'fintray_meta')
     order by x.server_seq
     limit p_limit + 1
  loop
    v_size := pg_catalog.octet_length(r.payload::text);
    if v_n >= p_limit or (v_n > 0 and v_bytes + v_size > 4194304) then
      v_more := true;
      exit;
    end if;
    v_items := v_items || pg_catalog.jsonb_build_object(
      'kind', r.kind, 'rec_id', r.rec_id, 'version', r.version, 'server_seq', r.server_seq, 'deleted', r.deleted,
      'payload', r.payload, 'payload_hash', r.payload_hash, 'schema_ver', r.schema_ver, 'min_reader_ver', r.min_reader_ver,
      'app_ver', r.app_ver, 'edited_at', r.edited_at, 'from_branch', r.from_branch
    );
    v_n := v_n + 1;
    v_bytes := v_bytes + v_size;
  end loop;
  update public.sn_branches b set last_seen_at = pg_catalog.now() where b.branch_id = p_branch_id;
  return pg_catalog.jsonb_build_object('items', v_items, 'has_more', v_more, 'server_time', pg_catalog.now());
end
$$;

create or replace function public.qt_fintray_pull(p_license text, p_branch_id uuid, p_after_seq bigint default 0, p_limit int default 200)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := public.sn_member_org(p_license, p_branch_id);
  v_after bigint := coalesce(p_after_seq, 0);
  v_items jsonb := '[]'::pg_catalog.jsonb;
  v_n int := 0;
  v_bytes bigint := 0;
  v_size bigint;
  v_more boolean := false;
  r record;
begin
  if not public.qt_fintray_allowed(v_org, public.qt_price_seat()) then
    raise exception 'fintray_not_allowed' using errcode = 'Q3P03';
  end if;
  if v_after < 0 or p_limit is null or p_limit not between 1 and 200 then
    raise exception 'invalid_input' using errcode = 'Q3I01';
  end if;
  for r in
    select x.kind, x.rec_id, x.version, x.server_seq, x.deleted, x.payload, x.payload_hash, x.schema_ver, x.min_reader_ver, x.app_ver, x.edited_at, x.from_branch
      from public.sn_records x
     where x.org_id = v_org and x.server_seq > v_after
       and x.kind in ('fintray_txn', 'fintray_meta')
     order by x.server_seq
     limit p_limit + 1
  loop
    v_size := pg_catalog.octet_length(r.payload::text);
    if v_n >= p_limit or (v_n > 0 and v_bytes + v_size > 4194304) then
      v_more := true;
      exit;
    end if;
    v_items := v_items || pg_catalog.jsonb_build_object(
      'kind', r.kind, 'rec_id', r.rec_id, 'version', r.version, 'server_seq', r.server_seq, 'deleted', r.deleted,
      'payload', r.payload, 'payload_hash', r.payload_hash, 'schema_ver', r.schema_ver, 'min_reader_ver', r.min_reader_ver,
      'app_ver', r.app_ver, 'edited_at', r.edited_at, 'from_branch', r.from_branch
    );
    v_n := v_n + 1;
    v_bytes := v_bytes + v_size;
  end loop;
  update public.sn_branches b set last_seen_at = pg_catalog.now() where b.branch_id = p_branch_id;
  return pg_catalog.jsonb_build_object('items', v_items, 'has_more', v_more, 'server_time', pg_catalog.now());
end
$$;

-- 5. grants
revoke all on function public.qt_fintray_allowed(uuid, int)                  from public, anon, authenticated;
revoke all on function public.sn_push(text, uuid, jsonb)                     from public, anon, authenticated;
revoke all on function public.sn_pull(text, uuid, bigint, int)               from public, anon, authenticated;
revoke all on function public.qt_fintray_pull(text, uuid, bigint, int)       from public, anon, authenticated;
grant execute on function public.sn_push(text, uuid, jsonb)                  to authenticated;
grant execute on function public.sn_pull(text, uuid, bigint, int)            to authenticated;
grant execute on function public.qt_fintray_pull(text, uuid, bigint, int)    to authenticated;
