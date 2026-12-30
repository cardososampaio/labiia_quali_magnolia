import { describe, it, expect } from 'vitest'
import { existsSync, readFileSync } from 'node:fs'
import { LINKS, TOPICS } from '../../src/renderer/components/Welcome/WelcomeGuide'
import { BRIDGES, COMMUNITIES, layoutNetwork, litBy, type WordId } from '../../src/renderer/components/Welcome/welcome-network'

// The word network of the welcome screen fills the band over the guide, from
// a small notebook's to an ultrawide monitor's.
const PANELS: [string, number, number][] = [
  ['smallest window with a network', 738, 190], ['notebook', 916, 250], ['full HD', 1420, 410],
  ['ultrawide', 2940, 550], ['4K', 3340, 840], ['upright monitor', 804, 760]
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
    const { font } = layoutNetwork(738, 190)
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

describe('the welcome screen guide', () => {
  // The manual has a folder for each language, and Portuguese is at its root.
  const pages = [...TOPICS.map((t) => t.page), ...LINKS.flatMap((l) => l.page ?? [])]

  it.each(['', 'es/', 'en/'])('opens pages and sections that the manual has: manuais/%s', (folder) => {
    for (const page of pages) {
      const [file, section] = page.split('#')
      const path = `manuais/${folder}${file}`
      expect(existsSync(path), path).toBe(true)
      if (section) expect(readFileSync(path, 'utf8'), page).toContain(`id="${section}"`)
    }
  })

  it('has every subject and link in the three languages of the program', async () => {
    for (const lang of ['pt-BR', 'es', 'en']) {
      const { default: file } = await import(`../../src/renderer/locales/${lang}.json`)
      expect(Object.keys(file.labiia.welcome.topic).sort()).toEqual(TOPICS.map((t) => t.id).sort())
      expect(Object.keys(file.labiia.welcome.link).sort()).toEqual(LINKS.map((l) => l.id).sort())
    }
  })
})
