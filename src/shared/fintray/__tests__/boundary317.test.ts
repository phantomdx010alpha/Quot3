import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, resolve, sep } from 'node:path'
import { describe, expect, it } from 'vitest'

// M27-15 boundary and privacy tests (Phase 317). Plain node:fs, no Electron.
const ROOT = resolve(__dirname, '..', '..', '..', '..')
const read = (rel: string): string => readFileSync(join(ROOT, rel), 'utf8')

function walk(dir: string, out: string[] = []): string[] {
  if (!existsSync(dir)) return out
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules') continue
    const p = join(dir, name)
    if (statSync(p).isDirectory()) walk(p, out)
    else out.push(p)
  }
  return out
}
const isTest = (f: string): boolean => f.includes(`${sep}__tests__${sep}`) || /\.test\.[tj]sx?$/.test(f)
const rel = (f: string): string => relative(ROOT, f).split(sep).join('/')
const CODE = /\.(ts|tsx|mjs|js|json)$/
const ownFiles = (): string[] => [...walk(join(ROOT, 'src')), ...walk(join(ROOT, 'tools'))].filter((f) => CODE.test(f) && !isTest(f))
const importsOf = (text: string): string[] => {
  const specs: string[] = []
  const re = /(?:import|export)\s[^'"`;]*?from\s*['"]([^'"]+)['"]|import\s*['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)|require\(\s*['"]([^'"]+)['"]\s*\)/g
  let m: RegExpExecArray | null
  while ((m = re.exec(text))) specs.push((m[1] ?? m[2] ?? m[3] ?? m[4])!)
  return specs
}

describe('Phase 317 boundary (M27-15)', () => {
  it('1. nothing outside tests mentions docs/reference/fintray (config files included)', () => {
    const files = [...ownFiles(), ...['package.json', 'electron.vite.config.ts', 'vite.pwa.config.ts', 'electron-builder.yml', 'capacitor.config.ts'].map((f) => join(ROOT, f)).filter(existsSync)]
    const offenders = files.filter((f) => readFileSync(f, 'utf8').includes('reference/fintray')).map(rel)
    expect(offenders).toEqual([])
  })

  it('2. .gitignore keeps the reference copy and the Firebase secrets out of git', () => {
    const lines = read('.gitignore').split(/\r?\n/).map((l) => l.trim())
    for (const l of ['docs/reference/fintray/', 'android/app/google-services.json', '*service-account*.json']) expect(lines).toContain(l)
  })

  it('3. the installer and the app builds pack nothing from docs/', () => {
    const yml = read('electron-builder.yml')
    const filesBlock = /^files:\r?\n((?:[ \t]+.*\r?\n|[ \t]*#.*\r?\n|\r?\n)*)/m.exec(yml)?.[1] ?? ''
    expect(filesBlock.length).toBeGreaterThan(0)
    expect(/^\s*-\s*["']?docs[/*]/m.test(filesBlock)).toBe(false)
    for (const cfg of ['electron.vite.config.ts', 'vite.pwa.config.ts']) expect(read(cfg)).not.toMatch(/['"`]\.?\/?docs\//)
  })

  it('4. no real bank samples and no big fintray fixture under src or tools', () => {
    const offenders = ownFiles().filter((f) => /kotak_samples/i.test(readFileSync(f, 'utf8'))).map(rel)
    expect(offenders).toEqual([])
    const fixtures = [...walk(join(ROOT, 'src')), ...walk(join(ROOT, 'tools'))].filter((f) => /__fixtures__[\\/]fintray/i.test(f))
    expect(fixtures.length).toBeGreaterThan(0)
    for (const f of fixtures) expect(statSync(f).size, rel(f)).toBeLessThan(4096)
    expect(readFileSync(join(ROOT, 'src/shared/fintray/__fixtures__/fintrayMails.ts'), 'utf8')).toContain('alerts@bank.example')
  })

  it('5. layering: shared/fintray is pure; no mail libraries outside main/fintray; src/pwa never mentions imapflow', () => {
    const bad: string[] = []
    for (const f of ownFiles()) {
      const r = rel(f)
      const text = readFileSync(f, 'utf8')
      const specs = importsOf(text)
      if (r.startsWith('src/shared/fintray/')) {
        for (const s of specs) if (s === 'electron' || s.startsWith('node:') || s === 'better-sqlite3' || s.startsWith('@supabase/') || s.startsWith('imapflow') || s.startsWith('mailparser')) bad.push(`${r} -> ${s}`)
      }
      if (r.startsWith('src/renderer/') || r.startsWith('src/pwa/')) {
        for (const s of specs) if (/(^|\/)main\//.test(s)) bad.push(`${r} -> ${s}`)
      }
      if (!r.startsWith('src/main/fintray/')) {
        for (const s of specs) if (/^(imapflow|mailparser)(\/|$)/.test(s)) bad.push(`${r} -> ${s}`)
      }
      if (r.startsWith('src/pwa/') && /imapflow/i.test(text)) bad.push(`${r} mentions imapflow`)
      if (!r.startsWith('src/main/fintray/push/') && /fcm\.googleapis\.com/.test(text)) bad.push(`${r} mentions fcm.googleapis.com`)
    }
    expect(bad).toEqual([])
  })

  it('6. main/fintray never hands a secret or a raw mail to a logger call', () => {
    const bad: string[] = []
    for (const f of walk(join(ROOT, 'src/main/fintray')).filter((x) => /\.ts$/.test(x) && !isTest(x))) {
      const calls = readFileSync(f, 'utf8').match(/\b(?:log|logger|console)\.[a-z]+\([^)]*\)/g) ?? []
      for (const c of calls) if (/password|privateKey|private_key|token|\braw\b|body_text|bodyText/i.test(c)) bad.push(`${rel(f)}: ${c}`)
    }
    expect(bad).toEqual([])
  })

  it('7. no SQL in main/fintray deletes from the protected history tables', () => {
    const bad: string[] = []
    for (const f of walk(join(ROOT, 'src/main/fintray')).filter((x) => /\.ts$/.test(x) && !isTest(x))) {
      if (/DELETE\s+FROM\s+(raw_emails|transactions|txn_links|user_meta|review_state)\b/i.test(readFileSync(f, 'utf8'))) bad.push(rel(f))
    }
    expect(bad).toEqual([])
  })
})
