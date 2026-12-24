/** The dialogs of the Cases panel. */
import { useId, useMemo, useState, type FormEvent, type KeyboardEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import { useDocumentStore } from '../../stores/document-store'
import { useQueryStore } from '../../stores/query-store'
import { foldForSearch } from '../../utils/apply-coding'
import { useCodeColourPresets } from '../../utils/code-colours'
import { keyActivate } from '../../utils/key-activate'
import type { CaseRole } from '../state/model'
import { WindowedList } from '../windowed-list'
import { lostWith, wholeDocumentsOf, type CaseIndex } from './cases-panel-model'
import { createCase, deleteCases, mergeCases, nameKey, recolorCase, setCaseAliases, setWholeDocuments, type ProjectCase } from './edit'
import { beforeBulkChange } from '../snapshots/auto'

export type CasesDialogState =
  | { kind: 'new' }
  | { kind: 'merge'; guids: string[]; into: string }
  | { kind: 'delete'; guids: string[] }
  | { kind: 'color'; guids: string[] }
  | { kind: 'aliases'; guid: string }
  | { kind: 'whole'; guid: string }
  | { kind: 'speech'; guids: string[] }

interface Props {
  state: CasesDialogState
  cases: ProjectCase[]
  index: CaseIndex
  /** `created`: the new case, to be selected. */
  onClose: (created?: string) => void
}

export function CasesDialog({ state, cases, index, onClose }: Props) {
  const byGuid = useMemo(() => new Map(cases.map((c) => [c.codeGuid, c])), [cases])
  const there = (guids: string[]): ProjectCase[] => guids.flatMap((g) => byGuid.get(g) ?? [])
  switch (state.kind) {
    case 'new': return <NewCase cases={cases} onClose={onClose} />
    case 'merge': {
      const chosen = there(state.guids)
      return chosen.length < 2 ? null : <Merge chosen={chosen} into={state.into} index={index} onClose={onClose} />
    }
    case 'delete': {
      const chosen = there(state.guids)
      return chosen.length === 0 ? null : <Delete chosen={chosen} index={index} onClose={onClose} />
    }
    case 'color': {
      const chosen = there(state.guids)
      return chosen.length === 0 ? null : <Colour chosen={chosen} onClose={onClose} />
    }
    case 'aliases': {
      const one = byGuid.get(state.guid)
      return one ? <Aliases one={one} onClose={onClose} /> : null
    }
    case 'whole': {
      const one = byGuid.get(state.guid)
      return one ? <WholeDocuments one={one} cases={cases} onClose={onClose} /> : null
    }
    case 'speech': {
      const chosen = there(state.guids)
      return chosen.length === 0 ? null : <Speech chosen={chosen} index={index} onClose={onClose} />
    }
  }
}

/** Every passage of these cases, in the query results. */
export function showPassages(guids: readonly string[]): void {
  const conditions = guids.map((codeGuid) => ({ type: 'code' as const, codeGuid }))
  useQueryStore.getState().setComplexQuery({
    documentFilter: {},
    codeCondition: conditions.length === 1 ? conditions[0] : { type: 'or', conditions }
  })
}

function Dialog({ title, onClose, width = 420, children }: { title: string; onClose: () => void; width?: number; children: ReactNode }) {
  const id = useId()
  const onKeyDown = (e: KeyboardEvent): void => {
    // Keys typed in a dialog never reach the panels behind it.
    if (e.key === 'Delete' || e.key === 'Backspace') e.stopPropagation()
    if (e.key === 'Escape') {
      e.stopPropagation()
      onClose()
    }
  }
  return createPortal(
    <div className="modal-overlay" onClick={(e) => e.stopPropagation()}>
      <div className="modal labiia-cases-dialog" role="dialog" aria-modal="true" aria-labelledby={id} onKeyDown={onKeyDown} style={{ width }}>
        <h2 id={id}>{title}</h2>
        {children}
      </div>
    </div>,
    document.body
  )
}

function Buttons({ onClose, label, danger, disabled, onConfirm }: {
  onClose: () => void
  label: string
  danger?: boolean
  disabled?: boolean
  /** Without it, the button submits the form it is in. */
  onConfirm?: () => void
}) {
  const { t } = useTranslation()
  return (
    <div className="modal-actions">
      <button type="button" className="secondary" onClick={onClose}>{t('common.cancel')}</button>
      <button type={onConfirm ? 'button' : 'submit'} className={danger ? 'danger' : undefined} disabled={disabled} onClick={onConfirm}>{label}</button>
    </div>
  )
}

function NewCase({ cases, onClose }: { cases: ProjectCase[]; onClose: Props['onClose'] }) {
  const { t } = useTranslation()
  const [name, setName] = useState('')
  const [role, setRole] = useState<CaseRole>('participant')
  const same = name.trim() ? cases.find((c) => nameKey(c.name) === nameKey(name)) : undefined
  const submit = (e: FormEvent): void => {
    e.preventDefault()
    if (!name.trim()) return
    onClose(createCase(name, { role }) ?? undefined)
  }
  return (
    <Dialog title={t('labiia.cases.panel.new')} onClose={() => onClose()}>
      <form onSubmit={submit}>
        <label className="labiia-cases-field">
          {t('labiia.cases.panel.name')}
          <input type="text" value={name} autoFocus onChange={(e) => setName(e.target.value)} />
        </label>
        <fieldset className="labiia-cases-choices">
          <legend>{t('labiia.cases.panel.roleFilter')}</legend>
          {(['participant', 'moderator'] as const).map((r) => (
            <label key={r}>
              <input type="radio" name="labiia-case-role" checked={role === r} onChange={() => setRole(r)} />
              {t(`labiia.cases.panel.${r}`)}
            </label>
          ))}
        </fieldset>
        {same && <p role="status" className="labiia-cases-note">{t('labiia.cases.panel.nameExists', { name: same.name })}</p>}
        <Buttons onClose={() => onClose()} label={t('common.create')} disabled={!name.trim()} />
      </form>
    </Dialog>
  )
}

function Merge({ chosen, into, index, onClose }: { chosen: ProjectCase[]; into: string; index: CaseIndex; onClose: Props['onClose'] }) {
  const { t } = useTranslation()
  const [kept, setKept] = useState(into)
  return (
    <Dialog title={t('labiia.cases.panel.mergeTitle')} onClose={() => onClose()} width={460}>
      <fieldset className="labiia-cases-choices labiia-cases-scroll">
        <legend>{t('labiia.cases.panel.mergeQuestion')}</legend>
        {chosen.map((c) => (
          <label key={c.codeGuid}>
            <input type="radio" name="labiia-case-kept" checked={kept === c.codeGuid} onChange={() => setKept(c.codeGuid)} />
            <span className="color-pip" style={{ background: c.color || '#888' }} />
            <span className="labiia-cases-grow">{c.name}</span>
            <span className="labiia-cases-note">{t('labiia.cases.panel.rowPassages', { count: index.get(c.codeGuid)?.passages ?? 0 })}</span>
          </label>
        ))}
      </fieldset>
      <p>{t('labiia.cases.panel.mergeExplain')}</p>
      <p className="labiia-cases-note">{t('labiia.cases.panel.mergeKeeps')}</p>
      <Buttons
        onClose={() => onClose()}
        label={t('labiia.cases.panel.merge')}
        onConfirm={() => {
          mergeCases(chosen.map((c) => c.codeGuid), kept)
          onClose(kept)
        }}
      />
    </Dialog>
  )
}

function Delete({ chosen, index, onClose }: { chosen: ProjectCase[]; index: CaseIndex; onClose: Props['onClose'] }) {
  const { t } = useTranslation()
  const guids = chosen.map((c) => c.codeGuid)
  const lost = lostWith(guids, index)
  const title = chosen.length === 1
    ? t('labiia.cases.panel.deleteOneTitle', { name: chosen[0].name })
    : t('labiia.cases.panel.deleteManyTitle', { count: chosen.length })
  return (
    <Dialog title={title} onClose={() => onClose()}>
      <p>
        {lost.documents === 0
          ? t('labiia.cases.panel.deleteNothing')
          : t('labiia.cases.panel.deleteLoses', {
              passages: t('labiia.cases.panel.rowPassages', { count: lost.passages }),
              documents: t('labiia.cases.panel.rowDocuments', { count: lost.documents })
            })}
      </p>
      <p className="labiia-cases-note">{t('labiia.cases.panel.deleteKeeps')}</p>
      <Buttons
        onClose={() => onClose()}
        label={t('common.delete')}
        danger
        onConfirm={async () => {
          if (guids.length > 1) await beforeBulkChange(t('labiia.snapshots.reason.deleteCases')) // several at once
          deleteCases(guids)
          onClose()
        }}
      />
    </Dialog>
  )
}

function Colour({ chosen, onClose }: { chosen: ProjectCase[]; onClose: Props['onClose'] }) {
  const { t } = useTranslation()
  const presets = useCodeColourPresets()
  const paint = (color: string): void => {
    for (const c of chosen) recolorCase(c.codeGuid, color)
  }
  return (
    <Dialog title={t('codes.chooseColorHeading')} onClose={() => onClose()} width={260}>
      <div className="labiia-cases-swatches">
        {presets.map((c) => (
          <div
            {...keyActivate({ label: `${t('codes.changeColor')} ${c}` })}
            key={c}
            className={`labiia-cases-swatch${c === chosen[0].color ? ' current' : ''}`}
            style={{ background: c }}
            onClick={() => {
              paint(c)
              onClose()
            }}
          />
        ))}
      </div>
      <label className="labiia-cases-field">
        {t('codes.custom')}
        <input type="color" value={chosen[0].color || '#888888'} onChange={(e) => paint(e.target.value)} />
      </label>
      <div className="modal-actions">
        <button type="button" autoFocus onClick={() => onClose()}>{t('common.done')}</button>
      </div>
    </Dialog>
  )
}

function Aliases({ one, onClose }: { one: ProjectCase; onClose: Props['onClose'] }) {
  const { t } = useTranslation()
  const [names, setNames] = useState(one.aliases)
  const [typed, setTyped] = useState('')
  const withTyped = (): string[] => (typed.trim() ? [...names, typed.trim()] : names)
  const add = (e: FormEvent): void => {
    e.preventDefault()
    setNames(withTyped())
    setTyped('')
  }
  return (
    <Dialog title={t('labiia.cases.panel.aliasesTitle', { name: one.name })} onClose={() => onClose()}>
      <p className="labiia-cases-note">{t('labiia.cases.panel.aliasesExplain')}</p>
      {names.length === 0 && <p>{t('labiia.cases.panel.noAliases')}</p>}
      <ul className="labiia-cases-aliases labiia-cases-scroll">
        {names.map((name, i) => (
          <li key={`${i}:${name}`}>
            <span className="labiia-cases-grow">{name}</span>
            <button type="button" className="secondary" aria-label={t('labiia.cases.panel.removeAlias', { name })} onClick={() => setNames(names.filter((_, at) => at !== i))}>
              {t('common.remove')}
            </button>
          </li>
        ))}
      </ul>
      <form className="labiia-cases-add" onSubmit={add}>
        <input type="text" value={typed} autoFocus aria-label={t('labiia.cases.panel.aliasNew')} placeholder={t('labiia.cases.panel.aliasNew')} onChange={(e) => setTyped(e.target.value)} />
        <button type="submit" className="secondary" disabled={!typed.trim()}>{t('common.add')}</button>
      </form>
      <Buttons
        onClose={() => onClose()}
        label={t('common.save')}
        onConfirm={() => {
          setCaseAliases(one.codeGuid, withTyped())
          onClose()
        }}
      />
    </Dialog>
  )
}

function WholeDocuments({ one, cases, onClose }: { one: ProjectCase; cases: ProjectCase[]; onClose: Props['onClose'] }) {
  const { t } = useTranslation()
  const sources = useDocumentStore((s) => s.sources)
  // A survey has many people's answers: it can't be all one person's.
  const documents = useMemo(() => sources.filter((s) => s.sourceType !== 'survey'), [sources])
  const ownerOf = useMemo(() => {
    const out = new Map<string, ProjectCase>()
    for (const c of cases) if (c.codeGuid !== one.codeGuid) for (const g of c.wholeSourceGuids) out.set(g, c)
    return out
  }, [cases, one.codeGuid])
  const [chosen, setChosen] = useState(() => new Set(one.wholeSourceGuids))
  const [search, setSearch] = useState('')
  const sought = foldForSearch(search.trim())
  const listed = sought ? documents.filter((d) => foldForSearch(d.name).includes(sought)) : documents
  const toggle = (guid: string): void => {
    const next = new Set(chosen)
    if (!next.delete(guid)) next.add(guid)
    setChosen(next)
  }
  const save = (): void => {
    const before = new Set(one.wholeSourceGuids)
    const added = documents.filter((d) => chosen.has(d.guid) && !before.has(d.guid)).map((d) => d.guid)
    const removed = documents.filter((d) => !chosen.has(d.guid) && before.has(d.guid)).map((d) => d.guid)
    // Made together, so one Undo takes back both.
    setWholeDocuments(added, one.codeGuid)
    setWholeDocuments(removed, null)
    onClose()
  }
  return (
    <Dialog title={t('labiia.cases.panel.wholeTitle', { name: one.name })} onClose={() => onClose()} width={460}>
      <p className="labiia-cases-note">{t('labiia.cases.panel.wholeExplain')}</p>
      <input type="text" className="labiia-cases-wide" value={search} autoFocus aria-label={t('labiia.cases.panel.wholeSearch')} placeholder={t('labiia.cases.panel.wholeSearch')} onChange={(e) => setSearch(e.target.value)} />
      <div className="labiia-cases-documents">
        {listed.length === 0 && <p className="labiia-cases-note">{t('labiia.cases.panel.noDocuments')}</p>}
        <WindowedList items={listed} estimate={24} keyOf={(d) => d.guid} render={(d) => {
          const owner = ownerOf.get(d.guid)
          return (
            <label>
              <input type="checkbox" checked={chosen.has(d.guid)} onChange={() => toggle(d.guid)} />
              <span className="labiia-cases-grow">{d.name}</span>
              {owner && <span className="labiia-cases-note">{t('labiia.cases.panel.wholeOther', { name: owner.name })}</span>}
            </label>
          )
        }} />
      </div>
      <Buttons onClose={() => onClose()} label={t('common.save')} onConfirm={save} />
    </Dialog>
  )
}

/** What the cases say when part of it is whole documents, which have no
 *  passages to list in the query results. */
function Speech({ chosen, index, onClose }: { chosen: ProjectCase[]; index: CaseIndex; onClose: Props['onClose'] }) {
  const { t } = useTranslation()
  const sources = useDocumentStore((s) => s.sources)
  const guids = chosen.map((c) => c.codeGuid)
  const whole = useMemo(() => wholeDocumentsOf(chosen.map((c) => c.codeGuid), chosen, sources), [chosen, sources])
  const { passages } = lostWith(guids, index)
  const title = chosen.length === 1
    ? t('labiia.cases.panel.speechTitle', { name: chosen[0].name })
    : t('labiia.cases.panel.speechManyTitle', { count: chosen.length })
  return (
    <Dialog title={title} onClose={() => onClose()} width={460}>
      {whole.length === 0 && passages === 0 && <p>{t('labiia.cases.panel.speechNone')}</p>}
      {whole.length > 0 && (
        <>
          <p>{t('labiia.cases.panel.speechWhole')}</p>
          <div className="labiia-cases-documents">
            <WindowedList items={whole} estimate={28} keyOf={(d) => d.guid} render={(d) => (
              <div className="labiia-cases-document">
                <span className="labiia-cases-grow">{d.name}</span>
                <button
                  type="button"
                  className="secondary"
                  aria-label={t('labiia.cases.panel.openDocument', { name: d.name })}
                  onClick={() => {
                    useDocumentStore.getState().viewDocument(d.guid)
                    onClose()
                  }}
                >
                  {t('common.open')}
                </button>
              </div>
            )} />
          </div>
        </>
      )}
      <div className="modal-actions">
        <button type="button" className="secondary" autoFocus onClick={() => onClose()}>{t('common.close')}</button>
        {passages > 0 && (
          <button
            type="button"
            onClick={() => {
              showPassages(guids)
              onClose()
            }}
          >
            {t('labiia.cases.panel.speechPassages', { count: passages })}
          </button>
        )}
      </div>
    </Dialog>
  )
}
