/**
 * What will be coded, before it is: a code for each category, how much text
 * around each place, and how many passages are new.
 */
import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { AnalysisInitData, Code } from '../../models/types'
import { SegmentedControl } from '../../components/Analysis/SegmentedControl'
import { useCodeStore } from '../../stores/code-store'
import { useDocumentStore } from '../../stores/document-store'
import { errorMessage } from '../../utils/error-message'
import { withParagraphs } from '../ai/document-paragraphs'
import { useModal } from '../cases/speakers-modal'
import { analyticCodes } from '../system-codes'
import { applyCoding, chosenOccurrences, newCodings, planCoding, suggestedTarget, type Extent, type Target } from './coding'
import type { Decisions, DictionaryResult } from './run'

const EXTENTS: readonly Extent[] = ['expression', 'sentence', 'paragraph']

function listed(codes: Code[], above = ''): { guid: string; path: string }[] {
  return codes.flatMap((c) => {
    const path = above ? `${above} › ${c.name}` : c.name
    return [...(c.isCodable === false ? [] : [{ guid: c.guid, path }]), ...listed(c.children, path)]
  })
}

export function CodeDialog({ result, decisions, data, onDone, onClose }: {
  result: DictionaryResult
  decisions: Decisions
  data: AnalysisInitData
  onDone: (done: { passages: number; codes: number }) => void
  onClose: () => void
}) {
  const { t } = useTranslation()
  const tt = (key: string, params?: Record<string, unknown>): string => t(`labiia.dictionary.${key}`, params ?? {})
  const modal = useModal(onClose)
  const codeTree = useCodeStore((s) => s.codes)
  const sources = useDocumentStore((s) => s.sources)
  const codes = useMemo(() => listed(analyticCodes(codeTree)), [codeTree])
  const [targets, setTargets] = useState<ReadonlyMap<string, Target>>(() =>
    new Map(result.categories.map((c) => [c.id, suggestedTarget(c.name || tt('unnamed'), useCodeStore.getState().codes)])))
  const [extent, setExtent] = useState<Extent>('expression')
  const [pendingToo, setPendingToo] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  // Where the paragraphs of the Word documents are, which takes opening them.
  const documents = useMemo(() => [...new Set(result.occurrences.map((o) => o.sourceGuid))], [result])
  const [paragraphs, setParagraphs] = useState<{ of: typeof documents; found: AnalysisInitData['paragraphs'] } | null>(null)
  const wanted = extent !== 'expression'
  useEffect(() => {
    if (!wanted || paragraphs?.of === documents) return
    let stale = false
    withParagraphs(data, documents).then(
      (d) => { if (!stale) setParagraphs({ of: documents, found: d.paragraphs }) },
      () => { if (!stale) setParagraphs({ of: documents, found: undefined }) }
    )
    return () => { stale = true }
  }, [wanted, documents, data, paragraphs])
  const reading = wanted && paragraphs?.of !== documents

  const chosen = useMemo(() => chosenOccurrences(result, decisions, pendingToo), [result, decisions, pendingToo])
  const plans = useMemo(
    () => (reading ? null : planCoding(result, chosen, targets, extent, paragraphs?.found, sources)),
    [reading, result, chosen, targets, extent, paragraphs, sources]
  )
  const fresh = plans ? newCodings(plans) : 0
  const found = useMemo(() => {
    const by = result.categories.map(() => 0)
    for (const o of chosen) by[o.category]++
    return by
  }, [result, chosen])
  // A PDF that came as a PDF doesn't say where its paragraphs begin.
  const linesOnly = extent === 'paragraph' && !reading &&
    chosen.some((o) => result.reading.texts[o.text].sourceType === 'pdf' && !paragraphs?.found?.[o.sourceGuid])

  const choose = (id: string, value: string, name: string): void => setTargets((old) => new Map(old).set(id,
    value === 'none' ? { kind: 'none' } : value === 'new' ? { kind: 'new', name } : { kind: 'code', guid: value }))

  const apply = async (): Promise<void> => {
    if (!plans || busy) return
    setBusy(true)
    try {
      const done = await applyCoding(plans)
      if (done.passages) onDone(done)
      else setBusy(false)
    } catch (e) {
      setError(errorMessage(e))
      setBusy(false)
    }
  }

  return (
    <div className="modal-overlay" style={{ zIndex: 950 }}>
      <div className="modal labiia-dictionary-dialog" role="dialog" aria-modal="true" aria-labelledby="labiia-dictionary-code" {...modal}>
        <h2 id="labiia-dictionary-code">{tt('code.title')}</h2>
        <div className="labiia-cluster-controls">
          <span>{tt('code.extent')}</span>
          <SegmentedControl<Extent>
            label={tt('code.extent')}
            value={extent}
            onChange={setExtent}
            options={EXTENTS.map((value) => ({ value, label: tt(`code.${value}`) }))}
          />
        </div>
        <label className="labiia-dictionary-check">
          <input type="checkbox" checked={pendingToo} onChange={(e) => setPendingToo(e.target.checked)} />
          {tt('code.pendingToo')}
        </label>
        <div className="labiia-dictionary-dialog-body">
          <table className="labiia-dictionary-table">
            <thead>
              <tr>
                <th>{tt('col.category')}</th>
                <th>{tt('code.code')}</th>
                <th className="num">{tt('col.occurrences')}</th>
                <th className="num">{tt('code.new')}</th>
                <th className="num">{tt('code.already')}</th>
              </tr>
            </thead>
            <tbody>
              {result.categories.map((c, i) => {
                const name = c.name || tt('unnamed')
                const target = targets.get(c.id)!
                const passages = plans?.[i].passages
                const already = passages?.filter((p) => p.coded).length ?? 0
                return (
                  <tr key={c.id}>
                    <td>{name}</td>
                    <td>
                      <select
                        value={target.kind === 'code' ? target.guid : target.kind}
                        aria-label={tt('code.codeOf', { name })}
                        onChange={(e) => choose(c.id, e.target.value, name)}
                      >
                        <option value="none">{tt('code.none')}</option>
                        <option value="new">{tt('code.create', { name })}</option>
                        {codes.map((k) => <option key={k.guid} value={k.guid}>{k.path}</option>)}
                      </select>
                    </td>
                    <td className="num">{found[i]}</td>
                    <td className="num">{passages ? passages.length - already : '…'}</td>
                    <td className="num">{passages ? already : '…'}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          {chosen.length === 0 && <p role="status" className="labiia-cluster-notice">{tt('code.noneAccepted')}</p>}
          {linesOnly && <p role="status" className="labiia-cluster-notice">{tt('code.linesOnly')}</p>}
          <p className="lex-muted">{tt('code.help')}</p>
          {error && <p role="alert" className="lex-note lex-note-error">{error}</p>}
        </div>
        <div className="modal-actions">
          <button type="button" className="secondary" onClick={onClose}>{t('common.cancel')}</button>
          <button type="button" disabled={!fresh || busy} onClick={() => void apply()}>
            {reading ? tt('code.reading') : tt('code.apply', { count: fresh })}
          </button>
        </div>
      </div>
    </div>
  )
}
