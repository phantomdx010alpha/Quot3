import { describe, expect, it } from 'vitest'
import { PUSH_BODY_AWAY, PUSH_BODY_TXN, buildFcmMessage, classifyFcmStatus, fintrayTag, isRecId, parseServiceAccountKey, routeForPushData } from '../pushMessage'

// Phase 326 (M27-13): pure push helpers. Invented ids and keys only.
const ID = '0a1b2c3d-1111-4222-8333-444455556666'

describe('buildFcmMessage', () => {
  it('a transaction message is generic, tagged and collapsible; it carries no amount or name', () => {
    const m = buildFcmMessage({ token: 'tok-'.padEnd(30, 'x'), kind: 'txn', recId: ID.toUpperCase() })
    expect(m.message.notification.body).toBe(PUSH_BODY_TXN)
    expect(m.message.data).toEqual({ kind: 'txn', recId: ID })
    expect(m.message.android.notification.tag).toBe(fintrayTag(ID))
    expect(m.message.android.collapse_key).toBe('fintray')
    expect(m.message.android.priority).toBe('HIGH')
    expect(JSON.stringify(m)).not.toMatch(/amount|\u20B9|rupee/i)
  })
  it('an away summary has no id and no tag; a txn with a bad id falls back to the summary', () => {
    const a = buildFcmMessage({ token: 'tok-'.padEnd(30, 'x'), kind: 'away' })
    expect(a.message.notification.body).toBe(PUSH_BODY_AWAY)
    expect(a.message.data).toEqual({ kind: 'away' })
    expect(a.message.android.notification.tag).toBeUndefined()
    expect(buildFcmMessage({ token: 'tok-'.padEnd(30, 'x'), kind: 'txn', recId: 'not-an-id' }).message.data).toEqual({ kind: 'away' })
  })
  it('the tag is the same for the same record on every PC', () => {
    expect(fintrayTag(ID)).toBe(fintrayTag(ID.toUpperCase()))
    expect(fintrayTag(ID)).toMatch(/^fintray-[0-9a-f]{16}$/)
  })
})

describe('routeForPushData', () => {
  it('opens the transaction for a good id, Today for anything else (hostile data never opens a stranger page)', () => {
    expect(routeForPushData({ recId: ID.toUpperCase() })).toBe(`#/fintray/txn/${ID}`)
    for (const bad of [null, undefined, {}, { recId: '../../etc' }, { recId: `${ID}/x` }, { recId: 5 as unknown as string }]) expect(routeForPushData(bad as never)).toBe('#/fintray')
    expect(isRecId(ID)).toBe(true)
  })
})

describe('parseServiceAccountKey', () => {
  const good = { type: 'service_account', project_id: 'demo-project-1', client_email: 'a@demo-project-1.iam.gserviceaccount.com', private_key: '-----BEGIN PRIVATE KEY-----\nabc\n-----END PRIVATE KEY-----\n' }
  it('accepts a service-account file and nothing else', () => {
    const r = parseServiceAccountKey(JSON.stringify(good))
    expect(r.ok && r.key.projectId).toBe('demo-project-1')
    expect(parseServiceAccountKey('not json').ok).toBe(false)
    expect(parseServiceAccountKey(JSON.stringify({ ...good, type: 'authorized_user' })).ok).toBe(false)
    expect(parseServiceAccountKey(JSON.stringify({ ...good, private_key: 'nope' })).ok).toBe(false)
    expect(parseServiceAccountKey(JSON.stringify({ ...good, client_email: 'x' })).ok).toBe(false)
  })
  it('a refusal never echoes the key', () => {
    const r = parseServiceAccountKey(JSON.stringify({ ...good, private_key: 'SECRET-MATERIAL' }))
    expect(r.ok).toBe(false)
    expect(JSON.stringify(r)).not.toContain('SECRET-MATERIAL')
  })
})

describe('classifyFcmStatus (M27-13 error table)', () => {
  it('maps statuses', () => {
    expect(classifyFcmStatus(404, '')).toBe('dead_token')
    expect(classifyFcmStatus(400, 'INVALID_ARGUMENT')).toBe('dead_token')
    expect(classifyFcmStatus(400, 'something else')).toBe('drop')
    expect(classifyFcmStatus(401, '')).toBe('auth')
    expect(classifyFcmStatus(403, '')).toBe('auth')
    expect(classifyFcmStatus(429, '')).toBe('retry')
    expect(classifyFcmStatus(503, '')).toBe('retry')
    expect(classifyFcmStatus(410, 'UNREGISTERED')).toBe('dead_token')
    expect(classifyFcmStatus(418, '')).toBe('drop')
  })
})
