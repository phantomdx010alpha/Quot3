import { describe, expect, it } from 'vitest'
import { FEATURES, IS_LEGACY } from '../edition'

describe('edition switch (M28, modern values)', () => {
  it('is the modern edition', () => {
    expect(IS_LEGACY).toBe(false)
  })
  it('has exactly the four frozen feature names, all on', () => {
    expect(Object.keys(FEATURES).sort()).toEqual(['ai', 'effectThemes', 'fintray', 'games'])
    for (const v of Object.values(FEATURES)) expect(v).toBe(true)
  })
})
