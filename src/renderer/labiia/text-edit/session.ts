/**
 * Editing an imported document's text: turned on by the person, kept apart
 * from the project while typing (the text field has its own undo), and
 * written in one step when concluded, with everything that points into the
 * text moved along and the loss of coded passages shown first.
 */
import { create } from 'zustand'
import { t } from '../../i18n'
import { useDocumentStore } from '../../stores/document-store'
import { useCodeStore } from '../../stores/code-store'
import { useQuoteStore } from '../../stores/quote-store'
import { useMemoStore } from '../../stores/memo-store'
import { useAiStore } from '../../stores/ai-store'
import { useProjectStore } from '../../stores/project-store'
import { usePendingSelectionStore } from '../../stores/pending-selection-store'
import { closeUndoStep } from '../../stores/undo-store'
import type { TextSource } from '../../models/types'
import { editLabiia, editRefused, recordEvent } from '../state/edit'
import { useLabiiaState } from '../state/store'
import { beforeBulkChange } from '../snapshots/auto'
import { useAiRunState } from '../ai/start-run'
import { useAiRunsStore } from '../ai/ai-runs-store'
import { asEdited } from './diff'
import { planEdit, type EditPlan } from './plan'
import { allMapElements, putPatch, useTextEdits, type TextPatch } from './undo'

interface Session {
  editing: {
    sourceGuid: string
    name: string
    /** The document's text when editing began: what the draft is a change of. */
    base: string
    /** Where to put the caret, in the text field's own units. */
    caret?: number
  } | null
  /** The draft differs from the base. */
  changed: boolean
  /** Shown before concluding an edit that loses or changes what was coded. */
  review: { plan: EditPlan; after?: () => void } | null
  concluding: boolean
}

export const useTextEdit = create<Session>(() => ({ editing: null, changed: false, review: null, concluding: false }))

/** The text being written. Outside the store: a long text must not redraw
 *  anything while it's typed. */
let draft = ''
/** The base as a text field holds it. */
let editedBase = ''
/** What the text field starts from (again, after a tab switch). */
export const currentDraft = (): string => draft

export function setDraft(text: string): void {
  draft = text
  const { editing, changed } = useTextEdit.getState()
  const now = text !== editedBase
  if (editing && now !== changed) useTextEdit.setState({ changed: now })
}

/** Text and Markdown documents: not PDFs (and what was converted into one),
 *  media, surveys, transcripts, nor notes, which are always editable. */
export function isEditableText(source: TextSource, sourceType: string | undefined): boolean {
  if (sourceType !== undefined && sourceType !== 'text' && sourceType !== 'markdown') return false
  if (source.sourceType !== undefined && source.sourceType !== 'text' && source.sourceType !== 'markdown') return false
  const data = source.formatData as { pdfBase64?: unknown; pdfFilePath?: unknown; lineTimes?: unknown } | undefined
  return !data?.pdfBase64 && !data?.pdfFilePath && !data?.lineTimes
}

const say = (message: string): void => { void window.api.showMessage(message, 'info') }

function aiRunning(): boolean {
  return !!useAiRunState.getState().runningId || Object.values(useAiRunsStore.getState().live).some((run) => run.status === 'running')
}

function end(): void {
  draft = editedBase = ''
  useTextEdit.setState({ editing: null, changed: false, review: null, concluding: false })
}

/** Turns editing on for a document. `caretAt` is a position in code points. */
export function startEdit(sourceGuid: string, caretAt?: number): boolean {
  const { editing, changed } = useTextEdit.getState()
  if (editing?.sourceGuid === sourceGuid) return true
  const { sources, sourceContents } = useDocumentStore.getState()
  if (editing && changed && sources.some((s) => s.guid === editing.sourceGuid)) {
    say(t('labiia.textEdit.otherOpen', { name: editing.name }))
    return false
  }
  const source = sources.find((s) => s.guid === sourceGuid)
  const base = sourceContents[sourceGuid]
  if (!source || base === undefined || !isEditableText(source, source.sourceType) || editRefused()) return false
  if (aiRunning()) { say(t('labiia.textEdit.aiRunning')); return false }
  draft = editedBase = asEdited(base)
  const caret = caretAt === undefined ? undefined : asEdited(Array.from(base).slice(0, caretAt).join('')).length
  // Nothing stays selected to be coded while the text is being changed.
  usePendingSelectionStore.getState().setSelection(null)
  useTextEdit.setState({ editing: { sourceGuid, name: source.name, base, caret }, changed: false, review: null, concluding: false })
  return true
}

/** Leaves editing, asking first when something typed would be lost. False when the person stays. */
export async function cancelEdit(): Promise<boolean> {
  const { editing, changed } = useTextEdit.getState()
  if (!editing) return true
  if (changed && !(await window.api.askConfirm(t('labiia.textEdit.discardConfirm', { name: editing.name }), t('labiia.textEdit.discard')))) return false
  end()
  return true
}

