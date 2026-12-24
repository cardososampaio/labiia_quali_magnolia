/**
 * "See what will be sent": the instructions known beforehand and the material
 * of an analysis as it would leave the program, with a search, a rough size
 * in tokens and, only with a price typed by the person, a cost. Opening it
 * sends nothing.
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { SegmentedControl } from '../../Analysis/SegmentedControl'
import { keepTabInside } from '../../../labiia/cases/speakers-modal'
import { MATCH_LIMIT, cost, savePrice, savedPrice, typedPrice, type Match, type SendSize, type SentDocument } from '../../../labiia/ai/send-preview'
import { prepareText, unaccented, type Prepared } from '../../../labiia/text-match/prepare'

export interface PreviewInstruction {
  title: string
  text: string
}

interface Props {
  instructions: PreviewInstruction[]
  /** What goes with the instructions and can't be shown beforehand. */
  instructionsNote: string
  documents: SentDocument[]
  size: SendSize
  anonymize: boolean
  /** What was kept out, already worded. */
  withheld: string[]
  onClose: () => void
}

/** Characters of a document drawn at a time. */
const PAGE = 20000

/** Where each page of a text starts, cutting at a line break when there is one. */
export function pageStarts(text: string): number[] {
  const starts = [0]
  let at = 0
  while (text.length - at > PAGE) {
    const cut = text.lastIndexOf('\n', at + PAGE)
    at = cut > at + PAGE / 2 ? cut + 1 : at + PAGE
    starts.push(at)
  }
  return starts
}

const fold = (s: string): string => unaccented(s).toLowerCase()

export function findMatches(documents: SentDocument[], query: string, prepared: Map<string, Prepared>): Match[] {
  const needle = fold(query.trim())
  const out: Match[] = []
  if (!needle) return out
  documents.forEach((d, document) => {
    if (out.length >= MATCH_LIMIT) return
    let p = prepared.get(d.key)
    if (!p) prepared.set(d.key, (p = prepareText(d.text, unaccented)))
    const hay = p.text.toLowerCase()
    for (let i = hay.indexOf(needle); i >= 0 && out.length < MATCH_LIMIT; i = hay.indexOf(needle, i + needle.length)) {
      out.push({ document, start: p.start(i), end: p.end(i + needle.length) })
    }
  })
  return out
}

