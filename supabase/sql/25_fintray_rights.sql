-- Quot3 shared notebook - 25: the FinTray seat right   (Phase 324, Milestone 27; API_CONTRACTS.md M27-7, M27-8)
-- Safe to run more than once. Run after 24, in each COMPANY project (never on the master). NEVER RUN from the sandbox: "works on Supabase" is a
-- standing gap until the owner runs the checklist item in docs/SUPABASE_MIGRATIONS.md. Never edit this file after the owner has run it.
--
-- Adds the 12th phone-rights key, seeFintray, to the two helpers of file 23. Nothing else changes:
--   - qt_rights_norm  : the same eleven keys as file 23 plus 'seeFintray' (a real boolean; anything but a stored JSON true is false).
--   - qt_rights_flags : seat 1 gets 'seeFintray', true; any other seat reads its row, so a row stored BEFORE this file (no key) reads false.
-- File 23's seeding insert is NOT repeated (it only runs while the table is empty, and an old row simply lacks the key = OFF).
-- qt_seat_rights_get / _list / _set already call qt_rights_norm, so they return and store twelve keys with no other change; a set that
-- grants or removes seeFintray rings the doorbell exactly as file 23 does for any flag change.
-- qt_fintray_allowed (file 24) reads sn_seat_rights.flags -> 'seeFintray' itself, so the server filter starts using the stored flag as soon as it exists.
-- Do NOT re-run file 23 after this one: it would put the eleven-key helpers back (run 25 again if you did).

-- 1. the normaliser: twelve keys
create or replace function public.qt_rights_norm(p_flags jsonb)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select pg_catalog.jsonb_build_object(
    'seeAddress',    coalesce(p_flags -> 'seeAddress'    = 'true'::pg_catalog.jsonb, false),
    'seeContact',    coalesce(p_flags -> 'seeContact'    = 'true'::pg_catalog.jsonb, false),
    'seePriceList',  coalesce(p_flags -> 'seePriceList'  = 'true'::pg_catalog.jsonb, false),
    'seeSales',      coalesce(p_flags -> 'seeSales'      = 'true'::pg_catalog.jsonb, false),
    'seePayments',   coalesce(p_flags -> 'seePayments'   = 'true'::pg_catalog.jsonb, false),
    'shareBills',    coalesce(p_flags -> 'shareBills'    = 'true'::pg_catalog.jsonb, false),
    'exportData',    coalesce(p_flags -> 'exportData'    = 'true'::pg_catalog.jsonb, false),
    'deleteBills',   coalesce(p_flags -> 'deleteBills'   = 'true'::pg_catalog.jsonb, false),
    'editOldBills',  coalesce(p_flags -> 'editOldBills'  = 'true'::pg_catalog.jsonb, false),
    'editCustomers', coalesce(p_flags -> 'editCustomers' = 'true'::pg_catalog.jsonb, false),
    'editPayments',  coalesce(p_flags -> 'editPayments'  = 'true'::pg_catalog.jsonb, false),
    'seeFintray',    coalesce(p_flags -> 'seeFintray'    = 'true'::pg_catalog.jsonb, false))
$$;

-- 2. the flags of a seat: seat 1 = all twelve true always; another seat = its row, normalised; no row = all false
create or replace function public.qt_rights_flags(p_org uuid, p_seat int)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_row jsonb;
begin
  if p_seat = 1 then
    return public.qt_rights_norm(pg_catalog.jsonb_build_object(
      'seeAddress', true, 'seeContact', true, 'seePriceList', true, 'seeSales', true, 'seePayments', true, 'shareBills', true,
      'exportData', true, 'deleteBills', true, 'editOldBills', true, 'editCustomers', true, 'editPayments', true, 'seeFintray', true));
  end if;
  select r.flags into v_row from public.sn_seat_rights r where r.org_id = p_org and r.seat_no = p_seat;
  return public.qt_rights_norm(coalesce(v_row, '{}'::pg_catalog.jsonb));
end
$$;

-- 3. grants: internal helpers, not callable by the app (the same as file 23)
revoke all on function public.qt_rights_norm(jsonb) from public, anon, authenticated;
revoke all on function public.qt_rights_flags(uuid, int) from public, anon, authenticated;
