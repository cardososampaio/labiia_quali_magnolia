/**
 * What of the extraction records is on screen: the panel, the form of one
 * record, the editor of a record type and the table. Other parts of the
 * program (the reader, the reports, the map) open them through these
 * functions.
 *
 * The form floats beside the text instead of covering it, so it stays open
 * while passages are read and selected.
 */
import { create } from 'zustand'
import type { PendingSelection } from '../../stores/pending-selection-store'
import { editRefused } from '../state/edit'
import type { EvidenceRef, SubjectRef } from '../state/model'
import { labiiaData, useLabiiaState } from '../state/store'

export interface NewRecordRequest {
  typeGuid?: string
  /** What is selected in a document. */
  selection?: PendingSelection
  /** Passages already known by their place (a query result, a table). */
  passages?: EvidenceRef[]
  about?: SubjectRef
}

export type RecordFormState =
  | { kind: 'edit'; key: number; recordGuid: string }
  | ({ kind: 'new'; key: number; typeGuid: string } & Omit<NewRecordRequest, 'typeGuid'>)

interface RecordsUi {
  form: RecordFormState | null
  /** Whether the record being made has something typed or added to it. */
  draftDirty: boolean
  /** What was asked for while such a draft was open: the form asks first. */
  waiting: RecordFormState | null
  /** The type editor: one type, or a new one. `then` is the record that was
   *  asked for when there was no type to make it of. */
  types: { key: number; typeGuid?: string; then?: NewRecordRequest } | null
  table: { typeGuid?: string } | null
  /** The record the panel should scroll to; `n` tells one request from the next. */
  reveal: { guid: string; n: number } | null
  /** The panel: closing it is remembered on this computer. */
  closed: boolean
  opened: boolean
}

const STORAGE_KEY = 'labiia.recordsPanelClosed'

function readClosed(): boolean {
  try { return localStorage.getItem(STORAGE_KEY) === '1' } catch { return false }
}

export const useRecordsUi = create<RecordsUi>(() => ({
  form: null, draftDirty: false, waiting: null, types: null, table: null, reveal: null, closed: readClosed(), opened: false
}))

let keys = 0
const nextKey = (): number => ++keys

// ── The panel ───────────────────────────────────────────────────────

function choose(open: boolean): void {
  useRecordsUi.setState({ closed: !open, opened: open })
  try { localStorage.setItem(STORAGE_KEY, open ? '0' : '1') } catch { /* viewing convenience only */ }
}

export const closeRecordsPanel = (): void => choose(false)
export const openRecordsPanel = (): void => choose(true)

/** A project without record types has no use for the panel: it appears by
 *  itself with the first one. */
export function recordsPanelShown(state: Pick<RecordsUi, 'closed' | 'opened'>, hasTypes: boolean): boolean {
  return !state.closed && (state.opened || hasTypes)
}

export function useRecordsPanelShown(): boolean {
  const there = useLabiiaState((s) => s.data.recordTypes.length > 0)
  return useRecordsUi((s) => recordsPanelShown(s, there))
}

/** The View tab's button and menu item. */
export function toggleRecordsPanel(): void {
  choose(!recordsPanelShown(useRecordsUi.getState(), labiiaData().recordTypes.length > 0))
}

export function revealRecord(guid: string): void {
  useRecordsUi.setState((s) => ({ reveal: { guid, n: (s.reveal?.n ?? 0) + 1 } }))
}

// ── The form ────────────────────────────────────────────────────────

/** Shows a form, unless it would throw away a record half filled in. */
function showForm(form: RecordFormState): void {
  const { form: open, draftDirty } = useRecordsUi.getState()
  if (open?.kind === 'new' && draftDirty) useRecordsUi.setState({ waiting: form })
  else useRecordsUi.setState({ form, draftDirty: false, waiting: null })
}

export function openRecord(recordGuid: string): void {
  const open = useRecordsUi.getState().form
  if (open?.kind === 'edit' && open.recordGuid === recordGuid) return
  if (!labiiaData().records.some((r) => r.guid === recordGuid)) return
  showForm({ kind: 'edit', key: nextKey(), recordGuid })
}

export function closeRecordForm(): void {
  useRecordsUi.setState({ form: null, draftDirty: false, waiting: null })
}

/** The form for a new record. It is only made when confirmed there; without
 *  any record type, making one comes first. */
export function openNewRecord(request: NewRecordRequest = {}): void {
  if (editRefused()) return
  const { recordTypes } = labiiaData()
  const typeGuid = recordTypes.some((t) => t.guid === request.typeGuid) ? request.typeGuid : recordTypes[0]?.guid
  if (!typeGuid) {
    useRecordsUi.setState({ types: { key: nextKey(), then: request } })
    return
  }
  showForm({ ...request, kind: 'new', key: nextKey(), typeGuid })
}

/** Gives up the half-filled draft for what was asked meanwhile. */
export function takeWaitingForm(): void {
  const { waiting } = useRecordsUi.getState()
  if (waiting) useRecordsUi.setState({ form: waiting, draftDirty: false, waiting: null })
}

export function keepDraft(): void {
  useRecordsUi.setState({ waiting: null })
}

// ── Types and table ─────────────────────────────────────────────────

/** The editor of a record type; without one, of a new type. */
export function openRecordTypes(typeGuid?: string): void {
  if (editRefused()) return
  useRecordsUi.setState({ types: { key: nextKey(), ...(typeGuid ? { typeGuid } : {}) } })
}

export function closeRecordTypes(): void {
  useRecordsUi.setState({ types: null })
}

/** Without any record type there is no table yet: the first type comes first. */
export function openRecordsTable(typeGuid?: string): void {
  if (labiiaData().recordTypes.length === 0) return openRecordTypes()
  useRecordsUi.setState({ table: typeGuid ? { typeGuid } : {} })
}

export function closeRecordsTable(): void {
  useRecordsUi.setState({ table: null })
}

/** What is open belongs to the project it was opened on. */
export function closeRecordWindows(): void {
  useRecordsUi.setState({ form: null, draftDirty: false, waiting: null, types: null, table: null, reveal: null, opened: false })
}
