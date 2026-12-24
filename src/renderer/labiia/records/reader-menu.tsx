/**
 * What a selected passage can do with records, in every reader's menu, and
 * the list from which a record is chosen to receive the passage.
 *
 * A project that uses no records gets a single item.
 */
import { useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import { create } from 'zustand'
import { Icon, faChevronDown, faChevronRight } from '../../components/Icon'
import type { Code } from '../../models/types'
import { useCodeStore } from '../../stores/code-store'
import { useDocumentStore } from '../../stores/document-store'
import type { PendingSelection } from '../../stores/pending-selection-store'
import { foldForSearch } from '../../utils/apply-coding'
import { formatNumber } from '../../i18n'
import { editRefused } from '../state/edit'
import { useLabiiaState } from '../state/store'
import { addEvidence } from './edit'
import { filledFields, subjectName } from './reader-card'
import { recordCodes } from './reader-marks'
import { openNewRecord } from './records-store'
import './reader.css'

/** The passage waiting for a record to be chosen. */
export const useRecordPicker = create<{ selection: PendingSelection | null }>(() => ({ selection: null }))

const INDENT = 30

export function RecordMenuItems({ selection, onDone }: { selection: PendingSelection; onDone: () => void }) {
  const { t } = useTranslation()
  const types = useLabiiaState((s) => s.data.recordTypes)
  const hasRecords = useLabiiaState((s) => s.data.records.length > 0)
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)

  // Opening the list makes the menu taller: keep its end on screen.
  useLayoutEffect(() => {
    const menu = open ? root.current?.closest<HTMLElement>('.context-menu') : undefined
    if (!menu) return
    const over = menu.getBoundingClientRect().bottom - (window.innerHeight - 4)
    if (over > 0) menu.style.top = `${Math.max(4, (parseFloat(menu.style.top) || 0) - over)}px`
  }, [open])

  const make = (typeGuid?: string) => {
    openNewRecord({ typeGuid, selection })
    onDone()
  }
  const choose = () => {
    if (!editRefused()) useRecordPicker.setState({ selection })
    onDone()
  }
  const arrows = (e: KeyboardEvent) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return
    e.preventDefault()
    setOpen((e.key === 'ArrowRight') !== (document.documentElement.dir === 'rtl'))
  }

  return (
    <div ref={root}>
      <div className="context-menu-separator" />
      {types.length === 0 && <div className="context-menu-item" onClick={() => make()}>{t('labiia.records.reader.new')}</div>}
      {types.length === 1 && (
        <div className="context-menu-item" onClick={() => make(types[0].guid)}>
          {t('labiia.records.reader.newOf', { type: types[0].name })}
        </div>
      )}
      {types.length > 1 && (
        <>
          <div
            className="context-menu-item"
            aria-haspopup="true"
            aria-expanded={open}
            onClick={() => setOpen((o) => !o)}
            onKeyDown={arrows}
          >
            <span style={{ flex: 1 }}>{t('labiia.records.reader.newFrom')}</span>
            <Icon icon={open ? faChevronDown : faChevronRight} style={{ fontSize: 10 }} />
          </div>
          {open && (
            <div style={{ maxHeight: 'max(120px, 30vh)', overflowY: 'auto' }}>
              {types.map((type) => (
                <div
                  key={type.guid}
                  className="context-menu-item user-text"
                  style={{ paddingBlock: 3, paddingInlineStart: INDENT }}
                  onClick={() => make(type.guid)}
                  onKeyDown={arrows}
                >
                  {type.name}
                </div>
              ))}
            </div>
          )}
        </>
      )}
      {hasRecords && <div className="context-menu-item" onClick={choose}>{t('labiia.records.reader.add')}</div>}
    </div>
  )
}

// ── Choosing the record ───────────────────────────────────────────────

/** Mounted once, by the document viewer. */
export function RecordPicker() {
  const selection = useRecordPicker((s) => s.selection)
  return selection ? <Picker selection={selection} /> : null
}

/** A longer list is narrowed by searching rather than scrolled through. */
const SHOWN = 100
const SEARCH_FROM = 8

interface Row {
  guid: string
  type: string
  color?: string
  about: string
  first: string
  here: boolean
  when: string
  words: string
}