export function SendPreviewDialog({ instructions, instructionsNote, documents, size, anonymize, withheld, onClose }: Props) {
  const { t, i18n } = useTranslation()
  const [tab, setTab] = useState<'material' | 'instructions'>('material')
  const [chosen, setChosen] = useState(0)
  const [page, setPage] = useState(0)
  const [query, setQuery] = useState('')
  const [at, setAt] = useState(0)
  const [price, setPrice] = useState(savedPrice)
  const box = useRef<HTMLDivElement>(null)
  const current = useRef<HTMLElement>(null)
  // Other documents, other prepared texts.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const prepared = useMemo(() => new Map<string, Prepared>(), [documents])
  const matches = useMemo(() => findMatches(documents, query, prepared), [documents, query, prepared])
  useEffect(() => box.current?.focus(), [])

  const doc = documents[Math.min(chosen, documents.length - 1)]
  const starts = useMemo(() => (doc ? pageStarts(doc.text) : [0]), [doc])
  const shownPage = Math.min(page, starts.length - 1)
  const from = starts[shownPage]
  const to = starts[shownPage + 1] ?? doc?.text.length ?? 0

  const goTo = (list: Match[], index: number): void => {
    if (list.length === 0) return setAt(0)
    const next = (index + list.length) % list.length
    const m = list[next]
    const all = pageStarts(documents[m.document].text)
    let p = all.length - 1
    while (p > 0 && all[p] > m.start) p--
    setAt(next)
    setChosen(m.document)
    setPage(p)
    setTab('material')
  }
  const search = (value: string): void => {
    setQuery(value)
    goTo(findMatches(documents, value, prepared), 0)
  }
  useEffect(() => current.current?.scrollIntoView?.({ block: 'center' }), [at, chosen, page, query])

  const number = (n: number): string => n.toLocaleString(i18n.language)
  const money = (n: number): string => n.toLocaleString(i18n.language, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  const range = (r: { min: number; max: number }, format = number): string =>
    r.min === r.max ? format(r.min) : t('labiia.ai.preview.range', { min: format(r.min), max: format(r.max) })
  const inPrice = typedPrice(price.input)
  const outPrice = typedPrice(price.output)
  const typePrice = (change: Partial<typeof price>): void => {
    const next = { ...price, ...change }
    setPrice(next)
    savePrice(next)
  }

  // The page of the document, with its matches marked.
  const marked: React.ReactNode[] = []
  if (doc) {
    let done = from
    const index = Math.min(chosen, documents.length - 1)
    matches.forEach((m, i) => {
      if (m.document !== index || m.end <= from || m.start >= to || m.start < done) return
      marked.push(doc.text.slice(done, m.start))
      marked.push(<mark key={i} ref={i === at ? current : undefined} className={i === at ? 'current' : undefined}>{doc.text.slice(m.start, m.end)}</mark>)
      done = m.end
    })
    marked.push(doc.text.slice(done, to))
  }

  return (
    <div className="modal-overlay labiia-ai-stacked">
      <div
        ref={box}
        className="modal labiia-ai-preview"
        role="dialog"
        aria-label={t('labiia.ai.preview.title')}
        tabIndex={-1}
        onKeyDown={(e) => {
          keepTabInside(e, box.current)
          if (e.key !== 'Escape') return
          e.stopPropagation()
          onClose()
        }}
      >
        <h2>{t('labiia.ai.preview.title')}</h2>
        <div className="labiia-ai-preview-body">
          <p className="labiia-ai-intro">{t('labiia.ai.preview.intro')}</p>
          {withheld.map((line) => (
            <p key={line} className="labiia-ai-note">{line}</p>
          ))}
          {anonymize && <p className="labiia-ai-note" data-testid="preview-anonymize">{t('labiia.ai.preview.anonymize')}</p>}
          <section className="labiia-ai-preview-size" data-testid="preview-size">
            <div>{t('labiia.ai.preview.calls', { value: range(size.calls) })}</div>
            <div>{t('labiia.ai.preview.tokensIn', { value: range(size.input) })}</div>
            <div>{t('labiia.ai.preview.tokensOut', { value: range(size.output) })}</div>
            <p className="labiia-ai-muted">{t('labiia.ai.preview.estimateNote')}</p>
            <div className="labiia-ai-row">
              <label className="lex-field">
                <span className="lex-label">{t('labiia.ai.preview.priceIn')}</span>
                <input inputMode="decimal" value={price.input} onChange={(e) => typePrice({ input: e.target.value })} />
              </label>
              <label className="lex-field">
                <span className="lex-label">{t('labiia.ai.preview.priceOut')}</span>
                <input inputMode="decimal" value={price.output} onChange={(e) => typePrice({ output: e.target.value })} />
              </label>
            </div>
            {inPrice !== null && outPrice !== null
              ? <div data-testid="preview-cost">{t('labiia.ai.preview.cost', { value: range(cost(size, { input: inPrice, output: outPrice }), money) })}</div>
              : <p className="labiia-ai-muted">{t('labiia.ai.preview.priceHelp')}</p>}
          </section>
          <div className="labiia-ai-row labiia-ai-preview-bar">
            <SegmentedControl
              value={tab}
              label={t('labiia.ai.preview.title')}
              onChange={(v) => setTab(v as 'material' | 'instructions')}
              options={[
                { value: 'material', label: t('labiia.ai.preview.material') },
                { value: 'instructions', label: t('labiia.ai.preview.instructions') }
              ]}
            />
            {tab === 'material' && (
              <>
                <input
                  type="search"
                  value={query}
                  placeholder={t('labiia.ai.preview.search')}
                  aria-label={t('labiia.ai.preview.search')}
                  onChange={(e) => search(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter') goTo(matches, at + (e.shiftKey ? -1 : 1)) }}
                />
                {query.trim() && (
                  <span className="labiia-ai-muted" data-testid="preview-matches">
                    {matches.length ? t('labiia.ai.preview.matchOf', { at: number(at + 1), total: number(matches.length) }) : t('labiia.ai.preview.noMatch')}
                  </span>
                )}
                <button className="lex-small-btn" disabled={matches.length === 0} title={t('labiia.ai.preview.previousMatch')} aria-label={t('labiia.ai.preview.previousMatch')} onClick={() => goTo(matches, at - 1)}>↑</button>
                <button className="lex-small-btn" disabled={matches.length === 0} title={t('labiia.ai.preview.nextMatch')} aria-label={t('labiia.ai.preview.nextMatch')} onClick={() => goTo(matches, at + 1)}>↓</button>
              </>
            )}
          </div>
          {tab === 'instructions' ? (
            <>
              {instructions.map((i) => (
                <section key={i.title}>
                  <span className="lex-section-title">{i.title}</span>
                  <pre className="labiia-ai-preview-text" tabIndex={0}>{i.text}</pre>
                </section>
              ))}
              <p className="labiia-ai-muted">{instructionsNote}</p>
            </>
          ) : doc ? (
            <>
              <select
                value={Math.min(chosen, documents.length - 1)}
                aria-label={t('labiia.ai.preview.document')}
                onChange={(e) => { setChosen(Number(e.target.value)); setPage(0) }}
              >
                {documents.map((d, i) => (
                  <option key={d.key} value={i}>{d.name}</option>
                ))}
              </select>
              <pre className="labiia-ai-preview-text" data-testid="preview-text" tabIndex={0}>{marked}</pre>
              {starts.length > 1 && (
                <div className="labiia-ai-row">
                  <button className="lex-small-btn" disabled={shownPage === 0} onClick={() => setPage(shownPage - 1)}>{t('labiia.ai.preview.previousPage')}</button>
                  <span className="labiia-ai-muted">{t('labiia.ai.preview.pageOf', { at: number(shownPage + 1), total: number(starts.length) })}</span>
                  <button className="lex-small-btn" disabled={shownPage === starts.length - 1} onClick={() => setPage(shownPage + 1)}>{t('labiia.ai.preview.nextPage')}</button>
                </div>
              )}
            </>
          ) : (
            <p className="labiia-ai-muted">{t('labiia.ai.preview.nothing')}</p>
          )}
        </div>
        <div className="modal-actions">
          <button className="primary" onClick={onClose}>{t('labiia.ai.preview.close')}</button>
        </div>
      </div>
    </div>
  )
}
