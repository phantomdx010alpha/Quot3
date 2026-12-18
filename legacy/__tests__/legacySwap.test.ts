import { describe, expect, it } from 'vitest'
import { resolve } from 'node:path'
import { legacySwap, swapKey } from '../shims/legacySwap'
import { SWAP_MAP } from '../shims/swapMap'

const root = resolve(__dirname, '..', '..')

describe('legacySwap', () => {
  it('builds a repo-relative key without extension or query', () => {
    expect(swapKey(root, resolve(root, 'src/shared/edition.ts') + '?x=1')).toBe('src/shared/edition')
    expect(swapKey(root, '/elsewhere/file.ts')).toBe('')
  })
  it('swaps a resolved source file for its shim and leaves others alone', async () => {
    const p = legacySwap({ root, map: SWAP_MAP })
    const ctx = { resolve: async (s: string) => ({ id: resolve(root, s) }) }
    expect(await p.resolveId.call(ctx, 'src/shared/edition.ts', undefined, {})).toBe(resolve(root, 'legacy/shims/edition.ts'))
    expect(await p.resolveId.call(ctx, 'src/shared/money.ts', undefined, {})).toBeNull()
    expect(await p.resolveId.call({ resolve: async () => null }, 'nope', undefined, {})).toBeNull()
  })
  it('every shim file named in the map exists', async () => {
    const { existsSync } = await import('node:fs')
    for (const to of Object.values(SWAP_MAP)) expect(existsSync(resolve(root, to))).toBe(true)
  })
})
