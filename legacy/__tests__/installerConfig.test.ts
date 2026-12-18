import { describe, expect, it } from 'vitest'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

// Phase 337: static checks of legacy/electron-builder.yml and legacy/build/installer.nsh (text only; no installer is built or run).
const root = resolve(__dirname, '..', '..')
const read = (p: string): string => readFileSync(resolve(root, p), 'utf8').replace(/\r\n/g, '\n')
const yml = read('legacy/electron-builder.yml')
const nsh = read('legacy/build/installer.nsh')
// Only the live (non-comment) lines, so a comment can never satisfy or break an assertion.
const live = yml.split('\n').filter((l) => !/^\s*#/.test(l))
const text = live.join('\n')
const has = (re: RegExp): boolean => re.test(text)

describe('legacy/electron-builder.yml', () => {
  it('uses the frozen identity (M28-F5 / M28-F6)', () => {
    expect(has(/^appId: app\.quot3\.desktop\.legacy$/m)).toBe(true)
    expect(has(/^executableName: Quot3Legacy$/m)).toBe(true)
    expect(has(/^\s+shortcutName: Quot3 \(Windows 7\)$/m)).toBe(true)
    expect(has(/^\s+uninstallDisplayName: Quot3 \(Windows 7\)$/m)).toBe(true)
    expect(has(/^\s+artifactName: Quot3-Legacy-Setup-\$\{version\}\.\$\{ext\}$/m)).toBe(true)
    expect(has(/^productName: Quot3 Legacy$/m)).toBe(true)
  })
  it('is a per-user NSIS x64 installer with no admin prompt that runs after finish', () => {
    expect(has(/^\s+perMachine: false/m)).toBe(true)
    expect(has(/^\s+allowElevation: false/m)).toBe(true)
    expect(has(/^\s+oneClick: false/m)).toBe(true)
    expect(has(/^\s+runAfterFinish: true/m)).toBe(true)
    expect(has(/^\s+deleteAppDataOnUninstall: false/m)).toBe(true)
    expect(has(/^\s+include: build\/installer\.nsh$/m)).toBe(true)
    expect(has(/target: nsis\n\s+arch: x64/)).toBe(true)
  })
  it('publishes to the same GitHub repo on the legacy channel', () => {
    expect(has(/^publish:\n\s+provider: github\n\s+releaseType: release\n\s+channel: legacy$/m)).toBe(true)
  })
  it('pins Electron to the exact version of legacy/package.json', () => {
    const pkg = JSON.parse(read('legacy/package.json')) as { devDependencies: Record<string, string> }
    expect(has(/^electronVersion: 22\.3\.27$/m)).toBe(true)
    expect(pkg.devDependencies.electron).toBe('22.3.27')
  })
  it('ships no games, AI models or FinTray assets', () => {
    expect(text).not.toMatch(/games/i)
    expect(text).not.toMatch(/ai-models/i)
    expect(text).not.toMatch(/fintray/i)
    expect(text).not.toMatch(/onnxruntime|imapflow|mailparser|transformers|sharp/i)
    expect(has(/from: \.\.\/src\/main\/db\/migrations\n\s+to: migrations/)).toBe(true)
  })
  it('unpacks the Electron 22 engine and the print viewer, and never rebuilds natively', () => {
    expect(has(/asarUnpack:\n(\s+- .*\n)*\s+- "node_modules\/better-sqlite3\/build\/Release\/better_sqlite3\.node"/)).toBe(true)
    expect(has(/- "node_modules\/pdf-to-printer\/dist\/SumatraPDF-3\.4\.6-32\.exe"/)).toBe(true)
    expect(has(/^npmRebuild: false$/m)).toBe(true)
    expect(has(/^buildDependenciesFromSource: false$/m)).toBe(true)
    // the engine path matches where scripts/fetch-engine.mjs unpacks it
    expect(readFileSync(resolve(root, 'legacy/scripts/fetch-engine.mjs'), 'utf8')).toContain('build/Release')
  })
})

describe('legacy/build/installer.nsh', () => {
  it('asks before deleting the Windows 7 data folder and never on an update', () => {
    expect(nsh).toContain('!macro customUnInstall')
    expect(nsh).toContain('${ifNot} ${isUpdated}')
    expect(nsh).toContain('$LOCALAPPDATA\\Quot3Legacy')
    expect(nsh).not.toMatch(/RMDir \/r "\$LOCALAPPDATA\\Quot3"/)
    expect(nsh).toMatch(/\/SD IDNO/)
  })
  it('shows the Windows 7 prerequisites (D12) except in a silent run', () => {
    expect(nsh).toContain('!macro customInit')
    expect(nsh).toContain('${IfNot} ${Silent}')
    for (const kb of ['KB4490628', 'KB4474419', 'KB3118401']) expect(nsh).toContain(kb)
    expect(nsh).toContain('no longer supported by Microsoft')
  })
})

describe('the modern installer config is untouched (M28 safety rule)', () => {
  it('electron-builder.yml and build/installer.nsh keep their Phase 336 content', () => {
    const sha = (p: string): string => createHash('sha256').update(read(p)).digest('hex')
    expect(sha('electron-builder.yml')).toBe('a36c8d745af0d224246cbb14157057e24cc425c480f3e41afa9a40af1ddfac51')
    expect(read('build/installer.nsh')).toContain('Also delete your Quot3 data')
  })
})
