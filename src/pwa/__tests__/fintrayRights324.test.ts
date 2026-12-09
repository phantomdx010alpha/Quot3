import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { createSim, SIM_KEY, type Sim } from '../../main/sync/__tests__/sharedSim'
import { InMemorySharedTransport } from '../../main/sync/sharedTransport'
import { fintrayDataMustGo, publishSeatRights, setFintrayCleaner } from '../data/seatRights'
import { ALL_SEAT_RIGHTS, NO_SEAT_RIGHTS, SEAT_RIGHT_FLAGS, SEAT_RIGHTS_HONEST_LIMIT } from '../../shared/seatRights'
import { buildProfile, type ProfileInput } from '../ui/profileModel'

const EMPTY: ProfileInput = {
  version: '0.1.68', meta: { branchName: null, poPrefix: null, linked: false, lastExportAt: null }, seat: { seatNo: 2, flags: ALL_SEAT_RIGHTS, source: 'admin', checkedAt: null },
  priceFlags: null, counts: null, storage: null, selfCheck: null, engine: null, company: null, companyDefaultVersion: null, payments: null, writable: true
}
const profileGroupRowsFor = (flags: typeof ALL_SEAT_RIGHTS): { rows: Record<string, string>; note: string } => {
  const g = buildProfile({ ...EMPTY, seat: { ...EMPTY.seat, flags } }).groups.find((x) => x.id === 'rights')!
  return { rows: Object.fromEntries(g.rows.map((r) => [r.label, r.value])), note: g.note ?? '' }
}

// Phase 324 (M27-7 / M27-8): the 12th flag, SQL file 25 (static), the server filter reading the stored flag, and the phone's "flag turned off" rule. Invented data only.
const sims: Sim[] = []
afterEach(() => { sims.splice(0).forEach((s) => s.close()) })

