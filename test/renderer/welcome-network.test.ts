import { describe, it, expect } from 'vitest'
import { BRIDGES, COMMUNITIES, layoutNetwork, litBy, type WordId } from '../../src/renderer/components/Welcome/welcome-network'

// The word network of the welcome screen fills whatever is left of the
// window, from a small notebook's to an ultrawide monitor's.
const PANELS: [string, number, number][] = [
  ['smallest window', 520, 460], ['notebook', 956, 720], ['full HD', 1480, 1032],
  ['ultrawide', 3000, 1392], ['4K', 3400, 2112], ['upright monitor', 760, 1900]
]

describe('the welcome screen network', () => {
  it.each(PANELS)('keeps every word inside the panel and apart from the others: %s', (_name, width, height) => {
    const { places } = layoutNetwork(width, height)
    const all = Object.values(places)
    expect(all).toHaveLength(13)
    for (const p of all) {
      expect(p.x - p.r).toBeGreaterThan(0)
      expect(p.x + p.r).toBeLessThan(width)
      expect(p.y - p.r).toBeGreaterThan(0)
      expect(p.y + p.r).toBeLessThan(height)
    }
    all.forEach((a, i) => all.slice(i + 1).forEach((b) => {
      expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(a.r + b.r + 14)
    }))
  })

  it('keeps the words readable in the smallest window', () => {
    const { font } = layoutNetwork(520, 460)
    expect(Math.min(font.core, font.hub, font.leaf)).toBeGreaterThanOrEqual(12)
  })

  it("lights a community, the centre and the bridge from the community's main word", () => {
    const { words, edges } = litBy('code')
    expect([...words].sort()).toEqual(['analysis', 'category', 'code', 'memo', 'text'])
    expect([...edges].sort()).toEqual(['analysis-code', 'code-category', 'code-memo', 'code-text'])
  })

  it('lights only its own community from an outer word', () => {
    expect([...litBy('meaning').words].sort()).toEqual(['meaning', 'speech', 'theme'])
  })

  it('lights the four main words from the central one', () => {
    expect([...litBy('analysis').words].sort()).toEqual(['analysis', 'code', 'text', 'theme', 'word'])
  })

  it('has every word of the network in the three languages of the program', async () => {
    const ids: WordId[] = ['analysis', ...COMMUNITIES.flatMap((c) => [c.id, ...c.leaves.map((l) => l.id)])]
    expect(BRIDGES.flat().every((id) => ids.includes(id))).toBe(true)
    for (const lang of ['pt-BR', 'es', 'en']) {
      const { default: file } = await import(`../../src/renderer/locales/${lang}.json`)
      expect(Object.keys(file.labiia.welcome.word).sort()).toEqual([...ids].sort())
    }
  })
})
