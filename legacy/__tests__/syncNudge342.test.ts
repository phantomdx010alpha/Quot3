// Version 0.1.86: the Windows 7 edition nudges the sync workers from the manager's 5 s watch, so a queued bill is sent without pressing Sync Now.
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const src = readFileSync(resolve(__dirname, '..', '..', 'src/main/sync/syncManager.ts'), 'utf8')
describe('sync manager nudge (legacy only)', () => {
  it('is gated by IS_LEGACY, so the modern edition never runs it', () => {
    expect(src).toContain("import { IS_LEGACY } from '../../shared/edition'")
    expect(src).toMatch(/if \(!IS_LEGACY \|\| !writable \|\| blocked\(\) \|\| !activated\(\) \|\| !enabled\(\)\) return/)
  })
  it('runs from the watch tick, only with queued changes, at most every 15 s', () => {
    expect(src).toMatch(/const tick = \(\): void => \{\s*if \(stopped\) return\s*nudge\(\)/)
    expect(src).toContain('counts().pending === 0')
    expect(src).toContain('15_000')
  })
})
