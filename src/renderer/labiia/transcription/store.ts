/** The "Transcribe…" window: whether it is open, for which recording, and set aside while it works. */
import { create } from 'zustand'
import type { TextSource } from '../../models/types'
import { useDocumentStore } from '../../stores/document-store'
import { useProjectStore } from '../../stores/project-store'
import { editRefused } from '../state/edit'

export interface TranscriptionTarget {
  /** The recording offered first; empty when the project has none. */
  sourceGuid: string
  /** The project that was open: the window closes with it. */
  project: { created: string | undefined; path: string | null }
}

interface State {
  target: TranscriptionTarget | null
  /** Set aside: a notice in the corner says how far it is, and the program can be used. */
  aside: boolean
}

export const useTranscription = create<State>(() => ({ target: null, aside: false }))

interface MediaFormat {
  audioFilePath?: string
  videoFilePath?: string
  mimeType?: string
  duration?: number
  lineTimes?: Record<string, number>
}

/** The recording's file, and how to play it. Undefined for a transcript without one. */
export function mediaOf(source: TextSource | undefined): { handle: string; mimeType: string; duration: number } | undefined {
  if (source?.sourceType !== 'audio' && source?.sourceType !== 'video') return undefined
  const format = source.formatData as MediaFormat | undefined
  const video = source.sourceType === 'video'
  const handle = video ? format?.videoFilePath : format?.audioFilePath
  return handle ? { handle, mimeType: format?.mimeType || (video ? 'video/mp4' : 'audio/mpeg'), duration: format?.duration ?? 0 } : undefined
}

/** Opens the window for a recording, or, from the ribbon, for the one being viewed. */
export function openTranscription(sourceGuid?: string): void {
  // One at a time: asking again brings back the one under way.
  if (useTranscription.getState().target) return useTranscription.setState({ aside: false })
  if (editRefused()) return
  const { sources, viewedDocumentGuid } = useDocumentStore.getState()
  const recordings = sources.filter(mediaOf)
  const chosen = recordings.find((s) => s.guid === (sourceGuid ?? viewedDocumentGuid)) ?? recordings[0]
  const { creationDateTime: created, filePath: path } = useProjectStore.getState()
  useTranscription.setState({ target: { sourceGuid: chosen?.guid ?? '', project: { created, path } }, aside: false })
}

export const closeTranscription = (): void => useTranscription.setState({ target: null, aside: false })
