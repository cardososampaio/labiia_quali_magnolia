/**
 * Text recognition with Tesseract (WebAssembly), one page at a time, in a
 * worker thread of the helper. The language data is read from the folder the
 * program downloaded it to and from nowhere else: nothing here uses the
 * network, and no page leaves the computer.
 *
 * The worker is kept between the pages of one recognition and ended when the
 * program says it has finished, on Cancel, after a failure, or when idle, so
 * its memory is given back.
 */
import { existsSync } from 'fs'
import { join } from 'path'
import { createWorker, type Worker } from 'tesseract.js'
import { OCR_LANGUAGES, type OcrLanguage, type OcrParagraphs, type OcrRequest } from '../../renderer/labiia/ocr/protocol'

/** Fully automatic page segmentation: columns are read one after the other. */
const PAGE_SEGMENTATION = '3'
/** Sauvola's local threshold. With the default one, a photograph with a shadow across it loses half its text. */
const THRESHOLDING = '2'
const IDLE_MS = 60_000

/** The bundled worker beside the helper; from the sources (tests), Tesseract.js's own. */
const bundledWorker = (): string | undefined => {
  const path = join(__dirname, 'ocr-worker.cjs')
  return existsSync(path) ? path : undefined
}

let worker: { key: string; ready: Promise<Worker> } | null = null
let running: { jobId: string; fail: (error: Error) => void } | null = null
let queue: Promise<unknown> = Promise.resolve()
let idle: ReturnType<typeof setTimeout> | undefined
let onProgress: (value: number) => void = () => {}
/** Recognitions that were cancelled: pages of theirs still waiting are not read. */
const cancelled = new Set<string>()

function drop(): Promise<void> {
  const was = worker
  worker = null
  // A worker that never started has nothing to end.
  return was ? was.ready.then((w) => w.terminate()).then(() => {}, () => {}) : Promise.resolve()
}

function start(dataDir: string, languages: OcrLanguage[]): Promise<Worker> {
  const key = `${dataDir}|${languages.join('+')}`
  if (worker?.key === key) return worker.ready
  void drop()
  const workerPath = bundledWorker()
  const ready = createWorker(languages, 1, {
    ...(workerPath ? { workerPath } : {}),
    // Without a folder here Tesseract.js would download from a CDN.
    langPath: dataDir,
    gzip: false,
    cacheMethod: 'none',
    logger: (m: { status: string; progress: number }) => {
      if (m.status === 'recognizing text') onProgress(m.progress)
    },
    // Without a handler Tesseract.js throws outside any promise, which would end the helper.
    errorHandler: () => {}
  }).then((w) => {
    // Likewise a crash of the thread itself.
    ;(w as unknown as { worker?: { on?: (e: string, f: (err: Error) => void) => void } }).worker?.on?.('error', (error) => {
      running?.fail(error)
    })
    return w
  })
  worker = { key, ready }
  return ready
}

function codeOf(error: unknown): Error {
  const text = error instanceof Error ? error.message : String(error)
  if (/^ocr-/.test(text)) return new Error(text)
  if (/read image|unknown format|pix not read/i.test(text)) return new Error('ocr-image')
  if (/memory|OOM|Aborted/i.test(text)) return new Error('ocr-memory')
  return new Error(`ocr-engine: ${text.slice(0, 300)}`)
}

async function read(dataDir: string, request: OcrRequest, progress: (value: number) => void): Promise<OcrParagraphs> {
  if (cancelled.has(request.jobId)) throw new Error('ocr-cancelled')
  const languages = OCR_LANGUAGES.filter((l) => request.languages.includes(l))
  if (languages.length === 0 || languages.some((l) => !existsSync(join(dataDir, `${l}.traineddata`)))) {
    throw new Error('ocr-no-data')
  }
  clearTimeout(idle)
  let fail!: (error: Error) => void
  const failed = new Promise<never>((_, reject) => { fail = reject })
  running = { jobId: request.jobId, fail }
  onProgress = progress
  try {
    const work = (async () => {
      const w = await start(dataDir, languages)
      await w.setParameters({
        tessedit_pageseg_mode: PAGE_SEGMENTATION,
        thresholding_method: THRESHOLDING,
        user_defined_dpi: String(Math.round(request.dpi) || 200)
      } as unknown as Parameters<Worker['setParameters']>[0])
      const { data } = await w.recognize(Buffer.from(request.image, 'base64'), {}, { blocks: true, text: false })
      return (data.blocks ?? []).flatMap((block) => block.paragraphs.map((paragraph) =>
        paragraph.lines.map((line) => line.words.map((word) => ({
          text: word.text,
          confidence: Math.round(word.confidence),
          box: [word.bbox.x0, word.bbox.y0, word.bbox.x1, word.bbox.y1] as [number, number, number, number]
        })))))
    })()
    // Cancel rejects `failed`; the ended worker's own promise never settles.
    work.catch(() => {})
    return await Promise.race([work, failed])
  } catch (error) {
    void drop()
    throw codeOf(error)
  } finally {
    running = null
    onProgress = () => {}
    clearTimeout(idle)
    idle = setTimeout(() => { void drop() }, IDLE_MS)
    idle.unref?.()
  }
}

/** Reads one page. Pages asked for together are read in turn. */
export function recognize(dataDir: string, request: OcrRequest, progress: (value: number) => void = () => {}): Promise<OcrParagraphs> {
  const next = queue.then(() => read(dataDir, request, progress))
  queue = next.catch(() => {})
  return next
}

export function cancel(jobId: string): void {
  cancelled.add(jobId)
  if (running?.jobId === jobId) {
    running.fail(new Error('ocr-cancelled'))
    void drop()
  }
}

/** Ends the worker, if no page is being read. */
export function release(): Promise<void> {
  if (running) return Promise.resolve()
  clearTimeout(idle)
  return drop()
}
