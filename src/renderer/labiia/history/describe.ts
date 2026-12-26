/**
 * Each operation of the project's history in words, for the History window
 * and for reports. Scopes and actions are stored as keys, which don't depend
 * on anybody's language; only here do they become text.
 *
 * Every action the program records must be listed in EVENT_ACTIONS and have
 * a text in each language (test/renderer/history-describe.test.ts finds the
 * ones missing).
 */
import type { TFunction } from 'i18next'
import { formatDateTime } from '../../i18n'
import type { EventScope, ProjectEvent } from '../state/model'

export const EVENT_ACTIONS: Record<EventScope, readonly string[]> = {
  document: ['delete'],
  attribute: ['edit', 'paste', 'fill', 'update-from-sheet', 'properties', 'create', 'from-question', 'delete'],
  case: ['create', 'rename', 'role', 'delete', 'merge', 'whole-document', 'whole-document-off', 'speakers', 'aliases', 'speech', 'speech-off'],
  record: ['create', 'values', 'properties', 'evidence', 'evidence-off', 'delete', 'merge'],
  recordType: ['create', 'rename', 'properties', 'delete'],
  link: ['create', 'properties', 'delete', 'type-create'],
  citation: ['create', 'properties', 'delete'],
  'coding-batch': ['split', 'code-results', 'dictionary'],
  'text-edit': ['edit'],
  import: ['merged', 'documents', 'table', 'table-append', 'ocr'],
  export: ['transparency', 'annotations', 'table', 'figure', 'pdf', 'report', 'coded-pdf', 'codebook', 'corpus', 'ai-files', 'network', 'file'],
  reconcile: ['keep', 'union', 'intersection', 'adjusted', 'remove'],
  snapshot: ['created', 'restored'],
  ai: ['approve'],
  redaction: ['sensitive', 'sensitive-off', 'terms']
}

/** What an event may count, in the order it is said. */
const COUNTS = ['documents', 'pages', 'passages', 'codes', 'cases', 'records', 'fields', 'links', 'attributes', 'values', 'subjects', 'respondents', 'rows', 'items', 'terms', 'coders', 'added', 'removed', 'changes',
  'charactersAdded', 'charactersRemoved', 'passagesAltered', 'passagesLost', 'quotesLost', 'memosDetached']

export const eventScopeLabel = (scope: EventScope, t: TFunction): string =>
  scope in EVENT_ACTIONS ? t(`labiia.history.scope.${scope}`) : scope

/** What was done: "Case created". An action a later version recorded is shown by its key. */
export function eventTitle(event: ProjectEvent, t: TFunction): string {
  return EVENT_ACTIONS[event.scope]?.includes(event.action)
    ? t(`labiia.history.event.${event.scope}.${event.action}`)
    : `${eventScopeLabel(event.scope, t)}: ${event.action}`
}

/** Values that are keys or dates are said in words; what a person typed stays. */
function said(event: ProjectEvent, value: string, t: TFunction): string {
  if (event.scope === 'case' && event.action === 'role' && (value === 'participant' || value === 'moderator')) {
    return t(`labiia.history.value.${value}`)
  }
  if (event.scope === 'export' && (value === 'masked' || value === 'unmasked')) return t(`labiia.history.value.${value}`)
  if (event.scope === 'snapshot' && event.action === 'restored') {
    const date = new Date(value)
    if (!Number.isNaN(date.getTime())) return formatDateTime(date, { dateStyle: 'short', timeStyle: 'short' })
  }
  return value
}

/** On what, what changed and how many: "Ana · 3 passages". */
export function eventDetails(event: ProjectEvent, t: TFunction): string {
  const before = event.before ? said(event, event.before, t) : ''
  const after = event.after ? said(event, event.after, t) : ''
  const change = before && after ? `${before} → ${after}` : before || after
  const counts = COUNTS.flatMap((key) => {
    const n = event.counts?.[key]
    return n ? [t(`labiia.history.count.${key}`, { count: n })] : []
  }).join(', ')
  // A rename or a new name already says the name in the change.
  const target = event.target?.name && event.target.name !== after ? event.target.name : ''
  return [target, change, counts].filter(Boolean).join(' · ')
}

export function describeEvent(event: ProjectEvent, t: TFunction): string {
  const details = eventDetails(event, t)
  return details ? `${eventTitle(event, t)}: ${details}` : eventTitle(event, t)
}
