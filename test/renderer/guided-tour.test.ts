/**
 * The guided tour must never point at nothing, cover what it explains or
 * lose the person's place.
 */
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import en from '../../src/renderer/locales/en.json'
import es from '../../src/renderer/locales/es.json'
import pt from '../../src/renderer/locales/pt-BR.json'
import { overlaps, padded, placeCard, spring, thread } from '../../src/renderer/labiia/tour/geometry'
import { passageParts, SCENES } from '../../src/renderer/labiia/tour/scenes'
import { CHAPTERS, STOPS } from '../../src/renderer/labiia/tour/stops'
import { readRemembered } from '../../src/renderer/labiia/tour/tour-store'

const CARD = { w: 424, h: 430 }
const VIEWS = [{ w: 900, h: 600 }, { w: 1366, h: 768 }, { w: 1920, h: 1080 }]

describe('guided tour', () => {
  it('has a picture, a chapter and its words in the three languages for every stop', () => {
    for (const s of STOPS) {
      expect(SCENES[s.id], s.id).toBeTruthy()
      expect(CHAPTERS.some((c) => c.id === s.chapter)).toBe(true)
      for (const [lang, all] of Object.entries({ pt, es, en })) {
        const words = (all.labiia.tour.stop as Record<string, { short: string; title: string; text: string }>)[s.id]
        for (const part of ['short', 'title', 'text'] as const) expect(words?.[part], `${lang} ${s.id}.${part}`).toBeTruthy()
        for (const p of s.points ?? []) {
          const point = (all.labiia.tour as unknown as Record<string, Record<string, { name: string; text: string }>>)[s.id]?.[p]
          expect(point?.name && point.text, `${lang} ${s.id}.${p}`).toBeTruthy()
        }
        for (const k of s.keys ?? []) expect((all.labiia.tour.keys as Record<string, string>)[k.id], `${lang} ${k.id}`).toBeTruthy()
      }
    }
  })

  it('points only at ribbon buttons that exist', () => {
    const ribbon = ['src/renderer/labiia/ribbon-tabs.tsx', 'src/renderer/labiia/ribbon.ts', 'src/renderer/components/Lexical/lexical-catalog.ts', 'src/renderer/components/Toolbar/Ribbon.tsx']
      .flatMap((f) => { try { return [readFileSync(f, 'utf8')] } catch { return [] } }).join('\n')
    const ids = STOPS.flatMap((s) => s.lights).flatMap((l) => [...l.matchAll(/data-ribbon-id="?([\w-]+)/g)].map((m) => m[1]))
    expect(ids.length).toBeGreaterThan(10)
    for (const id of ids) expect(ribbon.includes(`'${id}'`) || ribbon.includes(`"${id}"`), id).toBe(true)
  })

  it('marks three phrases of the interview in every language', () => {
    for (const all of [pt, es, en]) expect(passageParts(all.labiia.tour.passage).filter((p) => p.phrase >= 0)).toHaveLength(3)
  })

  it('keeps the card in the window and off what it explains', () => {
    for (const view of VIEWS) {
      const lights = [
        { side: 'bottom' as const, at: { x: 200, y: 48, w: 180, h: 60 } },
        { side: 'bottom' as const, at: { x: view.w - 90, y: 48, w: 80, h: 60 } },
        { side: 'right' as const, at: { x: 4, y: 120, w: 240, h: 200 } },
        { side: 'right' as const, at: { x: 4, y: view.h / 2, w: 240, h: view.h / 2 - 30 } }
      ]
      for (const { side, at } of lights) {
        const card = placeCard(at, CARD, view, side)
        expect(card.x).toBeGreaterThanOrEqual(0)
        expect(card.y).toBeGreaterThanOrEqual(0)
        expect(card.x + card.w).toBeLessThanOrEqual(view.w)
        expect(card.y + card.h).toBeLessThanOrEqual(view.h)
        expect(overlaps(card, at), JSON.stringify({ view, at, card })).toBe(false)
        expect(thread(at, card, card.side)).not.toBeNull()
      }
    }
  })

  it('stands in the middle, without a thread, when there is nothing to point at', () => {
    const card = placeCard(null, CARD, VIEWS[1], 'right')
    expect(card.side).toBe('centre')
    expect(thread({ x: 0, y: 0, w: 1, h: 1 }, card, card.side)).toBeNull()
  })

  it('cuts a light to the window', () => {
    const r = padded({ x: -20, y: 10, w: 5000, h: 30 }, 7, VIEWS[0])
    expect(r.x).toBeGreaterThanOrEqual(0)
    expect(r.x + r.w).toBeLessThanOrEqual(900)
  })

  it('comes to rest exactly at its goal, however late a frame comes', () => {
    for (const frame of [1 / 60, 1 / 10, 3]) {
      const now = [0, 500]
      const speed = [0, 0]
      let steps = 0
      while (spring(now, speed, [320, 40], frame) && steps < 2000) steps++
      expect(steps).toBeLessThan(2000)
      expect(now).toEqual([320, 40])
    }
  })

  it('remembers the place, and starts anew from what it cannot read', () => {
    const fresh = { invited: false, seen: [], left: null }
    for (const bad of [null, '', '{', 'null', '[]', '3', '{"seen":"window"}']) expect(readRemembered(bad)).toEqual(fresh)
    expect(readRemembered('{"invited":true,"seen":["window","gone"],"left":"coding"}')).toEqual({ invited: true, seen: ['window'], left: 'coding' })
    expect(readRemembered('{"left":"gone"}').left).toBeNull()
  })
})
