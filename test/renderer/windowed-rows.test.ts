// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest'
import { createElement, act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { WindowedList } from '../../src/renderer/labiia/windowed-list'
import { tagIndex } from '../../src/renderer/labiia/tag-index'
import type { QDASet } from '../../src/renderer/models/types'

// A list of thousands draws only the rows near the screen, follows the
// scrolling and keeps a row the keyboard can reach; a short one is drawn whole.

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let root: Root
let host: HTMLElement

function show(count: number): void {
  host = document.body.appendChild(document.createElement('div'))
  host.setAttribute('role', 'tree')
  host.style.overflowY = 'auto'
  root = createRoot(host)
  const items = Array.from({ length: count }, (_, i) => `linha ${i}`)
  act(() => root.render(createElement(WindowedList<string>, {
    items,
    estimate: 20,
    keyOf: (s) => s,
    render: (s) => createElement('p', { role: 'treeitem' }, s)
  })))
}

const rows = (): string[] => [...host.querySelectorAll('p')].map((p) => p.textContent!)

/** jsdom lays nothing out: say where the list is once scrolled. */
function scrollTo(y: number): void {
  const list = host.firstElementChild as HTMLElement
  list.getBoundingClientRect = () => ({ top: -y }) as DOMRect
  act(() => { host.dispatchEvent(new Event('scroll')) })
}

afterEach(() => {
  act(() => root.unmount())
  host.remove()
})

describe('a long list', () => {
  it('draws a short one whole, with nothing around the rows', () => {
    show(150)
    expect(rows()).toHaveLength(150)
    expect(host.firstElementChild!.tagName).toBe('P')
  })

  it('draws only what is near the screen, and follows the scrolling', () => {
    show(25_000)
    expect(rows().length).toBeLessThan(80)
    expect(rows()[0]).toBe('linha 0')
    scrollTo(20 * 12_000)
    expect(rows().length).toBeLessThan(80)
    expect(rows()).toContain('linha 12000')
    expect(rows()).not.toContain('linha 0')
    scrollTo(20 * 25_000)
    expect(rows().at(-1)).toBe('linha 24999')
  })

  it('keeps one of the rows drawn in the Tab order', () => {
    show(25_000)
    scrollTo(20 * 9_000)
    expect(host.querySelectorAll('[tabindex="0"]')).toHaveLength(1)
  })
})

describe('the characteristics of a row', () => {
  const tag = (guid: string, documents: string[], respondents: string[]): QDASet => ({
    guid,
    name: guid,
    memberSourceGuids: documents,
    memberCodeGuids: [],
    memberSurveyRespondents: respondents.map((id) => ({ sourceGuid: 's', id }))
  })

  it('are those that have it as a member, in the order of the list', () => {
    const tags = [tag('a', ['d1', 'd2'], ['r1']), tag('b', ['d1', 'd1'], []), tag('c', [], ['r1', 'r2'])]
    const index = tagIndex(tags)
    expect(index.document('d1').map((t) => t.guid)).toEqual(['a', 'b'])
    expect(index.respondent('s', 'r1').map((t) => t.guid)).toEqual(['a', 'c'])
    expect(index.respondent('other', 'r1')).toEqual([])
    expect(index.question('s', 'q')).toEqual([])
    expect(tagIndex(tags)).toBe(index)
  })
})
