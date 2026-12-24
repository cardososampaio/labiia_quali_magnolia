/**
 * The ways into the recognising of speakers: after an import, from a
 * document's menu and after importing a transcription; and what happens as
 * each document of a sequence is applied or skipped.
 */
import { t } from '../../i18n'
import { useDocumentStore } from '../../stores/document-store'
import { usePreferencesStore } from '../../stores/preferences-store'
import { useProjectStore } from '../../stores/project-store'
import type { DetectedSpeaker } from '../../utils/transcript-speakers'
import { editRefused } from '../state/edit'
import { findSpeakers, speakersFromSegments } from './detect'
import { assignSpeakers, caseForLabel, projectCases, type SpeakerChoice } from './edit'
import { useSpeakers, type SpeakersRequest } from './speakers-store'

/** As editRefused, without saying anything: for what nobody asked for. */
function locked(): boolean {
  const project = useProjectStore.getState()
  return !!project.newerFormat || (!!project.checkoutMarker && project.checkoutMarker.userName !== usePreferencesStore.getState().userName.trim())
}

const contentOf = (guid: string): string => useDocumentStore.getState().sourceContents[guid] ?? ''

let sequence = 0

function open(requests: Omit<SpeakersRequest, 'id'>[]): void {
  useSpeakers.setState((s) => {
    const added = requests.map((r) => ({ ...r, id: ++sequence }))
    const fresh = s.queue.length === 0
    return {
      queue: [...s.queue, ...added],
      total: (fresh ? 0 : s.total) + added.length,
      marked: fresh ? { turns: 0, cases: [] } : s.marked,
      offer: null,
      done: null
    }
  })
}

/** After an import: a single conversation opens its dialog; among several
 *  documents, a notice offers to go through the conversations. */
export async function offerImported(guids: readonly string[]): Promise<void> {
  if (locked()) return
  const present = new Set(useDocumentStore.getState().sources.map((s) => s.guid))
  const imported = guids.filter((g) => present.has(g))
  const found: string[] = []
  let since = performance.now()
  for (const guid of imported) {
    if (findSpeakers(contentOf(guid))) found.push(guid)
    // Hundreds of documents are read without holding the window.
    if (performance.now() - since > 50) {
      await new Promise((resolve) => setTimeout(resolve))
      since = performance.now()
    }
  }
  if (found.length === 0) return
  const { queue, offer } = useSpeakers.getState()
  if (imported.length === 1 && queue.length === 0 && !offer) open([{ sourceGuid: found[0] }])
  else useSpeakers.setState({ offer: { sourceGuids: [...(offer?.sourceGuids ?? []), ...found], imported: (offer?.imported ?? 0) + imported.length } })
}

export function acceptOffer(): void {
  const { offer } = useSpeakers.getState()
  if (!offer || editRefused()) return
  open(offer.sourceGuids.map((sourceGuid) => ({ sourceGuid })))
}

/** "Recognise speakers…", on one document or several. */
export function recogniseSpeakers(guids: readonly string[]): void {
  if (guids.length === 0 || editRefused()) return
  const found = guids.filter((g) => findSpeakers(contentOf(g)))
  if (found.length === 0) void window.api.showMessage(t('labiia.cases.speakers.none', { count: guids.length }), 'info')
  else open(found.map((sourceGuid) => ({ sourceGuid })))
}

/** After a transcription file was imported into a recording: the speakers the
 *  file names, or else the labels in its text. */
export function recogniseTranscriptSpeakers(sourceGuid: string, detected: readonly DetectedSpeaker[]): void {
  if (locked()) return
  const content = contentOf(sourceGuid)
  if (detected.length === 0) {
    if (findSpeakers(content)) open([{ sourceGuid }])
    return
  }
  const { speakers } = speakersFromSegments(content, detected)
  if (speakers.length === 0) return
  const samples = Object.fromEntries(detected.map((d) => [d.id, { start: d.previewStart, end: d.previewEnd }]))
  open([{ sourceGuid, named: { content, speakers, samples } }])
}

/** The next document of the sequence; after the last, what was marked. */
export function nextDocument(): void {
  useSpeakers.setState((s) => {
    const queue = s.queue.slice(1)
    const done = queue.length === 0 && s.marked.turns > 0 ? { turns: s.marked.turns, cases: s.marked.cases.length } : null
    return { queue, done }
  })
}

/** Leaves the rest of the sequence; what was applied stays and is said. */
export function closeSpeakers(): void {
  useSpeakers.setState((s) => ({ queue: s.queue.slice(0, 1) }))
  nextDocument()
}

export function applySpeakers(sourceGuid: string, choices: SpeakerChoice[]): void {
  const result = assignSpeakers(sourceGuid, choices)
  if (!result) return closeSpeakers()
  const cases = projectCases()
  const given = choices.map((c) => ('codeGuid' in c.to ? c.to.codeGuid : caseForLabel(c.to.name, cases)?.codeGuid ?? c.to.name))
  useSpeakers.setState((s) => ({ marked: { turns: s.marked.turns + result.turns, cases: [...new Set([...s.marked.cases, ...given])] } }))
  nextDocument()
}

/** Documents that are gone (another project was opened) are no longer waited on. */
export function forgetMissing(): void {
  const present = new Set(useDocumentStore.getState().sources.map((s) => s.guid))
  const { queue, offer, whole } = useSpeakers.getState()
  const kept = queue.filter((r) => present.has(r.sourceGuid))
  if (kept.length !== queue.length) useSpeakers.setState({ queue: kept, done: null })
  if (offer && !offer.sourceGuids.every((g) => present.has(g))) useSpeakers.setState({ offer: null })
  if (whole && !whole.every((g) => present.has(g))) useSpeakers.setState({ whole: null })
}
