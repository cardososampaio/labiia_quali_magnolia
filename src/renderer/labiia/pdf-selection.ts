import './pdf-selection.css'

// Ao atravessar páginas, os retângulos da seleção global incluem a própria
// página. Restringir o desenho ao texto para não pintar a folha inteira.
export function pdfSelectionRects(range: Range, layer: HTMLElement): DOMRectList {
  const local = range.cloneRange()
  if (!layer.contains(local.startContainer)) local.setStart(layer, 0)
  if (!layer.contains(local.endContainer)) local.setEnd(layer, layer.childNodes.length)
  return local.getClientRects()
}

/**
 * A área vazia entre falas deve manter a seleção perto da última palavra.
 * Usamos o limite móvel do PDF.js com os próprios spans do documento para
 * preservar os índices dos códigos, inclusive nos textos convertidos do Word.
 */
export function bindPdfSelection(layer: HTMLElement): () => void {
  const doc = layer.ownerDocument
  const viewer = layer.closest('.pdf-scroll-area')
  let drag: AbortController | undefined
  const limit = doc.createElement('div')
  limit.className = 'endOfContent'
  limit.setAttribute('aria-hidden', 'true')

  function clearLimit() {
    viewer?.classList.remove('labiia-selecting-pdf')
    limit.parentElement?.closest('.textLayer')?.classList.remove('selecting')
    limit.remove()
  }

  function finish() {
    drag?.abort()
    drag = undefined
    clearLimit()
  }

  // Um movimento rápido pode passar da última letra direto à margem.
  // Completar apenas o trecho sob o ponteiro, sem avançar para outra linha.
  function onMargin(event: PointerEvent) {
    if (event.target !== limit || !(event.buttons & 1)) return
    const selection = doc.getSelection()
    const text = selection?.focusNode
    if (!selection || !text || text.nodeType !== Node.TEXT_NODE) return
    const span = text.parentElement
    if (!span?.hasAttribute('data-cpoffset') || span.parentElement !== limit.parentElement) return
    const rect = span.getBoundingClientRect()
    if (event.clientY < rect.top || event.clientY > rect.bottom) return
    if (event.clientX >= rect.left && event.clientX <= rect.right) return
    const rtl = getComputedStyle(span).direction === 'rtl'
    const offset = (event.clientX > rect.right) !== rtl ? (text.textContent?.length ?? 0) : 0
    if (selection.focusOffset !== offset) selection.extend(text, offset)
  }

  function followSelection() {
    const selection = doc.getSelection()
    const focus = selection?.focusNode
    if (!selection || !focus || !selection.rangeCount) return
    const span = focus.parentElement?.closest<HTMLElement>('[data-cpoffset]')
    const page = span?.closest<HTMLElement>('.pdfTextLayerNoSelect')
    if (!span || !page || !viewer?.contains(page)) return

    // O foco acompanha o mouse mesmo quando a seleção volta para a página anterior.
    const range = selection.getRangeAt(0)
    const backwards = !selection.isCollapsed && range.startContainer === focus && range.startOffset === selection.focusOffset
    const previous = limit.parentElement?.closest('.textLayer')
    if (previous !== page) {
      previous?.classList.remove('selecting')
      page.classList.add('selecting')
    }
    if (backwards ? span.previousSibling !== limit : span.nextSibling !== limit) {
      if (backwards) span.before(limit)
      else span.after(limit)
    }
  }

  function start(event: PointerEvent) {
    if (event.button !== 0 || !event.isPrimary) return
    finish()
    drag = new AbortController()
    const options = { signal: drag.signal, capture: true }
    doc.addEventListener('selectionchange', followSelection, options)
    doc.addEventListener('pointerup', finish, options)
    doc.addEventListener('pointercancel', finish, options)
    limit.addEventListener('pointermove', onMargin, options)
    doc.addEventListener('pointerdown', finish, options)
    // Ao ativar uma aba, o Windows pode tirar o foco durante o arrasto.
    // O próprio ponteiro confirma a continuidade, sem depender de um prazo.
    doc.defaultView?.addEventListener('blur', clearLimit, { signal: drag.signal })
    doc.addEventListener('pointermove', move => {
      if (move.pointerId !== event.pointerId) return
      if (!(move.buttons & 1)) return finish()
      if (!limit.isConnected) {
        layer.classList.add('selecting')
        viewer?.classList.add('labiia-selecting-pdf')
        layer.append(limit)
        followSelection()
      }
    }, options)
    layer.classList.add('selecting')
    viewer?.classList.add('labiia-selecting-pdf')
    layer.append(limit)
  }

  layer.addEventListener('pointerdown', start)
  return () => {
    layer.removeEventListener('pointerdown', start)
    finish()
  }
}
