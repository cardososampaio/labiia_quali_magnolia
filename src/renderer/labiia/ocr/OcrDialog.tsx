/**
 * "Recognize text…": what to read, the download of the language data the
 * first time, the reading page by page, and the check before the new document
 * is made. Closing it (or the project) stops whatever is under way.
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { formatNumber } from '../../i18n'
import { useDocumentStore } from '../../stores/document-store'
import { useTagStore } from '../../stores/tag-store'
import { projectMasker } from '../redaction'
import { useLabiiaState } from '../state/store'
import { ocrApi, type ExtraReader, type LanguageData, type OcrLanguage } from './api'
import { AreaPicker } from './AreaPicker'
import { parsePages } from './assemble'
import { createRecognizedDocument } from './create'
import { errorCode, errorText } from './errors'
import { OcrReview, type ReviewPage } from './OcrReview'
import { openPageSource, type Area, type PageSource } from './pages'
import { cameOutPoorly, readPage, type OcrReader } from './read-page'
import { runPages, timeLeft } from './run'
import { closeOcr, type OcrTarget } from './store'
import './ocr.css'
import { keepTabInside } from '../cases/speakers-modal'

const LANGUAGES: { code: OcrLanguage; corpus: 'pt' | 'es' | 'en'; label: string }[] = [
  { code: 'por', corpus: 'pt', label: 'labiia.lexical.portuguese' },
  { code: 'spa', corpus: 'es', label: 'labiia.lexical.spanish' },
  { code: 'eng', corpus: 'en', label: 'labiia.lexical.english' }
]

type Mode = 'all' | 'textless' | 'range' | 'area'
type Stage = 'setup' | 'downloading' | 'running' | 'review'

export function OcrDialog({ target }: { target: OcrTarget }) {
  const { t, i18n } = useTranslation()
  const source = useDocumentStore((s) => s.sources.find((x) => x.guid === target.sourceGuid))!
  const corpusLanguage = useLabiiaState((s) => s.data.defaults.corpusLanguage)
  const characteristics = useTagStore((s) => s.tags.filter((x) => x.memberSourceGuids.includes(target.sourceGuid)).length)

  const [pageSource, setPageSource] = useState<PageSource | null>(null)
  const [stage, setStage] = useState<Stage>('setup')
  const [error, setError] = useState('')
  const [languages, setLanguages] = useState<OcrLanguage[]>(() => {
    const own = corpusLanguage ?? i18n.language.split('-')[0]
    return [LANGUAGES.find((l) => l.corpus === own)?.code ?? (own === 'pt' ? 'por' : 'eng')]
  })
  const [data, setData] = useState<LanguageData[] | null>(null)
  const [extra, setExtra] = useState<ExtraReader | null>(null)
  const [reader, setReader] = useState<OcrReader>('common')
  const [mode, setMode] = useState<Mode>(target.area ? 'area' : 'all')
  const [range, setRange] = useState('')
  const [areaPage, setAreaPage] = useState(target.area?.page ?? 1)
  const [area, setArea] = useState<Area | null>(target.area ?? null)
  const [fine, setFine] = useState(false)
  const [textless, setTextless] = useState<number[] | null>(null)
  const [download, setDownload] = useState<{ language: OcrLanguage | null; received: number; total: number } | null>(null)
  const [run, setRun] = useState({ total: 0, done: 0, page: 0, spent: 0, progress: 0, started: 0 })
  const [now, setNow] = useState(0)
  const [results, setResults] = useState<ReviewPage[]>([])
  const [readArea, setReadArea] = useState<Area | undefined>(undefined)
  /** Pages Tesseract read badly, offered to the second reader. */
  const [poor, setPoor] = useState<number[]>([])
  const [copy, setCopy] = useState(true)

  const alive = useRef(true)
  const job = useRef<{ id: string; stopped: boolean } | null>(null)
  const downloading = useRef(false)
  const dialog = useRef<HTMLDivElement>(null)
  // The new document doesn't carry the marks of the passages kept out of exports.
  const sensitive = useMemo(() => projectMasker().hiddenSelections(target.sourceGuid).length > 0, [target.sourceGuid])

  useEffect(() => {
    alive.current = true
    // The keyboard goes back to where it was when the dialog was opened.
    const before = document.activeElement as HTMLElement | null
    dialog.current?.focus()
    return () => {
      before?.focus()
      alive.current = false
      if (downloading.current) void ocrApi.cancelDownload().catch(() => {})
      if (job.current) {
        job.current.stopped = true
        void ocrApi.cancel(job.current.id).catch(() => {}).then(() => ocrApi.release()).catch(() => {})
      }
    }
  }, [])

  useEffect(() => {
    let opened: PageSource | null = null
    let dropped = false
    openPageSource(source).then((pages) => {
      if (dropped) return pages.close()
      opened = pages
      setPageSource(pages)
    }).catch((e) => { if (!dropped) setError(errorText(e, t)) })
    return () => {
      dropped = true
      opened?.close()
    }
    // The pages are those of the file, which coding the document doesn't change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [source.guid, source.formatData])

  useEffect(() => {
    let dropped = false
    ocrApi.extra.status().then((s) => { if (!dropped) setExtra(s) }).catch(() => {})
    ocrApi.status().then((s) => { if (!dropped) setData(s) }).catch((e) => { if (!dropped) setError(errorText(e, t)) })
    return () => { dropped = true }
  }, [t])

  // Looking through every page takes a moment on a long PDF: only when there are several.
  useEffect(() => {
    if (!pageSource || pageSource.kind !== 'pdf' || pageSource.count < 2) return
    let dropped = false
    pageSource.textless().then((pages) => { if (!dropped) setTextless(pages) }).catch(() => { if (!dropped) setTextless([]) })
    return () => { dropped = true }
  }, [pageSource])

  useEffect(() => ocrApi.onDownloadProgress((p) => setDownload(p)), [])
  useEffect(() => ocrApi.extra.onDownloadProgress((p) => setDownload({ language: null, ...p })), [])
  useEffect(() => ocrApi.onPageProgress((p) => {
    if (p.jobId === job.current?.id) setRun((r) => ({ ...r, progress: p.progress }))
  }), [])
  // The time left counts down between Tesseract's reports.
  useEffect(() => {
    if (stage !== 'running') return
    const timer = setInterval(() => setNow(performance.now()), 1000)
    return () => clearInterval(timer)
  }, [stage])

  const missing = data?.filter((d) => languages.includes(d.code) && !d.installed) ?? []
  const extraMissing = !!extra && !extra.installed
  const needsExtra = reader === 'difficult' && extraMissing
  const toDownload = missing.length > 0 || needsExtra
  const megabytes = (bytes: number): string => formatNumber(bytes / 1_000_000, { maximumFractionDigits: 1 })
  // The same whole number the Help window gives.
  const extraSize = formatNumber((extra?.size ?? 0) / 1_000_000, { maximumFractionDigits: 0 })
  const nameOf = (code: OcrLanguage): string => t(LANGUAGES.find((l) => l.code === code)!.label)

  const chosen: number[] | null = !pageSource ? null
    : mode === 'area' ? (area ? [Math.min(areaPage, pageSource.count)] : null)
    : mode === 'textless' ? (textless?.length ? textless : null)
    : mode === 'range' ? parsePages(range, pageSource.count)
    : Array.from({ length: pageSource.count }, (_, i) => i + 1)

  /** Brings what is missing and reads the pages. Null when it didn't get to read any. */
  const read = async (pages: number[], how: OcrReader, only: Area | undefined, back: Stage): Promise<ReviewPage[] | null> => {
    if (!pageSource) return null
    setError('')
    const wanted = how === 'difficult' && extraMissing ? extra : null
    if (missing.length > 0 || wanted) {
      setStage('downloading')
      downloading.current = true
      try {
        for (const language of missing) {
          setDownload({ language: language.code, received: 0, total: language.size })
          await ocrApi.download(language.code)
          if (!alive.current) return null
          setData((all) => all?.map((d) => (d.code === language.code ? { ...d, installed: true } : d)) ?? all)
        }
        if (wanted) {
          setDownload({ language: null, received: 0, total: wanted.size })
          const now = await ocrApi.extra.download()
          if (!alive.current) return null
          setExtra(now)
        }
      } catch (e) {
        if (!alive.current) return null
        setStage(back)
        if (errorCode(e) !== 'cancelled') setError(errorText(e, t))
        return null
      } finally {
        downloading.current = false
      }
    }

    const current = { id: crypto.randomUUID(), stopped: false }
    job.current = current
    const spoken = [...languages]
    setRun({ total: pages.length, done: 0, page: pages[0], spent: 0, progress: 0, started: performance.now() })
    setNow(performance.now())
    setStage('running')
    const outcome = await runPages(
      pages,
      async (page) => {
        setRun((r) => ({ ...r, page, progress: 0, started: performance.now() }))
        const drawn = await pageSource.drawForReading(page, fine ? 300 : 200, only)
        return readPage(drawn, current.id, spoken, how, () => current.stopped)
      },
      () => current.stopped,
      (done, milliseconds) => setRun((r) => ({ ...r, done, spent: r.spent + milliseconds, progress: 0, started: performance.now() }))
    )
    if (job.current === current) job.current = null
    void ocrApi.release().catch(() => {})
    if (!alive.current) return null
    if (outcome.error !== undefined) setError(errorText(outcome.error, t))
    if (outcome.done.length === 0) {
      setStage(back)
      return null
    }
    return outcome.done.map(({ page, result: { text, marks, turn } }) => ({
      page, text, marks, checked: false, ...(only ? { area: true } : {}), ...(turn ? { turn } : {})
    }))
  }

  const start = async (): Promise<void> => {
    if (!chosen || !data || languages.length === 0) return
    const only = mode === 'area' ? area! : undefined
    const pages = await read(chosen, reader, only, 'setup')
    if (!pages) return
    setReadArea(only)
    setResults(pages)
    setPoor(reader === 'common' ? pages.filter(cameOutPoorly).map((p) => p.page) : [])
    setStage('review')
  }

  // The pages the person already checked or corrected are left as they are.
  const again = poor.filter((number) => {
    const page = results.find((p) => p.page === number)
    return page && !page.checked && !page.edited
  })
  const readAgain = async (): Promise<void> => {
    const pages = await read(again, 'difficult', readArea, 'review')
    if (!pages) return
    setResults((all) => all.map((p) => pages.find((n) => n.page === p.page) ?? p))
    setPoor((all) => all.filter((number) => !pages.some((p) => p.page === number)))
    setStage('review')
  }

  const cancel = (): void => {
    if (stage === 'downloading') void ocrApi.cancelDownload().catch(() => {})
    else if (job.current) {
      job.current.stopped = true
      void ocrApi.cancel(job.current.id).catch(() => {})
    }
  }

  const discard = async (): Promise<void> => {
    if (await window.api.askConfirm(t('labiia.ocr.discardConfirm'), t('labiia.ocr.discard'))) closeOcr()
  }

  const create = (): void => {
    const guid = createRecognizedDocument(source.guid, results, copy && characteristics > 0, t)
    if (!guid) return
    useDocumentStore.getState().viewDocument(guid)
    closeOcr()
  }

  const escape = (): void => {
    if (stage === 'setup') closeOcr()
    else if (stage === 'review') void discard()
    else cancel()
  }

  const elapsed = Math.max(0, now - run.started)
  const left = stage === 'running' ? timeLeft(run.total, run.done, run.spent, { progress: run.progress, elapsed }) : null

  return (
    <div className="modal-overlay">
      <div
        ref={dialog}
        className={`modal labiia-ocr${stage === 'review' ? ' is-review' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="labiia-ocr-title"
        tabIndex={-1}
        // The viewers' shortcuts must not act behind the window.
        onKeyDown={(e) => {
          e.stopPropagation()
          if (e.key === 'Escape') escape()
          keepTabInside(e, e.currentTarget)
        }}
      >
        <h2 id="labiia-ocr-title">{t('labiia.ocr.title', { name: source.name })}</h2>
        {error && <p className="ocr-error" role="alert">{error}</p>}

        {stage === 'setup' && (
          <div className="ocr-setup">
            <fieldset>
              <legend>{t('labiia.ocr.languages')}</legend>
              {LANGUAGES.map((l) => (
                <label key={l.code} className="ocr-check">
                  <input
                    type="checkbox"
                    checked={languages.includes(l.code)}
                    // Up to two: each one more makes reading slower and less certain.
                    disabled={!languages.includes(l.code) && languages.length >= 2}
                    onChange={(e) => setLanguages(e.target.checked ? [...languages, l.code] : languages.filter((x) => x !== l.code))}
                  />
                  <span>{t(l.label)}</span>
                </label>
              ))}
            </fieldset>
            <fieldset>
              <legend>{t('labiia.ocr.what')}</legend>
              <label className="ocr-check">
                <input type="radio" name="ocr-mode" checked={mode === 'all'} onChange={() => setMode('all')} />
                <span>{pageSource?.kind === 'image' ? t('labiia.ocr.wholeImage') : t('labiia.ocr.allPages', { count: pageSource?.count ?? 0 })}</span>
              </label>
              {pageSource?.kind === 'pdf' && pageSource.count > 1 && (
                <>
                  <label className="ocr-check">
                    <input type="radio" name="ocr-mode" checked={mode === 'textless'} disabled={!textless?.length} onChange={() => setMode('textless')} />
                    <span>{textless ? t('labiia.ocr.textlessPages', { count: textless.length }) : t('labiia.ocr.textlessLooking')}</span>
                  </label>
                  <label className="ocr-check">
                    <input type="radio" name="ocr-mode" checked={mode === 'range'} onChange={() => setMode('range')} />
                    <span>{t('labiia.ocr.range')}</span>
                    <input
                      type="text"
                      value={range}
                      placeholder="1-3, 5"
                      aria-label={t('labiia.ocr.rangeLabel')}
                      aria-invalid={mode === 'range' && range !== '' && !chosen}
                      onFocus={() => setMode('range')}
                      onChange={(e) => setRange(e.target.value)}
                    />
                  </label>
                </>
              )}
              <label className="ocr-check">
                <input type="radio" name="ocr-mode" checked={mode === 'area'} onChange={() => setMode('area')} />
                <span>{t('labiia.ocr.area')}</span>
              </label>
              {mode === 'area' && pageSource && (
                <>
                  {pageSource.count > 1 && (
                    <label className="ocr-check">
                      <span>{t('labiia.ocr.areaPage')}</span>
                      <input
                        type="number"
                        min={1}
                        max={pageSource.count}
                        value={areaPage}
                        onChange={(e) => {
                          setAreaPage(Math.max(1, Math.min(pageSource.count, Number(e.target.value) || 1)))
                          setArea(null)
                        }}
                      />
                    </label>
                  )}
                  <AreaPicker pageSource={pageSource} page={Math.min(areaPage, pageSource.count)} area={area} onChange={setArea} />
                </>
              )}
            </fieldset>
            <fieldset>
              <legend>{t('labiia.ocr.reader.title')}</legend>
              {(['common', 'difficult'] as const).map((r) => (
                <label key={r} className="ocr-check ocr-reader">
                  <input type="radio" name="ocr-reader" checked={reader === r} disabled={r === 'difficult' && !extra} onChange={() => setReader(r)} />
                  <span>
                    {t(`labiia.ocr.reader.${r}`)}
                    <span className="ocr-note">{t(`labiia.ocr.reader.${r}Hint`)}</span>
                  </span>
                </label>
              ))}
            </fieldset>
            {pageSource?.kind === 'pdf' && (
              <label className="ocr-check">
                <input type="checkbox" checked={fine} onChange={(e) => setFine(e.target.checked)} />
                <span>{t('labiia.ocr.smallPrint')}</span>
              </label>
            )}
            <p className="ocr-note">{t('labiia.ocr.local')}</p>
            {missing.length > 0 && (
              <p className="ocr-consent">
                {t('labiia.ocr.downloadNeeded', {
                  languages: missing.map((d) => `${nameOf(d.code)} (${megabytes(d.size)} MB)`).join(', ')
                })}
              </p>
            )}
            {needsExtra && <p className="ocr-consent">{t('labiia.ocr.extra.downloadNeeded', { size: extraSize })}</p>}
            {sensitive && <p className="ocr-consent">{t('labiia.ocr.sensitive')}</p>}
          </div>
        )}

        {stage === 'downloading' && download && (
          <div role="status">
            <p>{t('labiia.ocr.downloading', { language: download.language ? nameOf(download.language) : t('labiia.ocr.extra.name'), received: megabytes(download.received), total: megabytes(download.total) })}</p>
            <progress className="ocr-progress" max={download.total} value={download.received} aria-label={t('labiia.ocr.downloadProgress')} />
          </div>
        )}

        {stage === 'running' && (
          <div>
            <p role="status">{t('labiia.ocr.reading', { page: run.page, current: Math.min(run.done + 1, run.total), total: run.total })}</p>
            <progress className="ocr-progress" max={run.total} value={run.done + run.progress} aria-label={t('labiia.ocr.readingProgress')} />
            <p className="ocr-note">
              {left === null ? t('labiia.ocr.timeUnknown')
                : left < 60_000 ? t('labiia.ocr.timeUnderMinute')
                : t('labiia.ocr.timeMinutes', { count: Math.ceil(left / 60_000) })}
            </p>
          </div>
        )}

        {stage === 'review' && pageSource && (
          <>
            {again.length > 0 && extra && (
              <div className="ocr-consent ocr-again">
                <span>
                  {t('labiia.ocr.again.offer', { count: again.length })}
                  {extraMissing && ` ${t('labiia.ocr.extra.downloadNeeded', { size: extraSize })}`}
                </span>
                <button type="button" className="secondary" onClick={() => void readAgain()}>
                  {t(extraMissing ? 'labiia.ocr.again.downloadAndRead' : 'labiia.ocr.again.read')}
                </button>
              </div>
            )}
            <OcrReview
              pageSource={pageSource}
              pages={results}
              area={readArea}
              onChange={setResults}
              language={LANGUAGES.find((l) => l.code === languages[0])?.corpus ?? 'pt'}
            />
            {characteristics > 0 && (
              <label className="ocr-check">
                <input type="checkbox" checked={copy} onChange={(e) => setCopy(e.target.checked)} />
                <span>{t('labiia.ocr.copyCharacteristics', { count: characteristics })}</span>
              </label>
            )}
          </>
        )}

        <div className="modal-actions">
          {stage === 'setup' && (
            <>
              <button type="button" className="secondary" onClick={closeOcr}>{t('common.cancel')}</button>
              <button type="button" className="primary" disabled={!chosen || !data || languages.length === 0} onClick={() => void start()}>
                {toDownload ? t('labiia.ocr.downloadAndRead') : t('labiia.ocr.read')}
              </button>
            </>
          )}
          {(stage === 'downloading' || stage === 'running') && (
            <button type="button" className="secondary" onClick={cancel}>{t('common.cancel')}</button>
          )}
          {stage === 'review' && (
            <>
              <button type="button" className="secondary" onClick={() => void discard()}>{t('labiia.ocr.discard')}</button>
              <button type="button" className="primary" onClick={create}>{t('labiia.ocr.create')}</button>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
