import { afterEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const root = resolve(__dirname, '..', '..')

const asset = (name: string): { name: string; state: string } => ({ name, state: 'uploaded' })
const modernAssets = (v: string) => [asset('latest.yml'), asset(`Quot3-Setup-${v}.exe`), asset(`Quot3-Setup-${v}.exe.blockmap`)]
const legacyAssets = (v: string) => [asset('legacy.yml'), asset(`Quot3-Legacy-Setup-${v}.exe`), asset(`Quot3-Legacy-Setup-${v}.exe.blockmap`)]
const rel = (v: string, assets: ReturnType<typeof modernAssets>) => ({ tag_name: `v${v}`, draft: false, prerelease: false, body: 'schema: 12', published_at: '2026-12-18T00:00:00Z', assets })
// 0.1.77: modern only (before the legacy edition) · 0.1.78: both · 0.1.79: both · 0.1.80: legacy file missing (legacy job failed)
const FEED = [
  rel('0.1.80', modernAssets('0.1.80')),
  rel('0.1.79', [...modernAssets('0.1.79'), ...legacyAssets('0.1.79')]),
  rel('0.1.78', [...modernAssets('0.1.78'), ...legacyAssets('0.1.78')]),
  rel('0.1.77', modernAssets('0.1.77'))
]

async function load(legacy: boolean) {
  vi.resetModules()
  vi.doMock('../../src/shared/edition', () => ({
    IS_LEGACY: legacy,
    FEATURES: legacy ? { fintray: false, ai: false, games: false, effectThemes: false } : { fintray: true, ai: true, games: true, effectThemes: true }
  }))
  return { rb: await import('../../src/shared/rollback'), up: await import('../../src/shared/updater'), lu: await import('../../src/shared/legacyUpdate') }
}
afterEach(() => { vi.doUnmock('../../src/shared/edition') })

describe('modern edition: identical to before', () => {
  it('lists only releases with its own files, ignores the legacy ones, and is unaffected by their presence', async () => {
    const { rb } = await load(false)
    expect(rb.parseReleaseList(FEED, 'stable').map((r) => r.version)).toEqual(['0.1.80', '0.1.79', '0.1.78', '0.1.77'])
    // the same feed without any legacy asset gives the same list
    const noLegacy = FEED.map((r) => ({ ...r, assets: r.assets.filter((a) => !a.name.includes('Legacy') && a.name !== 'legacy.yml') }))
    expect(rb.parseReleaseList(noLegacy, 'stable')).toEqual(rb.parseReleaseList(FEED, 'stable'))
    // a release that holds ONLY legacy files is never offered
    expect(rb.parseReleaseList([rel('0.1.81', legacyAssets('0.1.81'))], 'stable')).toEqual([])
  })
  it('keeps latest / beta channels, Quot3-Setup names and the old sentence', async () => {
    const { rb, up } = await load(false)
    expect(up.updaterChannelName('stable')).toBe('latest')
    expect(up.updaterChannelName('beta')).toBe('beta')
    expect(up.buildUpdaterOptions({ kind: 'builtin' } as never, 'beta').allowPrerelease).toBe(true)
    expect(rb.installerNameOf('0.1.79')).toBe('Quot3-Setup-0.1.79.exe')
    expect(rb.channelFileOf('0.1.79')).toBe('latest.yml')
    expect(rb.channelFileOf('0.2.0-beta.1')).toBe('beta.yml')
    expect(up.friendlyUpdateError(new Error('HTTP 404 Not Found'))).toBe('No update information was found at the update address.')
  })
  it('shows no edition line in About', async () => {
    expect((await load(false)).lu.aboutEditionLine()).toBe('')
  })
})

describe('legacy edition', () => {
  it('lists only releases that carry legacy.yml AND the legacy installer, newest first', async () => {
    const { rb } = await load(true)
    expect(rb.parseReleaseList(FEED, 'stable').map((r) => r.version)).toEqual(['0.1.79', '0.1.78'])
    expect(rb.parseReleaseList([rel('0.1.81', modernAssets('0.1.81'))], 'stable')).toEqual([])
    // a half-uploaded legacy installer is not offered
    const half = rel('0.1.82', [asset('legacy.yml'), { name: 'Quot3-Legacy-Setup-0.1.82.exe', state: 'starter' }])
    expect(rb.parseReleaseList([half], 'stable')).toEqual([])
  })
  it('uses channel legacy for every check, never beta / latest, never a pre-release; downgrade only in the rollback options', async () => {
    const { rb, up } = await load(true)
    expect(up.updaterChannelName('stable')).toBe('legacy')
    expect(up.updaterChannelName('beta')).toBe('legacy')
    const o = up.buildUpdaterOptions({ kind: 'builtin' } as never, 'beta')
    expect(o).toMatchObject({ channel: 'legacy', allowPrerelease: false, allowDowngrade: false })
    const r = rb.buildRollbackOptions('0.1.78')
    expect(r).toMatchObject({ channel: 'legacy', allowDowngrade: true })
    expect(r.feed.url).toMatch(/\/v0\.1\.78\/$/)
    expect(rb.channelFileOf('0.1.78')).toBe('legacy.yml')
    expect(rb.installerNameOf('0.1.78')).toBe('Quot3-Legacy-Setup-0.1.78.exe')
  })
  it('says it in plain words when this release has no Windows 7 update, and shows the About line', async () => {
    const { up, lu } = await load(true)
    expect(up.friendlyUpdateError(new Error('Cannot find legacy.yml in the latest release artifacts (404)'))).toBe('There is no update for Windows 7 in this release.')
    expect(up.friendlyUpdateError(new Error('getaddrinfo ENOTFOUND github.com'))).toMatch(/No connection/)
    expect(lu.aboutEditionLine()).toMatch(/^Windows 7 edition\./)
    expect(lu.aboutEditionLine()).toMatch(/no longer supports Windows 7/)
  })
})

describe('the helpers answer both ways without a mock', () => {
  it('flag argument overrides the build default', async () => {
    const lu = await import('../../src/shared/legacyUpdate')
    expect(lu.updateChannelFor('latest', true)).toBe('legacy')
    expect(lu.updateChannelFor('latest', false)).toBe('latest')
    expect(lu.installerNameFor('1.2.3', true)).toBe('Quot3-Legacy-Setup-1.2.3.exe')
    expect(lu.installerNameFor('1.2.3', false)).toBe('Quot3-Setup-1.2.3.exe')
    expect(lu.allowPrereleaseFor(true, true)).toBe(false)
    expect(lu.allowPrereleaseFor(true, false)).toBe(true)
    expect(lu.noUpdateMessage(false)).toBe('')
  })
  it('the legacy installer prefix never matches a modern installer name and vice versa', async () => {
    const lu = await import('../../src/shared/legacyUpdate')
    expect(lu.installerNameFor('0.1.79', true)).not.toBe(lu.installerNameFor('0.1.79', false))
    expect(lu.installerNameFor('0.1.79', true).startsWith(lu.MODERN_INSTALLER_PREFIX)).toBe(false)
  })
  it('updaterPort keeps allowDowngrade false in configure() and true only in configureRollback()', () => {
    const s = readFileSync(resolve(root, 'src/main/services/updaterPort.ts'), 'utf8')
    expect(s).toMatch(/async configure\(o: UpdaterOptions\)[\s\S]*?u\.allowDowngrade = false/)
    expect(s).toMatch(/async configureRollback\(o: RollbackOptions\)[\s\S]*?u\.allowDowngrade = true/)
  })
})
