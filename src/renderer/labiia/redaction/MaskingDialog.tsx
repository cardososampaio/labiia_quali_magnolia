/**
 * "Mascaramento": which codes are sensitive and which names and places are
 * replaced in whatever leaves the program. It changes nothing on screen or in
 * the project's text.
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import { create } from 'zustand'
import { useTranslation } from 'react-i18next'
import { useCodeStore } from '../../stores/code-store'
import { useDocumentStore } from '../../stores/document-store'
import type { Code, SurveyFormatData } from '../../models/types'
import { buildCellText } from '../../utils/survey/cell-text'
import { useAiState } from '../ai/ai-project-state'
import { useLabiiaState } from '../state/store'
import { analyticCodes } from '../system-codes'
import { setSensitive, setTerms } from '.'
import { setManageMasking } from './ask'
import { MASK, sensitiveCodes } from './mask'
import { anonymisedNames, countTerms, givesAway, parseTermLines, termKey, withTerms, type FoundName, type Term } from './terms'
import './redaction.css'
import { keepTabInside } from '../cases/speakers-modal'

const useOpen = create<{ open: boolean }>(() => ({ open: false }))

export const openMasking = (): void => useOpen.setState({ open: true })
const close = (): void => useOpen.setState({ open: false })
setManageMasking(openMasking)

/** Mounted once in the main window. */
export function MaskingHost(): JSX.Element | null {
  const open = useOpen((s) => s.open)
  // Only the window that has the screen offers to open it from the question of an export.
  useEffect(() => setManageMasking(openMasking), [])
  return open ? <MaskingDialog /> : null
}

function* projectTexts(): Generator<string> {
  const { sources, sourceContents } = useDocumentStore.getState()
  for (const source of sources) {
    const survey = (source.formatData as SurveyFormatData | undefined)?.survey
    if (!survey) {
      yield sourceContents[source.guid] ?? ''
      continue
    }
    for (const r of survey.respondents) for (const answer of Object.values(r.answers)) yield buildCellText(answer)
  }
}

/** Every code with the path of the ones above it, in the tree's order. */
function codePaths(codes: readonly Code[], above: string[] = []): { guid: string; path: string }[] {
  return codes.flatMap((c) => [
    { guid: c.guid, path: [...above, c.name].join(' › ') },
    ...codePaths(c.children ?? [], [...above, c.name])
  ])
}

