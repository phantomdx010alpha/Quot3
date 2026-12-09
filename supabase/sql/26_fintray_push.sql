-- Quot3 shared notebook - 26: FinTray push tokens   (Phase 326, Milestone 27; API_CONTRACTS.md M27-8, M27-9, M27-13)
-- Safe to run more than once. Run AFTER 24 and 25, in each COMPANY project (never on the master). NEVER RUN from the sandbox: "works on
-- Supabase" is a standing gap until the owner runs the checklist item in docs/SUPABASE_MIGRATIONS.md. Never edit this file after the owner ran it.
--
-- What it adds (nothing else changes; no existing function is touched):
--   1. public.sn_push_tokens  : one row per (organisation, seat, token). The token is a Firebase device token (a phone id, not a person's
--      data). RLS on, no policy, every direct grant revoked: the app reaches it only through the four functions below.
--   2. qt_push_token_set    : a seat WITH seeFintray registers (or refreshes) its token; a seat WITHOUT it has its tokens removed and
--      gets Q3P03 (fintray_not_allowed). Keeps the newest 5 per seat.
--   3. qt_push_token_delete : a seat removes one of its OWN tokens (flag turned off, sign-out, uninstall path).
--   4. qt_push_token_list   : an allowed caller (an exe that sends) gets the tokens of seats whose seeFintray is true RIGHT NOW (seat 1 counts
--      as always allowed). At most 200. A seat whose right was removed is never listed, even if a stale token is still stored.
--   5. qt_push_token_prune  : an allowed caller deletes dead tokens inside its own organisation. At most 100 per call.
-- token_hash = sha256 (hex) of the token, computed here, so a token is never a key and never compared in clear text by a client.
-- Error code Q3P03 (fintray_not_allowed) is the one introduced by file 24. Invalid input = Q3I01 (as in file 23).

-- 1. table
create table if not exists public.sn_push_tokens (
  org_id        uuid        not null,
  seat_no       int         not null check (seat_no between 1 and 50),
  token_hash    text        not null,
  token         text        not null check (char_length(token) between 20 and 4096),
  device_label  text        not null default '' check (char_length(device_label) <= 40),
  app_ver       text        not null default '' check (char_length(app_ver) <= 40),
  created_at    timestamptz not null default now(),
  last_seen_at  timestamptz not null default now(),
  primary key (org_id, seat_no, token_hash),
  -- a removed seat takes its tokens with it
  foreign key (org_id, seat_no) references public.sn_members (org_id, seat_no) on delete cascade
);
alter table public.sn_push_tokens enable row level security;
revoke all on table public.sn_push_tokens from public, anon, authenticated;

-- 2. qt_push_token_set
create or replace function public.qt_push_token_set(p_license text, p_token text, p_device_label text default '', p_app_ver text default '')
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org  uuid := public.sn_member_org(p_license, null);
  v_seat int  := public.qt_price_seat();
  v_hash text;
begin
  if p_token is null or pg_catalog.char_length(p_token) < 20 or pg_catalog.char_length(p_token) > 4096 then
    raise exception 'invalid_input' using errcode = 'Q3I01';
  end if;
  if not public.qt_fintray_allowed(v_org, v_seat) then
    -- the right is off: this seat keeps no token, and is told so
    delete from public.sn_push_tokens where org_id = v_org and seat_no = v_seat;
    raise exception 'fintray_not_allowed' using errcode = 'Q3P03';
  end if;
  v_hash := pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(p_token, 'UTF8')), 'hex');
  insert into public.sn_push_tokens (org_id, seat_no, token_hash, token, device_label, app_ver)
  values (v_org, v_seat, v_hash, p_token, pg_catalog.left(coalesce(p_device_label, ''), 40), pg_catalog.left(coalesce(p_app_ver, ''), 40))
  on conflict (org_id, seat_no, token_hash)
  do update set last_seen_at = now(), device_label = excluded.device_label, app_ver = excluded.app_ver, token = excluded.token;
  -- keep the newest 5 tokens of this seat
  delete from public.sn_push_tokens t
   where t.org_id = v_org and t.seat_no = v_seat
     and t.token_hash not in (
       select x.token_hash from public.sn_push_tokens x
        where x.org_id = v_org and x.seat_no = v_seat
        order by x.last_seen_at desc, x.created_at desc
        limit 5);
  return pg_catalog.jsonb_build_object('ok', true);
end;
$$;

-- 3. qt_push_token_delete (own tokens only; works even when the right is already off)
create or replace function public.qt_push_token_delete(p_license text, p_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org  uuid := public.sn_member_org(p_license, null);
  v_seat int  := public.qt_price_seat();
  v_hash text;
begin
  if p_token is null or pg_catalog.char_length(p_token) < 1 or pg_catalog.char_length(p_token) > 4096 then
    raise exception 'invalid_input' using errcode = 'Q3I01';
  end if;
  v_hash := pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(p_token, 'UTF8')), 'hex');
  delete from public.sn_push_tokens where org_id = v_org and seat_no = v_seat and token_hash = v_hash;
  return pg_catalog.jsonb_build_object('ok', true);
end;
$$;

-- 4. qt_push_token_list (an allowed caller; only seats whose flag is true now)
create or replace function public.qt_push_token_list(p_license text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_org  uuid := public.sn_member_org(p_license, null);
  v_out  jsonb;
begin
  if not public.qt_fintray_allowed(v_org, public.qt_price_seat()) then
    raise exception 'fintray_not_allowed' using errcode = 'Q3P03';
  end if;
  select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('token', s.token, 'seat_no', s.seat_no)), '[]'::pg_catalog.jsonb)
    into v_out
    from (
      select t.token, t.seat_no
        from public.sn_push_tokens t
       where t.org_id = v_org
         and public.qt_fintray_allowed(v_org, t.seat_no)
       order by t.last_seen_at desc
       limit 200) s;
  return v_out;
end;
$$;

-- 5. qt_push_token_prune (an allowed caller; dead tokens of its own organisation)
create or replace function public.qt_push_token_prune(p_license text, p_tokens text[])
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := public.sn_member_org(p_license, null);
  v_n   int;
begin
  if not public.qt_fintray_allowed(v_org, public.qt_price_seat()) then
    raise exception 'fintray_not_allowed' using errcode = 'Q3P03';
  end if;
  if p_tokens is null or pg_catalog.cardinality(p_tokens) > 100 then
    raise exception 'invalid_input' using errcode = 'Q3I01';
  end if;
  delete from public.sn_push_tokens t where t.org_id = v_org and t.token = any (p_tokens);
  get diagnostics v_n = row_count;
  return pg_catalog.jsonb_build_object('deleted', v_n);
end;
$$;

-- 6. grants
revoke all on function public.qt_push_token_set(text, text, text, text)  from public, anon, authenticated;
revoke all on function public.qt_push_token_delete(text, text)           from public, anon, authenticated;
revoke all on function public.qt_push_token_list(text)                   from public, anon, authenticated;
revoke all on function public.qt_push_token_prune(text, text[])          from public, anon, authenticated;
grant execute on function public.qt_push_token_set(text, text, text, text) to authenticated;
grant execute on function public.qt_push_token_delete(text, text)          to authenticated;
grant execute on function public.qt_push_token_list(text)                  to authenticated;
grant execute on function public.qt_push_token_prune(text, text[])         to authenticated;
