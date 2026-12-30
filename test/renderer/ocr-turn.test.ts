// A page brought upright for reading keeps all of itself, and a page counts
// as badly read by its doubts.

import { describe, it, expect } from 'vitest'
import { isTurned, turnedSize } from '../../src/renderer/labiia/ocr/turn'
import { cameOutPoorly } from '../../src/renderer/labiia/ocr/read-page'

describe('turning a page', () => {
  it('swaps the sides for a quarter turn and makes room for the corners', () => {
    expect(turnedSize(1000, 2000, { quarters: 1, degrees: 0 })).toEqual({ width: 2000, height: 1000 })
    expect(turnedSize(1000, 2000, { quarters: 2, degrees: 0 })).toEqual({ width: 1000, height: 2000 })
    const crooked = turnedSize(1000, 2000, { quarters: 0, degrees: -5 })
    expect(crooked.width).toBeGreaterThan(1000)
    expect(crooked.height).toBeGreaterThan(2000)
  })
  it('leaves an upright page alone', () => {
    expect(isTurned({ quarters: 0, degrees: 0 })).toBe(false)
    expect(isTurned({ quarters: 0, degrees: 1.2 })).toBe(true)
  })
})

describe('a page that came out badly', () => {
  const page = (words: number, doubts: number) =>
    ({ text: Array(words).fill('palavra').join(' '), marks: Array(doubts).fill({ start: 0, end: 1, boxes: [] }) })
  it('has no text, or doubts in a quarter of its words', () => {
    expect(cameOutPoorly(page(0, 0))).toBe(true)
    expect(cameOutPoorly(page(100, 25))).toBe(true)
    expect(cameOutPoorly(page(100, 10))).toBe(false)
    // One doubtful word in a title page is not a bad page.
    expect(cameOutPoorly(page(4, 1))).toBe(false)
  })
})
