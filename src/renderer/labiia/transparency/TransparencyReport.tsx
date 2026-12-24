/**
 * The "Transparency report" window: what goes into the file, what is hidden,
 * a count of what it will hold, and saving it as a page or as annotations.
 * Masking starts on, and turning it off is confirmed.
 */
import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { create } from 'zustand'
import type { Code } from '../../models/types'
import { compareText, formatNumber } from '../../i18n'
import { useCodeStore } from '../../stores/code-store'
import { useDocumentStore } from '../../stores/document-store'
import { projectMasker } from '../redaction'
import { localSnapshot } from '../redaction/ask'
import { OutputMask } from '../redaction/output'
import { useLabiiaState } from '../state/store'
import { analyticCodes, analyticSelections } from '../system-codes'
import { projectReportData } from './collect'
import { saveReport } from './export'
import { buildReport, type ReportBlocks, type ReportModel, type ReportOptions } from './model'
import './transparency.css'
import { keepTabInside } from '../cases/speakers-modal'

const useOpen = create<{ open: boolean }>(() => ({ open: false }))

export const openTransparencyReport = (): void => useOpen.setState({ open: true })
const close = (): void => useOpen.setState({ open: false })

/** Mounted once in the main window. */
export function TransparencyReportHost() {
  return useOpen((s) => s.open) ? <TransparencyReportDialog /> : null
}

const BLOCKS: (keyof ReportBlocks)[] = ['memos', 'cases', 'ai', 'history']

const allCodes = (codes: readonly Code[]): string[] => codes.flatMap((c) => [c.guid, ...allCodes(c.children ?? [])])

/** Roughly what the page will weigh: its text, and what surrounds each thing in it. */
function estimate(model: ReportModel): number {
  let bytes = 25_000
  for (const doc of model.documents) {
    for (const block of doc.blocks) bytes += block.text.length * 1.1 + 150
    for (const memo of doc.memos) bytes += memo.content.length + 150
    bytes += doc.passages.length * 700
  }
  return bytes + model.stats.codes * 300 + (model.history?.length ?? 0) * 200
}

const size = (bytes: number): string =>
  bytes < 1_000_000 ? `${formatNumber(Math.ceil(bytes / 1000))} KB` : `${formatNumber(Math.round(bytes / 100_000) / 10)} MB`

