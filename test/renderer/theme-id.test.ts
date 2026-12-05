import { describe, it, expect } from 'vitest'
import { normaliseThemeId } from '../../src/renderer/utils/theme-id'

describe('normaliseThemeId', () => {
  it('keeps the themes Magnolia offers', () => {
    for (const id of ['magnolia', 'magnolia-dark', 'high-contrast']) expect(normaliseThemeId(id)).toBe(id)
  })

  // labiia_quali's look is the Windows one: a theme that has gone opens in
  // it, dark for a dark theme, so the program keeps the look it starts with.
  it('opens a removed dark theme in the Windows dark look', () => {
    expect(normaliseThemeId('dark')).toBe('windows-dark')
    expect(normaliseThemeId('some-old-theme-dark')).toBe('windows-dark')
  })

  it('opens a removed light theme, or nothing saved, in the Windows look', () => {
    for (const id of ['', 'some-old-theme', 'darkroom', undefined, null, 42]) expect(normaliseThemeId(id)).toBe('windows')
  })
})