function buildPlan(sourceGuid: string): EditPlan | null {
  const { sources, sourceContents } = useDocumentStore.getState()
  const source = sources.find((s) => s.guid === sourceGuid)
  const before = sourceContents[sourceGuid]
  if (!source || before === undefined) return null
  const { data } = useLabiiaState.getState()
  const ai = useAiStore.getState()
  return planEdit({
    source, before, edited: draft,
    codes: useCodeStore.getState().codes,
    quotes: useQuoteStore.getState().quotes,
    memos: useMemoStore.getState().memos,
    records: data.records, links: data.links, citations: data.citations,
    proposals: ai.proposals, passages: ai.refs.passages,
    elements: allMapElements()
  })
}

/** The document is as it was when editing began, and may be changed. */
function stillEditable(): boolean {
  const { editing } = useTextEdit.getState()
  if (!editing) return false
  const { sources, sourceContents } = useDocumentStore.getState()
  if (!sources.some((s) => s.guid === editing.sourceGuid)) { end(); return false }
  if (sourceContents[editing.sourceGuid] !== editing.base) { say(t('labiia.textEdit.changedOutside')); return false }
  if (editRefused()) return false
  if (aiRunning()) { say(t('labiia.textEdit.aiRunning')); return false }
  return true
}

/** The whole edit as one change to the project, which one Undo takes back. */
function apply(plan: EditPlan, justification: string): void {
  const { sourceGuid: guid, base: before } = useTextEdit.getState().editing!
  closeUndoStep()
  const patch: TextPatch = {
    sourceGuid: guid, before, after: plan.content,
    memoIds: new Set(useMemoStore.getState().memos.map((m) => m.guid)),
    memos: plan.memos, elements: plan.elements, proposals: plan.proposals, passages: plan.passages
  }
  const source = { ...plan.source, modifyingUser: useProjectStore.getState().creatingUserGUID, modifiedDateTime: new Date().toISOString() }
  useDocumentStore.setState((s) => ({
    sources: s.sources.map((x) => (x.guid === guid ? source : x)),
    sourceContents: { ...s.sourceContents, [guid]: plan.content },
    scrollTarget: null
  }))
  if (plan.quotes !== useQuoteStore.getState().quotes) useQuoteStore.setState({ quotes: plan.quotes })
  editLabiia(() => ({ records: plan.records, links: plan.links, citations: plan.citations }))
  putPatch(patch, true)
  useTextEdits.setState((s) => ({ applied: [...s.applied, patch] }))
  const { impact } = plan
  const counts = Object.fromEntries(Object.entries({
    charactersAdded: plan.added, charactersRemoved: plan.removed,
    passagesAltered: impact.altered, passagesLost: impact.lost,
    cases: impact.cases.length, records: impact.records, quotesLost: impact.quotesLost, memosDetached: impact.memosLost
  }).filter(([, n]) => n > 0))
  const reason = justification.trim()
  recordEvent({ scope: 'text-edit', action: 'edit', target: { guid, name: source.name }, counts, ...(reason ? { justification: reason } : {}) })
  useProjectStore.getState().markDirty()
  closeUndoStep()
}

/**
 * "Done": writes the edit, or first shows what it would lose or change.
 * `after` runs once the text is in the project (to save it, say).
 */
export function concludeEdit(after?: () => void): void {
  const { editing, changed, concluding, review } = useTextEdit.getState()
  if (!editing || concluding || review) return
  if (!changed) { end(); after?.(); return }
  if (!stillEditable()) return
  const plan = buildPlan(editing.sourceGuid)
  if (!plan) return
  if (plan.content === editing.base) { end(); after?.(); return }
  if (plan.warn) { useTextEdit.setState({ review: { plan, after } }); return }
  apply(plan, '')
  end()
  after?.()
}

/** The person read what would be lost or changed, and goes on. */
export async function confirmConclude(justification: string): Promise<void> {
  const { review, editing, concluding } = useTextEdit.getState()
  if (!review || !editing || concluding) return
  useTextEdit.setState({ concluding: true })
  if (review.plan.impact.lost > 0) await beforeBulkChange(t('labiia.textEdit.restoreReason', { name: editing.name }))
  // Planned again: the restore point saves first, and time has passed.
  const plan = useTextEdit.getState().editing === editing && stillEditable() ? buildPlan(editing.sourceGuid) : null
  if (!plan) { useTextEdit.setState({ concluding: false, review: null }); return }
  apply(plan, justification)
  end()
  review.after?.()
}

export function backToEditing(): void {
  useTextEdit.setState({ review: null })
}

/** Ctrl+S with the edited document in view: conclude, then save. False when
 *  there's no edit there, and saving goes on as usual. */
export function concludeThenSave(save: () => void): boolean {
  const { editing } = useTextEdit.getState()
  if (!editing || useDocumentStore.getState().viewedDocumentGuid !== editing.sourceGuid) return false
  concludeEdit(save)
  return true
}
