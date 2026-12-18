import { mkdtempSync, readFileSync, rmSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { gzipSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
// @ts-expect-error plain .mjs build script
import { untarGz } from '../scripts/fetch-engine.mjs'

// Phase 340 follow-up: fixes found by the first real GitHub runs of the desktop-legacy job.
const root = resolve(__dirname, '..', '..')
const read = (p: string): string => readFileSync(resolve(root, p), 'utf8')

function tarEntry(name: string, body: Buffer | null, type: string): Buffer {
  const head = Buffer.alloc(512)
  head.write(name, 0, 'utf8')
  head.write('0000644\0', 100)
  head.write(`${(body ? body.length : 0).toString(8).padStart(11, '0')}\0`, 124)
  head.write(type, 156)
  head.write('ustar\0', 257)
  head.write('00', 263)
  const body512 = body ? Buffer.concat([body, Buffer.alloc((512 - (body.length % 512)) % 512)]) : Buffer.alloc(0)
  return Buffer.concat([head, body512])
}

describe('fetch-engine extracts without the tar program', () => {
  it('unpacks files and folders from a .tar.gz, refuses unsafe names', () => {
    const dir = mkdtempSync(join(tmpdir(), 'q3-untar-'))
    try {
      const node = Buffer.from('MZ-engine-bytes')
      const tgz = gzipSync(Buffer.concat([tarEntry('build/', null, '5'), tarEntry('build/Release/better_sqlite3.node', node, '0'), Buffer.alloc(1024)]))
      untarGz(tgz, dir)
      expect(readFileSync(join(dir, 'build', 'Release', 'better_sqlite3.node')).equals(node)).toBe(true)
      const evil = gzipSync(Buffer.concat([tarEntry('../evil.txt', Buffer.from('x'), '0'), Buffer.alloc(1024)]))
      expect(() => untarGz(evil, dir)).toThrow(/unsafe path/)
      expect(existsSync(join(dir, '..', 'evil.txt'))).toBe(false)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
  it('does not start any external program', () => {
    expect(read('legacy/scripts/fetch-engine.mjs')).not.toMatch(/child_process|execFileSync|spawn/)
  })
})

describe('legacy electron.vite.config.ts names what electron-vite cannot find from legacy/', () => {
  const cfg = read('legacy/electron.vite.config.ts')
  it('gives the renderer its real index.html (the shared src/renderer)', () => {
    expect(cfg).toMatch(/rollupOptions:\s*\{\s*input:\s*resolve\(repo,\s*'src\/renderer\/index\.html'\)/)
  })
  it('has its own Tailwind setup with absolute content globs into the shared src/', () => {
    expect(cfg).toContain('tailwindcss(')
    expect(cfg).toContain("resolve(repo, 'src/renderer/**/*.{ts,tsx}')")
  })
})