function SensitiveCodes(): JSX.Element {
  const { t } = useTranslation()
  const tree = useCodeStore((s) => s.codes)
  const redaction = useLabiiaState((s) => s.data.redaction)
  const [chosen, setChosen] = useState('')
  const all = useMemo(() => codePaths(analyticCodes(tree)), [tree])
  const hidden = useMemo(() => sensitiveCodes(tree, redaction), [tree, redaction])
  const marked = all.filter((c) => redaction.sensitiveCodeGuids.includes(c.guid))
  return (
    <>
      <h3>{t('labiia.redaction.screen.codes')}</h3>
      <p className="labiia-masking-note">{t('labiia.redaction.screen.codesHint')}</p>
      {marked.length > 0 && (
        <div className="labiia-masking-list">
          <table>
            <tbody>
              {marked.map((c) => (
                <tr key={c.guid}>
                  <td>{c.path}</td>
                  <td className="num">
                    <button type="button" className="secondary" aria-label={t('labiia.redaction.screen.unmarkName', { name: c.path })} onClick={() => setSensitive([c.guid], false)}>
                      {t('labiia.redaction.screen.unmark')}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className="labiia-masking-row">
        <select aria-label={t('labiia.redaction.screen.chooseCode')} value={chosen} onChange={(e) => setChosen(e.target.value)}>
          <option value="">{t('labiia.redaction.screen.chooseCode')}</option>
          {all.filter((c) => !hidden.has(c.guid)).map((c) => <option key={c.guid} value={c.guid}>{c.path}</option>)}
        </select>
        <button type="button" className="secondary" disabled={!chosen} onClick={() => { if (setSensitive([chosen], true)) setChosen('') }}>
          {t('labiia.redaction.screen.mark')}
        </button>
      </div>
    </>
  )
}

function TermRow({ term, count, save, remove }: { term: Term; count: number; save: (t: Term) => void; remove: () => void }): JSX.Element {
  const { t } = useTranslation()
  const [draft, setDraft] = useState(term)
  useEffect(() => setDraft(term), [term])
  const commit = (): void => {
    if (!draft.text.trim()) setDraft(term)
    else if (draft.text !== term.text || draft.replacement !== term.replacement) save(draft)
  }
  const field = (key: 'text' | 'replacement', label: string) => (
    <input
      type="text"
      aria-label={label}
      value={draft[key]}
      placeholder={key === 'replacement' ? MASK : undefined}
      onChange={(e) => setDraft({ ...draft, [key]: e.target.value })}
      onBlur={commit}
      onKeyDown={(e) => { if (e.key === 'Enter') commit() }}
    />
  )
  return (
    <tr>
      <td>{field('text', t('labiia.redaction.screen.term'))}</td>
      <td>{field('replacement', t('labiia.redaction.screen.substituteOf', { name: term.text }))}</td>
      <td className="num">{count}</td>
      <td className="num">
        <button type="button" className="secondary" aria-label={t('labiia.redaction.screen.removeName', { name: term.text })} onClick={remove}>
          {t('labiia.redaction.screen.remove')}
        </button>
      </td>
    </tr>
  )
}

function FromAnonymisation({ add }: { add: (terms: Term[]) => boolean }): JSX.Element | null {
  const { t } = useTranslation()
  const ai = useAiState((s) => s.ai)
  const analyses = (ai?.analyses ?? []).filter((a) => a.anonymize)
  const [id, setId] = useState('')
  const [found, setFound] = useState<FoundName[] | null>(null)
  const [picked, setPicked] = useState<Set<number>>(new Set())
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState('')
  if (analyses.length === 0) return <p className="labiia-masking-note">{t('labiia.redaction.screen.noAnonymised')}</p>
  const chosen = id || analyses[analyses.length - 1].id

  const look = async (): Promise<void> => {
    setBusy(true)
    setFailed('')
    setFound(null)
    try {
      const names = await anonymisedNames((texts) => window.api.ai.unanonymize(chosen, texts))
      setFound(names)
      setPicked(new Set())
    } catch (e) {
      setFailed(t('labiia.redaction.screen.anonymisedFailed', { detail: String(e) }))
    } finally {
      setBusy(false)
    }
  }
  const toggle = (i: number): void => {
    const next = new Set(picked)
    if (next.has(i)) next.delete(i)
    else next.add(i)
    setPicked(next)
  }

  return (
    <>
      <div className="labiia-masking-row">
        <select aria-label={t('labiia.redaction.screen.analysis')} value={chosen} onChange={(e) => { setId(e.target.value); setFound(null) }}>
          {analyses.map((a) => <option key={a.id} value={a.id}>{`${a.createdAt.slice(0, 10)} · ${a.question.slice(0, 60)}`}</option>)}
        </select>
        <button type="button" className="secondary" disabled={busy} onClick={() => void look()}>{t('labiia.redaction.screen.bringNames')}</button>
      </div>
      {failed && <p role="alert">{failed}</p>}
      {found && found.length === 0 && <p className="labiia-masking-note">{t('labiia.redaction.screen.noNames')}</p>}
      {found && found.length > 0 && (
        <>
          <div className="labiia-masking-list">
            <table>
              <tbody>
                {found.map((n, i) => (
                  <tr key={n.substitute}>
                    <td>
                      <label className="labiia-masking-row">
                        <input type="checkbox" checked={picked.has(i)} onChange={() => toggle(i)} />
                        <span>{n.name}</span>
                      </label>
                    </td>
                    <td>{n.substitute}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="labiia-masking-row">
            <button type="button" className="secondary" onClick={() => setPicked(new Set(found.map((_, i) => i)))}>{t('labiia.redaction.screen.all')}</button>
            <button
              type="button"
              className="secondary"
              disabled={picked.size === 0}
              onClick={() => {
                if (add(found.flatMap((n, i) => (picked.has(i) ? [{ text: n.name, replacement: n.substitute }] : [])))) setFound(null)
              }}
            >
              {t('labiia.redaction.screen.addPicked', { count: picked.size })}
            </button>
          </div>
        </>
      )}
    </>
  )
}

function Terms(): JSX.Element {
  const { t } = useTranslation()
  const terms = useLabiiaState((s) => s.data.redaction.terms)
  const sources = useDocumentStore((s) => s.sources)
  const sourceContents = useDocumentStore((s) => s.sourceContents)
  // eslint-disable-next-line react-hooks/exhaustive-deps -- projectTexts reads the documents
  const counts = useMemo(() => countTerms(terms, projectTexts()), [terms, sources, sourceContents])
  const [term, setTerm] = useState('')
  const [replacement, setReplacement] = useState('')
  const [pasting, setPasting] = useState(false)
  const [pasted, setPasted] = useState('')
  const [problem, setProblem] = useState('')

  /** One change to the list, so one Ctrl+Z takes it back. */
  const change = (next: Term[]): boolean => {
    const bad = next.find(givesAway)
    setProblem(bad ? t('labiia.redaction.screen.givesAway', { name: bad.text }) : '')
    if (bad) return false
    setTerms(next)
    return true
  }
  const add = (added: Term[]): boolean => change(withTerms(terms, added))

  return (
    <>
      <h3>{t('labiia.redaction.screen.terms')}</h3>
      <p className="labiia-masking-note">{t('labiia.redaction.screen.termsHint')}</p>
      {terms.length > 0 && (
        <div className="labiia-masking-list">
          <table>
            <thead>
              <tr>
                <th>{t('labiia.redaction.screen.term')}</th>
                <th>{t('labiia.redaction.screen.substitute')}</th>
                <th>{t('labiia.redaction.screen.occurrences')}</th>
                <th aria-hidden />
              </tr>
            </thead>
            <tbody>
              {terms.map((item, i) => (
                <TermRow
                  key={termKey(item.text)}
                  term={item}
                  count={counts.get(termKey(item.text)) ?? 0}
                  save={(next) => change(terms.map((x, j) => (j === i ? next : x)))}
                  remove={() => change(terms.filter((_, j) => j !== i))}
                />
              ))}
            </tbody>
          </table>
        </div>
      )}
      <form
        className="labiia-masking-row"
        onSubmit={(e) => {
          e.preventDefault()
          if (term.trim() && add([{ text: term.trim(), replacement: replacement.trim() }])) {
            setTerm('')
            setReplacement('')
          }
        }}
      >
        <input type="text" aria-label={t('labiia.redaction.screen.term')} placeholder={t('labiia.redaction.screen.term')} value={term} onChange={(e) => setTerm(e.target.value)} />
        <input type="text" aria-label={t('labiia.redaction.screen.substitute')} placeholder={t('labiia.redaction.screen.substitute')} value={replacement} onChange={(e) => setReplacement(e.target.value)} />
        <button type="submit" className="secondary" disabled={!term.trim()}>{t('labiia.redaction.screen.add')}</button>
        <button type="button" className="secondary" aria-expanded={pasting} onClick={() => setPasting(!pasting)}>{t('labiia.redaction.screen.pasteLines')}</button>
      </form>
      {pasting && (
        <>
          <textarea aria-label={t('labiia.redaction.screen.pasteHint')} placeholder={t('labiia.redaction.screen.pasteHint')} value={pasted} onChange={(e) => setPasted(e.target.value)} />
          <div className="labiia-masking-row">
            <button
              type="button"
              className="secondary"
              disabled={parseTermLines(pasted).length === 0}
              onClick={() => { if (add(parseTermLines(pasted))) { setPasted(''); setPasting(false) } }}
            >
              {t('labiia.redaction.screen.addLines', { count: parseTermLines(pasted).length })}
            </button>
          </div>
        </>
      )}
      {problem && <p role="alert">{problem}</p>}
      <FromAnonymisation add={add} />
    </>
  )
}

function MaskingDialog(): JSX.Element {
  const { t } = useTranslation()
  const closeButton = useRef<HTMLButtonElement>(null)
  // Where the keyboard was before the screen opened, taken before it moves in.
  const [before] = useState(() => document.activeElement as HTMLElement | null)
  useEffect(() => {
    closeButton.current?.focus()
    return () => { if (before?.isConnected) before.focus() }
  }, [before])
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => { if (e.key === 'Escape') close() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  return (
    <div className="modal-overlay">
      <div
        className="modal labiia-masking"
        role="dialog"
        aria-modal="true"
        aria-label={t('labiia.redaction.screen.title')}
        // Delete here never reaches the window behind, which would remove documents.
        onKeyDown={(e) => {
          if (e.key === 'Delete' || e.key === 'Backspace') e.stopPropagation()
          keepTabInside(e, e.currentTarget)
        }}
      >
        <h2>{t('labiia.redaction.screen.title')}</h2>
        <p>{t('labiia.redaction.screen.intro')}</p>
        <p className="labiia-masking-note">{t('labiia.redaction.screen.project')}</p>
        <p className="labiia-masking-note">{t('labiia.redaction.screen.limits')}</p>
        <SensitiveCodes />
        <Terms />
        <div className="modal-actions">
          <button type="button" ref={closeButton} onClick={close}>{t('labiia.redaction.screen.close')}</button>
        </div>
      </div>
    </div>
  )
}
