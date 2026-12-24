import { usePendingSelectionStore, type PendingSelection, type PendingTextSelection } from '../stores/pending-selection-store'

/** The passage the coding bar showed when its New button was pressed. */
let fromCodingBar: PendingSelection | null = null

/** New, in the coding bar, codes the passage the bar shows, even after typing
 *  in the bar's search took the highlight out of the document. */
export function takeForNewCode(selection: PendingSelection | null): void {
  fromCodingBar = selection
}

/** Lets go of a passage that is no longer highlighted in the document. */
export function selectionForgotten(): void {
  document.dispatchEvent(new Event('selectionchange'))
}

const inCodingBar = (el: Element | null): boolean => !!el?.closest('.qc-bar')

// Opening the dialog moves focus to its input. Check the passage just before
// that happens, even if the browser hasn't delivered selectionchange yet.
export function selectionForNewCode() {
  const taken = fromCodingBar
  fromCodingBar = null
  if (taken) return taken
  const { selection } = usePendingSelectionStore.getState()
  if (selection?.kind === 'text' && !selection.isCurrent?.()) return null
  return selection
}

export function publishTextSelection(
  pane: HTMLElement | null,
  target: PendingTextSelection,
  bounds: { startCp: number; endCp: number },
  offsetOf: (node: Node, offset: number) => number | null,
  clear: () => void
) {
  const store = usePendingSelectionStore.getState()
  const liveRange = () => {
    const sel = window.getSelection()
    if (!pane?.isConnected || !sel || sel.isCollapsed || sel.rangeCount !== 1) return null
    const range = sel.getRangeAt(0)
    return pane.contains(range.commonAncestorContainer) ? range : null
  }
  const current = {
    ...target,
    isCurrent: () => {
      const range = liveRange()
      return !!range && offsetOf(range.startContainer, range.startOffset) === bounds.startCp &&
        offsetOf(range.endContainer, range.endOffset) === bounds.endCp
    }
  }
  store.setSelection(current)
  const ownsSelection = () => usePendingSelectionStore.getState().selection === current
  const onChange = () => {
    if (ownsSelection() && !liveRange() && !inCodingBar(document.activeElement)) clear()
  }
  // Non-selectable controls and the blank part of the viewer can keep the
  // previous native range. Wait for a click so dragging a code still works.
  const onClick = (event: MouseEvent) => {
    if (!ownsSelection() || !(event.target instanceof Element)) return
    // [data-keeps-selection]: a panel that acts on the selected passage.
    if (inCodingBar(event.target) || event.target.closest('[data-new-code], [data-selection-menu-button], [data-keeps-selection], .context-menu')) return
    if (pane?.contains(event.target) && event.target.closest('.text-document, .textLayer')) return
    if (liveRange()) window.getSelection()?.removeAllRanges()
    clear()
  }
  document.addEventListener('selectionchange', onChange)
  document.addEventListener('click', onClick, true)
  return () => {
    document.removeEventListener('selectionchange', onChange)
    document.removeEventListener('click', onClick, true)
    if (ownsSelection()) store.setSelection(null)
  }
}
