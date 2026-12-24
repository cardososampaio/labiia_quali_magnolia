/**
 * What the recognising of speakers has waiting on screen: the dialog (one
 * document at a time), the notice after importing several, and the choice of
 * whose whole documents are. It reads no other store, so the document store
 * can tell it of an import.
 */
import { create } from 'zustand'
import type { FoundSpeaker } from './detect'

export interface SpeakersRequest {
  id: number
  sourceGuid: string
  /** Speakers a transcription file named, the text they were found in, and
   *  where in the recording to hear each. */
  named?: { content: string; speakers: FoundSpeaker[]; samples: Record<string, { start: number; end: number }> }
}

export interface SpeakersState {
  /** Documents just imported and not yet read for speakers. */
  added: string[]
  /** Dialogs to show; the first is open. `total` counts the whole sequence. */
  queue: SpeakersRequest[]
  total: number
  /** After importing several: the documents that are conversations. */
  offer: { sourceGuids: string[]; imported: number } | null
  /** What the sequence has marked so far, and then the notice that says it. */
  marked: { turns: number; cases: string[] }
  done: { turns: number; cases: number } | null
  /** The documents whose owner is being chosen. */
  whole: string[] | null
}

export const useSpeakers = create<SpeakersState>(() => ({
  added: [], queue: [], total: 0, offer: null, marked: { turns: 0, cases: [] }, done: null, whole: null
}))

/** Called for each document an import adds; opening a project adds none. */
export function noteImportedSource(guid: string, sourceType: string | undefined): void {
  if (sourceType === undefined || sourceType === 'text' || sourceType === 'pdf') useSpeakers.setState((s) => ({ added: [...s.added, guid] }))
}
