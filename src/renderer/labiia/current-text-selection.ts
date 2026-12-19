import { usePendingSelectionStore, type PendingTextSelection } from '../stores/pending-selection-store'

// Opening the dialog moves focus to its input. Check the passage just before
// that happens, even if the browser hasn't delivered selectionchange yet.
export function selectionForNewCode() {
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
    if (ownsSelection() && !liveRange()) clear()
  }
  // Non-selectable controls and the blank part of the viewer can keep the
  // previous native range. Wait for a click so dragging a code still works.
  const onClick = (event: MouseEvent) => {
    if (!ownsSelection() || !(event.target instanceof Element)) return
    if (event.target.closest('[data-new-code], [data-selection-menu-button], .context-menu')) return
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