function useRows(sourceGuid: string): Row[] {
  const { i18n } = useTranslation()
  const records = useLabiiaState((s) => s.data.records)
  const types = useLabiiaState((s) => s.data.recordTypes)
  const sources = useDocumentStore((s) => s.sources)
  const codes = useCodeStore((s) => s.codes)
  return useMemo(() => {
    const byType = new Map(types.map((t) => [t.guid, t]))
    const colors: Map<string, Code> = recordCodes(codes)
    const names = new Map<string, string>()
    const nameOf = (about: (typeof records)[number]['about']): string => {
      const key = JSON.stringify(about)
      let name = names.get(key)
      if (name === undefined) names.set(key, (name = subjectName(about, sources, codes)))
      return name
    }
    return records.flatMap((r): Row[] => {
      const type = byType.get(r.typeGuid)
      if (!type) return []
      const about = nameOf(r.about)
      const said = filledFields(r, type, i18n.language)
      const here = r.evidence.some((e) => e.sourceGuid === sourceGuid) || (!!r.about && r.about.kind !== 'case' && r.about.sourceGuid === sourceGuid)
      return [{
        guid: r.guid, type: type.name, color: colors.get(type.codeGuid)?.color, about,
        first: said[0] ? `${said[0].field.name}: ${said[0].text}` : '',
        here, when: r.modifiedAt ?? r.createdAt,
        words: foldForSearch([type.name, about, ...said.map((v) => v.text), r.note ?? ''].join(' '))
      }]
      // This document's first, then the latest ones.
    }).sort((a, b) => Number(b.here) - Number(a.here) || b.when.localeCompare(a.when))
  }, [records, types, sources, codes, sourceGuid, i18n.language])
}

function Picker({ selection }: { selection: PendingSelection }) {
  const { t } = useTranslation()
  const title = useId()
  const rows = useRows(selection.sourceGuid)
  const [query, setQuery] = useState('')
  const [already, setAlready] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const close = () => useRecordPicker.setState({ selection: null })

  const wanted = foldForSearch(query.trim()).split(/\s+/).filter(Boolean)
  const matching = wanted.length ? rows.filter((r) => wanted.every((w) => r.words.includes(w))) : rows
  const shown = matching.slice(0, SHOWN)
  const searching = rows.length > SEARCH_FROM

  const choose = (guid: string) => {
    if (addEvidence(guid, { selection }) > 0) close()
    else setAlready(true)
  }
  const onKeyDown = (e: KeyboardEvent) => {
    // Keys typed here never reach the document behind.
    e.stopPropagation()
    if (e.key === 'Escape') { close(); return }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
    e.preventDefault()
    const stops = [...(box.current?.querySelectorAll<HTMLElement>('input, [data-record-row]') ?? [])]
    stops[stops.indexOf(document.activeElement as HTMLElement) + (e.key === 'ArrowDown' ? 1 : -1)]?.focus()
  }
  const list = (here: boolean) => {
    const part = shown.filter((r) => r.here === here)
    if (part.length === 0) return null
    return (
      <>
        <h3>{t(here ? 'labiia.records.reader.here' : 'labiia.records.reader.others')}</h3>
        {part.map((r) => (
          <button key={r.guid} type="button" data-record-row="1" autoFocus={!searching && r === shown[0]} onClick={() => choose(r.guid)}>
            <span className="color-pip" style={{ background: r.color || '#888' }} />
            <span className="labiia-record-row-text user-text">
              <span>{[r.type, r.about].filter(Boolean).join(' · ')}</span>
              {r.first && <small>{r.first}</small>}
            </span>
          </button>
        ))}
      </>
    )
  }

  return createPortal(
    <div className="modal-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) close() }} onClick={(e) => e.stopPropagation()}>
      <div ref={box} className="modal labiia-record-picker" role="dialog" aria-modal="true" aria-labelledby={title} onKeyDown={onKeyDown}>
        <h2 id={title}>{t('labiia.records.reader.pickTitle')}</h2>
        {searching && (
          <input
            type="search"
            autoFocus
            value={query}
            aria-label={t('labiia.records.reader.search')}
            placeholder={t('labiia.records.reader.search')}
            onChange={(e) => { setQuery(e.target.value); setAlready(false) }}
          />
        )}
        <div className="labiia-record-rows">
          {list(true)}
          {list(false)}
          {matching.length === 0 && <p>{t('labiia.records.reader.none')}</p>}
        </div>
        {matching.length > SHOWN && (
          <p className="labiia-record-note">{t('labiia.records.reader.more', { shown: formatNumber(SHOWN), total: formatNumber(matching.length) })}</p>
        )}
        <p className="labiia-record-note" role="status">{already ? t('labiia.records.reader.already') : ''}</p>
        <div className="modal-actions">
          <button type="button" className="secondary" autoFocus={!searching && shown.length === 0} onClick={close}>{t('common.cancel')}</button>
        </div>
      </div>
    </div>,
    document.body
  )
}