export function TransparencyReportDialog() {
  const { t } = useTranslation()
  const sources = useDocumentStore((s) => s.sources)
  const tree = useCodeStore((s) => s.codes)
  const redaction = useLabiiaState((s) => s.data.redaction)
  const codes = useMemo(() => analyticCodes(tree), [tree])
  const [documents, setDocuments] = useState(() => new Set(sources.map((s) => s.guid)))
  const [chosen, setChosen] = useState(() => new Set(allCodes(codes)))
  const [excerptsOnly, setExcerptsOnly] = useState(false)
  const [blocks, setBlocks] = useState<ReportBlocks>({ memos: true, cases: false, ai: true, history: false })
  const [hideAuthors, setHideAuthors] = useState(false)
  const [mask, setMask] = useState(true)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const closeRef = useRef<HTMLButtonElement>(null)
  useEffect(() => { closeRef.current?.focus() }, [])

  const listed = useMemo(() => [...sources].sort((a, b) => compareText(a.name, b.name)), [sources])
  const uses = useMemo(() => {
    const out = new Map<string, number>()
    for (const source of sources) {
      for (const sel of analyticSelections(source.selections, tree)) {
        for (const c of sel.codings) out.set(c.codeGuid, (out.get(c.codeGuid) ?? 0) + 1)
      }
    }
    return out
  }, [sources, tree])

  const options = useMemo<ReportOptions>(
    () => ({ documents, codes: chosen, excerptsOnly, blocks, hideAuthors }),
    [documents, chosen, excerptsOnly, blocks, hideAuthors])
  const deferred = useDeferredValue(options)
  const masker = mask ? projectMasker() : null
  // eslint-disable-next-line react-hooks/exhaustive-deps -- projectReportData reads the project
  const preview = useMemo(() => buildReport(projectReportData(), deferred, masker), [deferred, masker, sources, tree])
  // eslint-disable-next-line react-hooks/exhaustive-deps -- projectMasker reads the project
  const sensitive = useMemo(() => (mask ? projectMasker().sensitive.size : 0), [mask, tree, sources, redaction])
  const terms = redaction.terms.filter((x) => x.text.trim()).length

  const toggleMask = async (on: boolean): Promise<void> => {
    if (!on && !(await window.api.askConfirm(t('labiia.transparency.unmaskConfirm'), t('labiia.transparency.unmaskButton')))) return
    setMask(on)
  }
  const toggleCode = (code: Code, on: boolean): void => {
    const next = new Set(chosen)
    for (const guid of allCodes([code])) if (on) next.add(guid); else next.delete(guid)
    setChosen(next)
  }
  const save = async (format: 'html' | 'jsonld'): Promise<void> => {
    setBusy(true)
    setMessage('')
    try {
      // Built anew from what is on screen now, not from the deferred preview.
      // As every export: with the text under marked areas, and the sensitive passages quoted elsewhere.
      const snapshot = mask ? await localSnapshot() : null
      const model = buildReport(projectReportData(), options, !mask ? null : snapshot ? new OutputMask(snapshot) : projectMasker())
      const path = await saveReport(model, format)
      if (path) setMessage(t('labiia.transparency.saved', { path }))
    } catch (err) {
      setMessage(t('labiia.transparency.saveFailed', { detail: String(err) }))
    } finally {
      setBusy(false)
    }
  }

  const codeList = (list: Code[]) => (
    <ul>
      {list.map((c) => (
        <li key={c.guid}>
          <label>
            <input type="checkbox" checked={chosen.has(c.guid)} onChange={(e) => toggleCode(c, e.target.checked)} />
            <span className="labiia-transparency-swatch" style={{ background: c.color }} aria-hidden="true" />
            <span className="labiia-transparency-name">{c.name}</span>
            <span className="labiia-transparency-count">{formatNumber(uses.get(c.guid) ?? 0)}</span>
          </label>
          {c.children?.length ? codeList(c.children) : null}
        </li>
      ))}
    </ul>
  )

  const allNone = (all: () => void, none: () => void) => (
    <span className="labiia-transparency-all">
      <button type="button" className="secondary" onClick={all}>{t('labiia.transparency.all')}</button>
      <button type="button" className="secondary" onClick={none}>{t('labiia.transparency.none')}</button>
    </span>
  )

  const nothing = preview.stats.documents === 0

  return (
    <div className="modal-overlay" onClick={close}>
      <div
        className="modal labiia-transparency"
        role="dialog"
        aria-modal="true"
        aria-label={t('labiia.transparency.title')}
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key === 'Escape') close()
          keepTabInside(e, e.currentTarget)
        }}
      >
        <h2>{t('labiia.transparency.title')}</h2>
        <p className="labiia-transparency-intro">{t('labiia.transparency.intro')}</p>
        <div className="labiia-transparency-body">
          <div className="labiia-transparency-lists">
            <fieldset>
              <legend>{t('labiia.transparency.documents')}</legend>
              {allNone(() => setDocuments(new Set(sources.map((s) => s.guid))), () => setDocuments(new Set()))}
              <div className="labiia-transparency-scroll">
                <ul>
                  {listed.map((s) => (
                    <li key={s.guid}>
                      <label>
                        <input
                          type="checkbox"
                          checked={documents.has(s.guid)}
                          onChange={(e) => {
                            const next = new Set(documents)
                            if (e.target.checked) next.add(s.guid); else next.delete(s.guid)
                            setDocuments(next)
                          }}
                        />
                        <span className="labiia-transparency-name">{s.name}</span>
                      </label>
                    </li>
                  ))}
                </ul>
              </div>
              <label><input type="radio" name="labiia-transparency-mode" checked={!excerptsOnly} onChange={() => setExcerptsOnly(false)} />{t('labiia.transparency.whole')}</label>
              <label><input type="radio" name="labiia-transparency-mode" checked={excerptsOnly} onChange={() => setExcerptsOnly(true)} />{t('labiia.transparency.excerptsOnly')}</label>
            </fieldset>
            <fieldset>
              <legend>{t('labiia.transparency.codes')}</legend>
              {allNone(() => setChosen(new Set(allCodes(codes))), () => setChosen(new Set()))}
              <div className="labiia-transparency-scroll">{codeList(codes)}</div>
            </fieldset>
          </div>
          <fieldset className="labiia-transparency-row">
            <legend>{t('labiia.transparency.include')}</legend>
            {BLOCKS.map((key) => (
              <label key={key}>
                <input type="checkbox" checked={blocks[key]} onChange={(e) => setBlocks({ ...blocks, [key]: e.target.checked })} />
                {t(`labiia.transparency.block.${key}`)}
              </label>
            ))}
          </fieldset>
          <fieldset className="labiia-transparency-row">
            <legend>{t('labiia.transparency.privacy')}</legend>
            <label><input type="checkbox" checked={mask} onChange={(e) => void toggleMask(e.target.checked)} />{t('labiia.transparency.mask')}</label>
            <label><input type="checkbox" checked={hideAuthors} onChange={(e) => setHideAuthors(e.target.checked)} />{t('labiia.transparency.hideAuthors')}</label>
          </fieldset>
          <div className="labiia-transparency-warning" role="note">
            <p><strong>{t('labiia.transparency.warningTitle')}</strong></p>
            <ul>
              <li>{t(excerptsOnly ? 'labiia.transparency.seesExcerpts' : 'labiia.transparency.seesWhole')}</li>
              <li>
                {!mask ? t('labiia.transparency.seesUnmasked')
                  : sensitive === 0 && terms === 0 ? t('labiia.transparency.nothingMarked')
                    : t('labiia.transparency.hidden', {
                      codes: t('labiia.transparency.sensitiveCodes', { count: sensitive }),
                      terms: t('labiia.transparency.terms', { count: terms })
                    })}
              </li>
              <li>{t('labiia.transparency.ethics')}</li>
            </ul>
          </div>
        </div>
        <p className="labiia-transparency-preview" role="status">
          {nothing ? t('labiia.transparency.nothingChosen') : t('labiia.transparency.preview', {
            documents: t('labiia.transparency.page.documentCount', { count: preview.stats.documents }),
            passages: t('labiia.transparency.page.passageCount', { count: preview.stats.passages }),
            codes: t('labiia.transparency.page.codeCount', { count: preview.stats.codes }),
            size: size(estimate(preview))
          })}
        </p>
        {message && <p className="labiia-transparency-message" role="status">{message}</p>}
        <div className="modal-actions">
          <button ref={closeRef} type="button" className="secondary" onClick={close}>{t('common.close')}</button>
          <button type="button" className="secondary" disabled={busy || nothing} onClick={() => void save('jsonld')}>{t('labiia.transparency.saveAnnotations')}</button>
          <button type="button" className="primary" disabled={busy || nothing} onClick={() => void save('html')}>{t('labiia.transparency.saveReport')}</button>
        </div>
      </div>
    </div>
  )
}
