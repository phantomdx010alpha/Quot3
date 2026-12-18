// Version 0.1.87: on Windows 7 the History Refresh button (and its palette command) also runs Sync Now, then reloads the list.
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
const read = (f: string): string => readFileSync(resolve(__dirname, '..', '..', f), 'utf8')
describe('History refresh also syncs (legacy only)', () => {
  it('the button is gated by IS_LEGACY', () => {
    const s = read('src/renderer/pages/History.tsx')
    expect(s).toContain("import { IS_LEGACY } from '@shared/edition'")
    expect(s).toMatch(/s\.refresh\(\); if \(IS_LEGACY\) void useSyncStatusStore\.getState\(\)\.syncNow\(\)/)
  })
  it('the palette command is gated the same way', () => {
    const s = read('src/renderer/hooks/useAppActions.ts')
    expect(s).toMatch(/'history\.refresh'.*if \(IS_LEGACY\) void useSyncStatusStore\.getState\(\)\.syncNow\(\)/)
  })
})
