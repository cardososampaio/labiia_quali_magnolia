/** What the card of a record says on a map, worked out whenever it is drawn. */
import { currentLanguage, t } from '../../i18n'
import { useCodeStore } from '../../stores/code-store'
import { useDocumentStore } from '../../stores/document-store'
import { showValue } from '../records/field-values'
import { createSubjectNames } from '../records/subject-names'
import type { LabiiaData } from '../state/model'
import { labiiaData } from '../state/store'
import { systemCodes } from '../system-codes'

export interface RecordCard {
  /** The type's name. */
  type: string
  color?: string
  /** Who or what the record is about; empty when it says nothing. */
  about: string
  lines: { name: string; value: string }[]
}

/** How many fields a card has room for. */
const FIELDS_SHOWN = 3

/** Null for a record that was deleted. */
export function recordCard(recordGuid: string, data: LabiiaData = labiiaData()): RecordCard | null {
  const record = data.records.find((r) => r.guid === recordGuid)
  const type = record && data.recordTypes.find((x) => x.guid === record.typeGuid)
  if (!record || !type) return null
  const codes = useCodeStore.getState().codes
  const about = record.about
    ? createSubjectNames(useDocumentStore.getState().sources, systemCodes('cases', codes))(record.about)
    : undefined
  return {
    type: type.name,
    color: useCodeStore.getState().findCode(type.codeGuid)?.color,
    about: about ? t('labiia.links.map.about', { name: about }) : '',
    lines: type.fields.slice(0, FIELDS_SHOWN).map((f) => ({
      name: f.name,
      value: showValue(f, record.values[f.guid], currentLanguage()) || '—'
    }))
  }
}

/** The name a record's box goes by, kept with it for when the record is gone. */
export function recordLabel(recordGuid: string): string {
  const card = recordCard(recordGuid)
  if (!card) return ''
  return [card.type, card.about || (card.lines[0]?.value ?? '')].filter(Boolean).join(' · ')
}
