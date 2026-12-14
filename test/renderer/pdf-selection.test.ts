// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { bindPdfSelection, pdfSelectionRects } from '../../src/renderer/labiia/pdf-selection'

function fixture() {
  document.body.innerHTML = '<div class="pdf-scroll-area">' +
    ['Primeira fala.', 'Outra fala.'].map(text =>
      '<div class="textLayer pdfTextLayerNoSelect"><span data-cpoffset="0">' + text + '</span></div>'
    ).join('') + '</div>'
  const [a, b] = document.querySelectorAll<HTMLElement>('.textLayer')
  const first = a.querySelector('span')!
  const second = b.querySelector('span')!
  const release = bindPdfSelection(a)
  const down = new MouseEvent('pointerdown', { bubbles: true, button: 0 })
  first.dispatchEvent(Object.assign(down, { isPrimary: true }))
  const selection = window.getSelection()!
  function select(start: HTMLElement, end: HTMLElement) {
    selection.setBaseAndExtent(start.firstChild!, 1, end.firstChild!, 5)
    document.dispatchEvent(new Event('selectionchange'))
  }
  return { a, b, first, second, select, selection, release }
}

afterEach(() => {
  document.dispatchEvent(new Event('pointercancel'))
  window.getSelection()?.removeAllRanges()
  document.body.replaceChildren()
  vi.restoreAllMocks()
})

it('mantém a fala e sua pontuação ao ultrapassar a última letra na mesma linha', () => {
  const { first, select, selection, release } = fixture()
  select(first, first)
  vi.spyOn(first, 'getBoundingClientRect').mockReturnValue(new DOMRect(10, 20, 90, 14))
  const margin = (clientY: number) => document.querySelector('.endOfContent')!.dispatchEvent(
    new MouseEvent('pointermove', { buttons: 1, clientX: 120, clientY })
  )
  margin(40)
  expect(selection.toString()).toBe('rime')
  margin(25)
  expect(selection.toString()).toBe('rimeira fala.')
  release()
  expect(document.querySelector('.endOfContent')).toBeNull()
  expect(selection.toString()).toBe('rimeira fala.')
})

it('retoma a seleção se o foco mudar durante o arrasto e encerra ao soltar fora da janela', () => {
  const { first, select, release } = fixture()
  select(first, first)
  window.dispatchEvent(new Event('blur'))
  expect(document.querySelector('.endOfContent')).toBeNull()
  first.dispatchEvent(new MouseEvent('pointermove', { bubbles: true, buttons: 1 }))
  expect(first.nextSibling).toBe(document.querySelector('.endOfContent'))
  expect(first.nextSibling).not.toBeNull()
  window.dispatchEvent(new Event('blur'))
  first.dispatchEvent(new MouseEvent('pointermove', { bubbles: true, buttons: 0 }))
  first.dispatchEvent(new MouseEvent('pointermove', { bubbles: true, buttons: 1 }))
  expect(document.querySelector('.endOfContent')).toBeNull()
  release()
})

it('acompanha a extremidade móvel nos dois sentidos e libera a página ao soltar', () => {
  const { a, b, first, second, select, release } = fixture()
  select(first, second)
  expect(b.querySelector('.endOfContent')?.previousSibling).toBe(second)
  select(second, first)
  expect(a.querySelector('.endOfContent')?.nextSibling).toBe(first)
  expect(b.classList.contains('selecting')).toBe(false)
  document.dispatchEvent(new Event('pointerup'))
  expect(document.querySelector('.endOfContent,.selecting,.labiia-selecting-pdf')).toBeNull()
  release()
})

it('recorta o destaque de cada folha sem mudar o intervalo usado para codificar', () => {
  const { a, b, first, second, select, selection, release } = fixture()
  select(first, second)
  const range = selection.getRangeAt(0)
  const before = range.toString()
  const fragments: string[] = []
  Object.defineProperty(Range.prototype, 'getClientRects', {
    configurable: true,
    value(this: Range) { fragments.push(this.toString()); return [] }
  })
  try {
    pdfSelectionRects(range, a)
    pdfSelectionRects(range, b)
    expect(fragments).toEqual(['rimeira fala.', 'Outra'])
    expect(range.toString()).toBe(before)
  } finally {
    Reflect.deleteProperty(Range.prototype, 'getClientRects')
    release()
  }
})
