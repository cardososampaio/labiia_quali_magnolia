/** Puts a finished transcription in the project. */
import type { TFunction } from 'i18next'
import { useDocumentStore } from '../../stores/document-store'
import { useMemoStore } from '../../stores/memo-store'
import { useQuoteStore } from '../../stores/quote-store'
import { recogniseTranscriptSpeakers } from '../cases/speakers-actions'
import { editRefused, recordEvent } from '../state/edit'
import { useLabiiaState } from '../state/store'
import { uniqueNamer } from '../tabular-import/model'
import type { Transcript } from './lines'

/**
 * Where the text goes. A recording without a transcript receives it. One
 * whose transcript has nothing marked on it has it replaced. With codes,
 * quotes, memos or a record's evidence on the text, which other words would leave without their
 * passages, the new one becomes a document beside it.
 */
export type Destination = 'fill' | 'replace' | 'beside'

export function destinationOf(sourceGuid: string): Destination {
  const { sources, sourceContents } = useDocumentStore.getState()
  if (!sourceContents[sourceGuid]?.trim()) return 'fill'
  const { records, links } = useLabiiaState.getState().data
  const marked = (sources.find((s) => s.guid === sourceGuid)?.selections.length ?? 0) > 0
    || useQuoteStore.getState().getQuotesForSource(sourceGuid).length > 0
    || useMemoStore.getState().getContentMemosForSource(sourceGuid).length > 0
    || records.some((r) => r.evidence.some((e) => e.sourceGuid === sourceGuid))
    || links.some((l) => l.evidence?.sourceGuid === sourceGuid)
  return marked ? 'beside' : 'replace'
}

/** Returns the document with the transcript, or null when the project can't be changed. */
export function applyTranscript(sourceGuid: string, transcript: Transcript, model: string, t: TFunction): string | null {
  if (editRefused()) return null
  const documents = useDocumentStore.getState()
  const source = documents.sources.find((s) => s.guid === sourceGuid)
  if (!source) return null
  let guid = sourceGuid
  if (destinationOf(sourceGuid) === 'beside') {
    guid = documents.addSource(uniqueNamer(documents.sources.map((s) => s.name))(t('labiia.transcription.documentName', { name: source.name })), transcript.content)
    const folder = documents.sourceFolder[sourceGuid]
    if (folder) useDocumentStore.getState().moveSourceToFolder(guid, folder)
  } else {
    documents.updateSourceContent(sourceGuid, transcript.content)
    documents.updateLineTimes(sourceGuid, transcript.lineTimes)
  }
  // Which model wrote it stays in the project's history: a method section has to say so.
  recordEvent({ scope: 'import', origin: 'import', action: 'transcription', target: { guid, name: source.name }, after: model })
  useDocumentStore.getState().viewDocument(guid)
  if (transcript.speakers.length > 0) recogniseTranscriptSpeakers(guid, transcript.speakers)
  return guid
}
