import { describe, expect, it } from 'vitest'
import { resolve } from 'node:path'
import { legacyEntry } from '../shims/legacyEntry'

const root = resolve(__dirname, '..', '..')
const p = legacyEntry({ root, target: 'src/main/index', entry: 'legacy/shims/entry.ts' })

describe('legacyEntry', () => {
  it('puts the entry import first in the main index only', () => {
    const out = p.transform('import a from "a"\nrun()', resolve(root, 'src/main/index.ts'))
    expect(out?.code.startsWith('import "')).toBe(true)
    expect(out?.code).toContain('legacy/shims/entry.ts')
    expect(out?.code.endsWith('import a from "a"\nrun()')).toBe(true)
  })
  it('leaves every other module alone', () => {
    expect(p.transform('x', resolve(root, 'src/main/window.ts'))).toBeNull()
    expect(p.transform('x', '/elsewhere/index.ts')).toBeNull()
  })
})
