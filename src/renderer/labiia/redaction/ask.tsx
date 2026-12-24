/**
 * The question every export asks when the project marks something: with the
 * sensitive passages and terms hidden, or with the whole text. It is never
 * answered silently, and with nothing marked it is never asked, so that the
 * file is what it always was.
 */
import { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { t } from '../../i18n'
import { OutputMask } from './output'
import { takeSnapshot, type MaskSnapshot } from './snapshot'
import { keepTabInside } from '../cases/speakers-modal'

/** The mask to apply, or null for the whole text. */
export type MaskChoice = OutputMask | null

/** The open project's marks, read where the project is. The stores are taken
 *  when asked for: the platform layer loads this before they can exist. */
export async function localSnapshot(): Promise<MaskSnapshot | null> {
  const [{ useCodeStore }, { useDocumentStore }, { useLabiiaState }] = await Promise.all([
    import('../../stores/code-store'), import('../../stores/document-store'), import('../state/store')
  ])
  const { sources, sourceContents } = useDocumentStore.getState()
  return takeSnapshot(
    { codes: useCodeStore.getState().codes, redaction: useLabiiaState.getState().data.redaction, sources, contents: sourceContents },
    async (source, regions) => (await import('./pdf-regions')).pdfRegionText(source, regions)
  )
}

let provider: () => Promise<MaskSnapshot | null> = localSnapshot

/** A window that doesn't hold the project asks the one that does (windows.ts). */
export function setSnapshotProvider(next: () => Promise<MaskSnapshot | null>): void {
  provider = next
}

/** Whether something may be marked, without waiting: what the project says
 *  here, or "perhaps" in a window that has to ask. */
let marks: () => boolean = () => false
export const mayHaveMarks = (): boolean => provider !== localSnapshot || marks()
export function setMarksProbe(next: () => boolean): void {
  marks = next
}

interface Question {
  snapshot: MaskSnapshot
  defaultOn: boolean
  note?: string
}

/** Opens the screen where what is hidden is chosen: only in the window that has it. */
let manage: (() => void) | null = null
export function setManageMasking(open: () => void): void {
  manage = open
}

function AskDialog({ snapshot, defaultOn, note, done }: Question & { done: (masked: boolean | undefined) => void }): JSX.Element {
  const [on, setOn] = useState(defaultOn)
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape') return
      // The dialog behind this one stays open.
      e.stopPropagation()
      done(undefined)
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [done])
  const codes = snapshot.redaction.sensitiveCodeGuids.length
  const terms = snapshot.redaction.terms.length
  return (
    <div className="modal-overlay" style={{ zIndex: 1500 }}>
      <form
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-label={t('labiia.redaction.ask.title')}
        style={{ maxWidth: 520 }}
        onKeyDown={(e) => keepTabInside(e, e.currentTarget)}
        onSubmit={(e) => {
          e.preventDefault()
          done(on)
        }}
      >
        <h2>{t('labiia.redaction.ask.title')}</h2>
        <label style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}>
          <input type="checkbox" checked={on} autoFocus onChange={(e) => setOn(e.target.checked)} />
          <span>{t('labiia.redaction.ask.option')}</span>
        </label>
        <p style={{ color: 'var(--text-secondary)', margin: '8px 0' }}>
          {t('labiia.redaction.ask.codes', { count: codes })} · {t('labiia.redaction.ask.terms', { count: terms })}
        </p>
        <p role="status" style={{ margin: '8px 0' }}>
          {on ? t('labiia.redaction.ask.masked') : t('labiia.redaction.ask.whole')}
        </p>
        {note && <p style={{ margin: '8px 0' }}>{note}</p>}
        <div className="modal-actions">
          {manage && (
            <button type="button" className="secondary" style={{ marginInlineEnd: 'auto' }} onClick={() => { done(undefined); manage!() }}>
              {t('labiia.redaction.ask.manage')}
            </button>
          )}
          <button type="button" className="secondary" onClick={() => done(undefined)}>{t('labiia.redaction.cancel')}</button>
          <button type="submit">{t('labiia.redaction.ask.export')}</button>
        </div>
      </form>
    </div>
  )
}

