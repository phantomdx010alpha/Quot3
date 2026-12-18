import { describe, expect, it } from 'vitest'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

// Phase 338: static checks of .github/workflows/release.yml (GitHub runs it; nothing is run here). The three old jobs must stay byte-identical.
const wf = readFileSync(resolve(__dirname, '..', '..', '.github/workflows/release.yml'), 'utf8').replace(/\r\n/g, '\n')

function job(name: string): string {
  const m = new RegExp(`^  ${name}:\\n`, 'm').exec(wf)
  if (!m) throw new Error(`job ${name} not found`)
  const rest = wf.slice(m.index + m[0].length)
  const next = /^ {2}[a-z][\w-]*:\n/m.exec(rest)
  return rest.slice(0, next ? next.index : undefined)
}
const jobNames = [...wf.slice(wf.indexOf('\njobs:\n')).matchAll(/^ {2}([a-z][\w-]*):\n/gm)].map((m) => m[1])
const sha = (t: string): string => createHash('sha256').update(t.trimEnd()).digest('hex')
const L = job('desktop-legacy')

// SHA-256 of each existing job's text (trailing blank lines ignored), recorded from the Phase 337 workflow.
const OLD = {
  'release-notes': 'cd82bf8027d3b7f40b937aca2984e03ff8d69587a70b55464ecefa55ce52dcd0',
  desktop: 'fde7b87731642ad88830fc169ce6f01c7a6d9752ecf73bbadd99815c207f3796',
  android: '7a77ba77dc714d3955aad52789079139ebf7daf31c873a05b56f8d657d558858'
}

describe('release.yml: the modern jobs are untouched (M28 safety rule 5)', () => {
  it('has the three old jobs first, in order, then exactly one new job', () => {
    expect(jobNames).toEqual(['release-notes', 'desktop', 'android', 'desktop-legacy'])
  })
  it('release-notes, desktop and android are byte-identical to before', () => {
    for (const [name, hash] of Object.entries(OLD)) expect(sha(job(name)), name).toBe(hash)
  })
  it('keeps the trigger and permissions, and no job waits for the legacy job', () => {
    expect(wf).toContain("on:\n  push:\n    tags:\n      - 'v*'")
    expect(wf).toContain('permissions:\n  contents: write')
    for (const m of wf.matchAll(/^\s+needs:\s*(.*)$/gm)) expect(m[1]).not.toContain('desktop-legacy')
    expect(wf.match(/desktop-legacy/g)?.length).toBe(1)
  })
})

describe('the desktop-legacy job', () => {
  it('runs beside the others: needs only release-notes, never blocks, Windows, in legacy/', () => {
    expect(L).toContain('\n    needs: release-notes\n')
    expect(L).not.toMatch(/needs:.*(desktop\b|android)/)
    expect(L).toContain('runs-on: windows-latest')
    expect(L).toContain('continue-on-error: true')
    expect(L).toContain('working-directory: legacy')
    expect(L).toContain('node-version: 22')
    expect(L).toContain('cache-dependency-path: legacy/package-lock.json')
  })
  it('installs only inside legacy/ and runs the steps in order', () => {
    const order = ['npm ci --ignore-scripts', 'node scripts/fetch-engine.mjs', 'mklink /J node_modules legacy\\node_modules', 'npx electron-vite build', 'rmdir node_modules', 'npx electron-builder --win nsis --x64 --publish never', 'Check the three legacy files exist', 'Upload the installer and its blockmap', 'Upload legacy.yml LAST']
    let at = -1
    for (const piece of order) {
      const i = L.indexOf(piece)
      expect(i, piece).toBeGreaterThan(at)
      at = i
    }
    expect(L).toContain('--config electron-builder.yml')
    expect(L).not.toContain('npm install')
    expect(L).not.toContain('npm run release')
    expect(L).not.toContain('gh release create')
    expect(L).toMatch(/Unlink the legacy packages\n\s+if: always\(\)/)
  })
  it('uploads the exe and blockmap first and legacy.yml LAST, with the frozen names (M28-F6)', () => {
    const uploads = [...L.matchAll(/gh release upload [^\n]*/g)].map((m) => m[0])
    expect(uploads).toHaveLength(2)
    expect(uploads[0]).toContain('release/Quot3-Legacy-Setup-${VERSION}.exe"')
    expect(uploads[0]).toContain('release/Quot3-Legacy-Setup-${VERSION}.exe.blockmap"')
    expect(uploads[0]).not.toContain('legacy.yml')
    expect(uploads[1]).toContain('release/legacy.yml')
    expect(uploads[1]).not.toContain('.exe')
    for (const u of uploads) expect(u).toContain('--clobber')
    expect(L.indexOf(uploads[1]!)).toBeGreaterThan(L.indexOf(uploads[0]!))
    expect(L.slice(L.indexOf(uploads[1]!) + uploads[1]!.length).trim()).toBe('')
    expect(L).not.toMatch(/latest\.yml|Quot3-Setup-/)
  })
  it('uses the root version for the tag check and the legacy package, and only the release token as a secret', () => {
    expect(L).toContain("require('../package.json').version")
    expect(L).toContain('npm pkg set version="$VERSION"')
    const uses = [...L.matchAll(/\$\{\{\s*secrets\.([A-Z0-9_]+)\s*\}\}/g)].map((m) => m[1])
    expect(new Set(uses)).toEqual(new Set(['GITHUB_TOKEN']))
    for (const line of L.split('\n')) if (line.includes('secrets.')) expect(line).toMatch(/^\s+GH_TOKEN: \$\{\{ secrets\.GITHUB_TOKEN \}\}$/)
  })
  it('the files it builds from exist where the steps expect them', () => {
    const root = resolve(__dirname, '..')
    for (const f of ['package-lock.json', 'scripts/fetch-engine.mjs', 'electron-builder.yml', 'electron.vite.config.ts', 'build/installer.nsh']) expect(() => readFileSync(resolve(root, f))).not.toThrow()
  })
})
