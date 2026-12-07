import { describe, expect, it } from 'vitest'
import { AI_CREDITS } from '../../../src/renderer/components/Licence/credits'

// The AI analyses reuse other people's work: the ATR skill (shipped unchanged,
// with scripts rewritten in Rust) under CC BY 4.0, acR's content-analysis
// prompt under MIT, and the providers of the Escrita Acadêmica extension under
// MIT. Each licence asks for the credit to be shown with the program.

describe('AI_CREDITS', () => {
  it('AI_CREDITS lists ATR with CC BY 4.0 and acR with MIT', () => {
    const atr = AI_CREDITS.find((row) => row.name.includes('Análise Temática Reflexiva'))
    expect(atr?.licence).toBe('CC BY 4.0')
    expect(atr?.name).toContain('2.0.0')
    const acr = AI_CREDITS.find((row) => row.name.startsWith('acR'))
    expect(acr?.licence).toBe('MIT')
    expect(acr?.name).toContain('0.6.1')
    expect(acr?.role).toMatch(/Henrique/)
  })

  it('credits the providers of the Escrita Acadêmica extension and the crates the AI analyses link', () => {
    const names = AI_CREDITS.map((row) => row.name)
    expect(names.some((n) => n.includes('Escrita Acadêmica'))).toBe(true)
    for (const crate of ['keyring', 'fancy-regex', 'regex', 'pulldown-cmark', 'ring']) {
      expect(names.some((n) => n.split(/,\s*/).includes(crate))).toBe(true)
    }
  })

  it('gives every row a role and a licence in the current language', () => {
    for (const row of AI_CREDITS) {
      expect(row.role.length).toBeGreaterThan(0)
      expect(row.role.startsWith('labiia.')).toBe(false)
      expect(row.licence.length).toBeGreaterThan(0)
    }
  })
})
