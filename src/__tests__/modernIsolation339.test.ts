import { describe, expect, it } from 'vitest'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

// Phase 339 (M28-F10 items 1, 2, 4): the MODERN edition must not be touched by the Windows 7 work. Fingerprints recorded at Phase 338;
// the release gate (Phase 340) may update the package.json fingerprint (the version number itself is excluded on purpose) and ONLY it.
const root = resolve(__dirname, '..', '..')
const text = (p: string): string => readFileSync(resolve(root, p), 'utf8').replace(/\r\n/g, '\n')
const sha = (t: string): string => createHash('sha256').update(t).digest('hex')
const sorted = (o: Record<string, string>): Record<string, string> => Object.fromEntries(Object.entries(o).sort(([a], [b]) => (a < b ? -1 : 1)))

describe('modern edition isolation (Phase 339)', () => {
  it('root package.json dependencies and devDependencies are unchanged (the version is not compared)', () => {
    const p = JSON.parse(text('package.json')) as { dependencies: Record<string, string>; devDependencies: Record<string, string> }
    expect(sha(JSON.stringify({ dependencies: sorted(p.dependencies), devDependencies: sorted(p.devDependencies) }))).toBe('78561c84748f07447caf163d4695f36d34da9414d8d48f2486a9b288585774df')
  })
  it.each([
    ['electron-builder.yml', 'a36c8d745af0d224246cbb14157057e24cc425c480f3e41afa9a40af1ddfac51'],
    ['electron.vite.config.ts', '50d8d8c2e1b0d04709fe62249a34eb97ff0905ebd250746391a46395c0d2412d'],
    ['vite.pwa.config.ts', '2aa5f0ac3665cfb59ea819a44e5641a34a5082ae387dd9915969e0764dd07470'],
    ['capacitor.config.ts', '77a1b551ea0f998ded71c2d42f7fa5c7b2207dc54a5ba517e95f593e9e7c7f91']
  ])('%s is byte-identical to the recorded fingerprint (line endings normalised)', (file, hash) => {
    expect(sha(text(file))).toBe(hash)
  })
  it('the modern edition values are the modern ones: edition flags, update channel, installer and channel file names', async () => {
    const ed = await import('../shared/edition')
    expect(ed.IS_LEGACY).toBe(false)
    expect(ed.FEATURES).toEqual({ fintray: true, ai: true, games: true, effectThemes: true })
    const rb = await import('../shared/rollback')
    expect(rb.installerNameOf('1.2.3')).toBe('Quot3-Setup-1.2.3.exe')
    expect(rb.channelFileOf('1.2.3')).toBe('latest.yml')
    const lu = await import('../shared/legacyUpdate')
    expect(lu.updateChannelFor('stable', false)).toBe('stable')
    expect(lu.installerNameFor('1.2.3', false)).toBe('Quot3-Setup-1.2.3.exe')
    expect(lu.allowPrereleaseFor(true, false)).toBe(true)
  })
  it('the modern feed ignores legacy assets: the same list with and without them', async () => {
    const rb = await import('../shared/rollback')
    const a = (name: string): { name: string; state: string } => ({ name, state: 'uploaded' })
    const modern = (v: string) => [a('latest.yml'), a(`Quot3-Setup-${v}.exe`), a(`Quot3-Setup-${v}.exe.blockmap`)]
    const legacy = (v: string) => [a('legacy.yml'), a(`Quot3-Legacy-Setup-${v}.exe`), a(`Quot3-Legacy-Setup-${v}.exe.blockmap`)]
    const rel = (v: string, assets: ReturnType<typeof modern>) => ({ tag_name: `v${v}`, draft: false, prerelease: false, body: 'schema: 12', published_at: '2026-12-18T00:00:00Z', assets })
    const without = [rel('0.1.79', modern('0.1.79')), rel('0.1.78', modern('0.1.78'))]
    const withLegacy = [rel('0.1.79', [...modern('0.1.79'), ...legacy('0.1.79')]), rel('0.1.78', [...modern('0.1.78'), ...legacy('0.1.78')])]
    const only = [rel('0.1.77', legacy('0.1.77'))]
    expect(rb.parseReleaseList(withLegacy, 'stable')).toEqual(rb.parseReleaseList(without, 'stable'))
    expect(rb.parseReleaseList(only, 'stable')).toEqual([])
  })
})
