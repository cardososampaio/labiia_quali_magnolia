/** The open project's mask, and the changes to what it hides. */
import type { MaskInput } from './mask'
import { Masker } from './mask'
import { aiMask, maskFingerprint, type AiMask } from './ai'
import type { SurveyFormatData } from '../../models/types'
import { buildCellText } from '../../utils/survey/cell-text'
import { useCodeStore } from '../../stores/code-store'
import { useDocumentStore } from '../../stores/document-store'
import { editLabiia, editRefused, recordEvent } from '../state/edit'
import { useLabiiaState } from '../state/store'

export * from './ai'
export { MASK, Masker, sensitiveCodes, type HiddenSpan, type MaskFor, type MaskInput, type MaskPlace } from './mask'

let last: { input: MaskInput; masker: Masker } | null = null

/** Made again only when the codes, the codings or the list have changed. */
export function maskerFor(input: MaskInput): Masker {
  if (last && last.input.codes === input.codes && last.input.sources === input.sources && last.input.redaction === input.redaction) return last.masker
  last = { input, masker: new Masker(input) }
  return last.masker
}

/** The mask of the project open in this window. Other windows get theirs
 *  with the data they are sent (see Masker and MaskInput). */
export function projectMasker(): Masker {
  return maskerFor({
    codes: useCodeStore.getState().codes, sources: useDocumentStore.getState().sources, redaction: useLabiiaState.getState().data.redaction
  })
}

/** The mask for what this window sends to an AI, over the project's own texts. */
export function projectAiMask(): AiMask {
  const { sources, sourceContents } = useDocumentStore.getState()
  const byGuid = new Map(sources.map((s) => [s.guid, s]))
  return aiMask(projectMasker(), sources.map((s) => s.guid), (guid, cell) => {
    if (!cell) return sourceContents[guid] ?? ''
    const survey = (byGuid.get(guid)?.formatData as SurveyFormatData | undefined)?.survey
    const answer = survey?.respondents.find((r) => r.id === cell.respondentId)?.answers[cell.questionId]
    return answer === undefined ? '' : buildCellText(answer)
  })
}

/** The print of what the open project hides now (see `maskFingerprint`). */
export function projectMaskFingerprint(): string {
  return maskFingerprint(projectMasker(), useDocumentStore.getState().sources, useLabiiaState.getState().data.redaction.terms)
}

/** Marks codes as sensitive, or takes the mark away. */
export function setSensitive(codeGuids: readonly string[], sensitive: boolean): boolean {
  const { redaction } = useLabiiaState.getState().data
  const now = new Set(redaction.sensitiveCodeGuids)
  const changed = codeGuids.filter((g) => now.has(g) !== sensitive)
  if (changed.length === 0 || editRefused()) return false
  for (const g of changed) if (sensitive) now.add(g); else now.delete(g)
  editLabiia((d) => ({ redaction: { ...d.redaction, sensitiveCodeGuids: [...now] } }))
  const name = useCodeStore.getState().findCode(changed[0])?.name
  recordEvent({
    scope: 'redaction', action: sensitive ? 'sensitive' : 'sensitive-off',
    target: changed.length === 1 ? { guid: changed[0], name } : undefined, counts: { codes: changed.length }
  })
  return true
}

/** Replaces the project's list of terms. The history says how many there
 *  are, never which: it may be shown to who must not know them. */
export function setTerms(terms: readonly { text: string; replacement: string }[]): boolean {
  const seen = new Set<string>()
  const clean = terms
    .map((t) => ({ text: t.text.replace(/\s+/g, ' ').trim(), replacement: t.replacement.trim() }))
    .filter((t) => t.text && !seen.has(t.text.toLowerCase()) && seen.add(t.text.toLowerCase()))
  const before = useLabiiaState.getState().data.redaction.terms
  if (JSON.stringify(before) === JSON.stringify(clean) || editRefused()) return false
  editLabiia((d) => ({ redaction: { ...d.redaction, terms: clean } }))
  recordEvent({ scope: 'redaction', action: 'terms', counts: { terms: clean.length } })
  return true
}