describe('Phase 324 SQL file 25 (static; never run here)', () => {
  const src = readFileSync(join(__dirname, '../../../supabase/sql/25_fintray_rights.sql'), 'utf8')
  const fn = (name: string): string => { const i = src.indexOf(`function public.${name}(`); return src.slice(i, src.indexOf('\n$$;', i)) }
  it('the normaliser knows the eleven old keys plus seeFintray, each a real boolean, in the TypeScript order', () => {
    const n = fn('qt_rights_norm')
    const named = [...n.matchAll(/^\s+'(\w+)',\s+coalesce\(/gm)].map((m) => m[1])
    expect(named).toEqual([...SEAT_RIGHT_FLAGS])
    expect(n).toContain("'seeFintray',    coalesce(p_flags -> 'seeFintray'    = 'true'::pg_catalog.jsonb, false)")
    expect(n).toContain("set search_path = ''")
  })
  it('seat 1 gets seeFintray true; any other seat reads its row, so an old row without the key is OFF', () => {
    const f = fn('qt_rights_flags')
    expect(f).toContain('security definer')
    expect(f).toContain("set search_path = ''")
    expect(f).toMatch(/p_seat = 1/)
    for (const k of SEAT_RIGHT_FLAGS) expect(f, k).toContain(`'${k}', true`)
    expect(f).toContain('public.qt_rights_norm(coalesce(v_row')
  })
  it('only these two helpers are replaced: no seeding, no table change, no new grant, no policy, no service key', () => {
    expect(src.match(/create or replace function/g)).toHaveLength(2)
    expect(src).not.toMatch(/insert\s+into|create\s+table|alter\s+table|create\s+policy|service_role|\bto anon\b|delete from/i)
    expect(src).not.toMatch(/grant execute/i)
    expect(src).toMatch(/revoke all on function public\.qt_rights_norm\(jsonb\)\s+from public, anon, authenticated/)
    expect(src).toMatch(/revoke all on function public\.qt_rights_flags\(uuid, int\)\s+from public, anon, authenticated/)
  })
  it('file 23 was NOT edited: it still names exactly eleven keys and no FinTray', () => {
    const s23 = readFileSync(join(__dirname, '../../../supabase/sql/23_seat_rights.sql'), 'utf8')
    expect(s23).not.toContain('seeFintray')
  })
})

describe('Phase 324 the server filter follows the stored seeFintray flag', () => {
  it('seat 2 is refused with Q3P03 until seat 1 stores seeFintray = true, and refused again when it is removed', async () => {
    const sim = await createSim(); sims.push(sim)
    const seat1 = new InMemorySharedTransport(sim.server); await seat1.signIn({ email: 'seat1@example.com', password: 'pw1' })
    const seat2 = new InMemorySharedTransport(sim.server); await seat2.signIn({ email: 'seat2@example.com', password: 'pw2' })
    const pull2 = () => seat2.fintrayPull({ license: SIM_KEY, branchId: sim.bs[1]!.id, afterSeq: 0 })
    await expect(pull2()).rejects.toMatchObject({ kind: 'fintray_not_allowed' })
    const on = { ...NO_SEAT_RIGHTS, seeFintray: true }
    const saved = await seat1.seatRightsSet({ license: SIM_KEY, seatNo: 2, flags: on })
    expect(saved.flags.seeFintray).toBe(true)
    await expect(pull2()).resolves.toBeTruthy()
    await seat1.seatRightsSet({ license: SIM_KEY, seatNo: 2, flags: NO_SEAT_RIGHTS })
    await expect(pull2()).rejects.toMatchObject({ kind: 'fintray_not_allowed' })
  })
  it('seat 1 can always pull, and a seat that was seeded by SQL 23 (eleven keys) is OFF', async () => {
    const sim = await createSim(); sims.push(sim)
    sim.server.seedSeatRights(sim.orgId)
    const seat1 = new InMemorySharedTransport(sim.server); await seat1.signIn({ email: 'seat1@example.com', password: 'pw1' })
    const seat2 = new InMemorySharedTransport(sim.server); await seat2.signIn({ email: 'seat2@example.com', password: 'pw2' })
    await expect(seat1.fintrayPull({ license: SIM_KEY, branchId: sim.bs[0]!.id, afterSeq: 0 })).resolves.toBeTruthy()
    await expect(seat2.fintrayPull({ license: SIM_KEY, branchId: sim.bs[1]!.id, afterSeq: 0 })).rejects.toMatchObject({ kind: 'fintray_not_allowed' })
    expect((await seat2.seatRightsGet({ license: SIM_KEY })).flags).toEqual({ ...ALL_SEAT_RIGHTS, seeFintray: false })
  })
})

describe('Phase 324 the phone removes FinTray data when the right is off', () => {
  it('the pure rule: only a server-confirmed answer with the flag off removes data', () => {
    const on = { ...ALL_SEAT_RIGHTS }
    const off = { ...ALL_SEAT_RIGHTS, seeFintray: false }
    expect(fintrayDataMustGo({ flags: off, source: 'admin' })).toBe(true)
    expect(fintrayDataMustGo({ flags: off, source: 'default_staff' })).toBe(true)
    expect(fintrayDataMustGo({ flags: off, source: 'server_unaware' })).toBe(true)
    expect(fintrayDataMustGo({ flags: off, source: 'unknown_staff' })).toBe(false)
    expect(fintrayDataMustGo({ flags: off, source: 'cached_offline' })).toBe(false)
    expect(fintrayDataMustGo({ flags: on, source: 'admin' })).toBe(false)
    expect(fintrayDataMustGo({ flags: on, source: 'seat1' })).toBe(false)
  })
  it('publishing a server answer with the flag off runs the registered cleaner once; an unchanged answer and an offline answer do not', async () => {
    let runs = 0
    const off = setFintrayCleaner(() => { runs++ })
    publishSeatRights({ flags: { ...ALL_SEAT_RIGHTS }, source: 'admin', checkedAt: 'a1' })
    expect(runs).toBe(0)
    publishSeatRights({ flags: { ...ALL_SEAT_RIGHTS, seeFintray: false }, source: 'admin', checkedAt: 'a2' })
    expect(runs).toBe(1)
    publishSeatRights({ flags: { ...ALL_SEAT_RIGHTS, seeFintray: false }, source: 'admin', checkedAt: 'a2' })
    expect(runs).toBe(1)
    publishSeatRights({ flags: { ...ALL_SEAT_RIGHTS, seeFintray: false }, source: 'cached_offline', checkedAt: 'a3' })
    expect(runs).toBe(1)
    off()
    publishSeatRights({ flags: { ...ALL_SEAT_RIGHTS, seeFintray: false }, source: 'admin', checkedAt: 'a4' })
    expect(runs).toBe(1)
  })
  it('a cleaner that throws or rejects never breaks publishing', async () => {
    const off = setFintrayCleaner(() => { throw new Error('boom') })
    expect(() => publishSeatRights({ flags: { ...ALL_SEAT_RIGHTS, seeFintray: false }, source: 'admin', checkedAt: 'b1' })).not.toThrow()
    off()
    const off2 = setFintrayCleaner(() => Promise.reject(new Error('boom')))
    expect(() => publishSeatRights({ flags: { ...ALL_SEAT_RIGHTS, seeFintray: false }, source: 'admin', checkedAt: 'b2' })).not.toThrow()
    await Promise.resolve()
    off2()
  })
})

describe('Phase 324 words', () => {
  it('the phone Profile lists the FinTray right in plain words, Not allowed when OFF, and the limit sentence is there without "secure"', () => {
    const { rows, note } = profileGroupRowsFor({ ...ALL_SEAT_RIGHTS, seeFintray: false })
    expect(rows['See FinTray (bank alerts)']).toBe('Not allowed')
    expect(profileGroupRowsFor({ ...ALL_SEAT_RIGHTS }).rows['See FinTray (bank alerts)']).toBe('Allowed')
    expect(note).toContain(SEAT_RIGHTS_HONEST_LIMIT)
    expect(SEAT_RIGHTS_HONEST_LIMIT).not.toMatch(/secure|leak-proof|leakproof/i)
  })
})
