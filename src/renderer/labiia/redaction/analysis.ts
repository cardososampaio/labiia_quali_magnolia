/**
 * Masking for the tools that count words and show phrases: their results are
 * worked out from the texts, so to export them masked the tool works them out
 * again, for that moment, from masked texts.
 */
import { useCallback, useRef } from 'react'
import { flushSync } from 'react-dom'
import { create } from 'zustand'
import { askMask, withDecision } from './ask'
import type { OutputMask } from './output'

export const useExportMask = create<{ mask: OutputMask | null }>(() => ({ mask: null }))

/** An export of such a tool: asked first, and made from what the tool shows
 *  with the mask on. `run` is taken as it is after the tool has redrawn. */
export function useMaskedExport(run: () => unknown): () => void {
  const latest = useRef(run)
  latest.current = run
  return useCallback(() => {
    void (async () => {
      const mask = await askMask(false)
      if (mask === undefined) return
      if (mask) flushSync(() => useExportMask.setState({ mask }))
      try {
        await withDecision(mask, () => latest.current())
      } finally {
        if (mask) useExportMask.setState({ mask: null })
      }
    })()
  }, [])
}