/** Shows the question. Replaced in tests, which have no page to show it on. */
let show = (question: Question): Promise<boolean | undefined> =>
  new Promise((resolve) => {
    const before = document.activeElement as HTMLElement | null
    const host = document.body.appendChild(document.createElement('div'))
    const root = createRoot(host)
    let answered = false
    const done = (masked: boolean | undefined): void => {
      if (answered) return
      answered = true
      root.unmount()
      host.remove()
      // The keyboard goes back to where it was.
      if (before?.isConnected && !before.closest('[inert]')) before.focus()
      resolve(masked)
    }
    root.render(<AskDialog {...question} done={done} />)
  })

export function setAskDialog(next: typeof show): void {
  show = next
}

/**
 * How this export leaves: undefined when the person gave up (or the marks
 * could not be read, when nothing may leave). `defaultOn` is for what is made
 * to be read by others; off for working exports.
 */
export async function askMask(defaultOn: boolean, note?: string): Promise<MaskChoice | undefined> {
  let snapshot: MaskSnapshot | null
  try {
    snapshot = await provider()
  } catch (e) {
    void window.api.showMessage(t('labiia.redaction.ask.failed', { detail: e instanceof Error ? e.message : String(e) }), 'error')
    return undefined
  }
  if (!snapshot) return null
  const masked = await show({ snapshot, defaultOn, note })
  if (masked === undefined) return undefined
  return masked ? new OutputMask(snapshot) : null
}

// ── Exports that are asked about before they are written ──

let decided: { mask: MaskChoice } | null = null

/** Runs an export whose choice was already made, so it isn't asked again. */
export async function withDecision<T>(mask: MaskChoice, run: () => T | Promise<T>): Promise<T> {
  const before = decided
  decided = { mask }
  try {
    return await run()
  } finally {
    decided = before
  }
}

/** The choice for a file at the door: the one already made, or asked now. */
export function choiceFor(defaultOn: boolean, note?: string): Promise<MaskChoice | undefined> {
  return decided ? Promise.resolve(decided.mask) : askMask(defaultOn, note)
}

/** A finished text file about to be written: a working export, asked about
 *  here. Its suggested name may carry a word of the project too. */
export async function gated<T>(content: string, kind: 'csv' | 'markup', save: (content: string, name?: string) => Promise<T>, name?: string): Promise<T | null> {
  const mask = await choiceFor(false)
  if (mask === undefined) return null
  const out = mask ? mask[kind](content) : content
  return name === undefined ? save(out) : save(out, mask ? mask.fileName(name) : name)
}

type OutputFile = { name: string; mime: string; data: string }

const fromBase64 = (data: string): string => new TextDecoder().decode(Uint8Array.from(atob(data), (c) => c.charCodeAt(0)))
function toBase64(text: string): string {
  const bytes = new TextEncoder().encode(text)
  let out = ''
  for (let i = 0; i < bytes.length; i += 0x8000) out += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(out)
}

/**
 * A file of an analysis' result, about to be written. A text file is masked
 * here. A finished picture can't be: with masking chosen nothing is written,
 * and the person is told to run the analysis with masking.
 */
export async function gatedFile<T>(file: OutputFile, save: (file: OutputFile) => Promise<T>): Promise<T | null> {
  // The program's own diagnostics have nothing of the project in them.
  if (file.name === 'labiia_quali-diagnostico.txt') return save(file)
  const extension = file.name.slice(file.name.lastIndexOf('.') + 1).toLowerCase()
  const text = ['csv', 'svg', 'html', 'gexf', 'txt', 'md'].includes(extension)
  const mask = await choiceFor(false, text ? undefined : t('labiia.redaction.ask.picture'))
  if (mask === undefined) return null
  if (!mask) return save(file)
  if (!text) {
    void window.api.showMessage(t('labiia.redaction.ask.pictureRefused'), 'info')
    return null
  }
  const content = fromBase64(file.data)
  const masked = extension === 'csv' ? mask.csv(content)
    : extension === 'gexf' ? mask.gexf(content)
      : extension === 'svg' || extension === 'html' ? mask.markup(content) : mask.free(content)
  return save({ ...file, name: mask.fileName(file.name), data: toBase64(masked) })
}
