/** Which document "Recognize text…" is open for. */
import { create } from 'zustand'
import { usePendingSelectionStore } from '../../stores/pending-selection-store'
import { useProjectStore } from '../../stores/project-store'
import { editRefused } from '../state/edit'
import type { Area } from './pages'

export interface OcrTarget {
  sourceGuid: string
  /** An area already drawn in the viewer, offered as what to read. */
  area?: Area & { page: number }
  /** The project that was open: the window closes with it. */
  project: { created: string | undefined; path: string | null }
}

export const useOcr = create<{ target: OcrTarget | null }>(() => ({ target: null }))

export function openOcr(sourceGuid: string): void {
  if (editRefused()) return
  const pending = usePendingSelectionStore.getState().selection
  const area = pending?.kind === 'region' && pending.sourceGuid === sourceGuid && pending.pdfRegion.width > 0 ? pending.pdfRegion : undefined
  const { creationDateTime: created, filePath: path } = useProjectStore.getState()
  useOcr.setState({ target: { sourceGuid, ...(area ? { area } : {}), project: { created, path } } })
}

/** The window where the second reader is downloaded or removed. */
export const useOcrExtra = create<{ open: boolean }>(() => ({ open: false }))

export const closeOcr = (): void => useOcr.setState({ target: null })

/** Whether text recognition is offered for a kind of document. */
export const canRecognize = (sourceType: string | undefined): boolean => sourceType === 'pdf' || sourceType === 'image'
