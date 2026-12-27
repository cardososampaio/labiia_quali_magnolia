/**
 * AI Results: the open project's automatic AI analyses, a tool tab like the
 * AI Assistance Viewer.
 *
 * On the left, each analysis with its status; on the right, the chosen one:
 * what it is doing or why it stopped, the actions its status allows, its
 * warnings (`saida/AVISOS.md`, on top) and its folder, file by file.
 *
 * - Every run with a state here: its steps, counts, calls and running
 *   time (RunProgressView.tsx); while running, also what it is doing now.
 * - Running: Pause and Cancel.
 * - Paused or interrupted: Resume.
 * - Usage limit with a time of return: the time, and it resumes by itself
 *   60 s after it while the program is open (ai-runs-store.ts). ChatGPT's
 *   limit gives no time: Manage usage, and Resume by hand.
 * - Error: the reason, and Resume.
 * - No run state on this machine and not finished: interrupted on another
 *   computer, with no Resume (its running state stays where it ran).
 * - Delete (asks first): the folder goes and the analysis leaves the project.
 * - Export all (to a new folder or a zip), except while it runs; the open
 *   file has its own Export (AiExportActions.tsx).
 * - Finished: a thematic analysis offers "Bring themes into the project" (a
 *   grounded theory, its categories; a discourse analysis, its theses); a
 *   content analysis's proposals go to the Viewer by themselves (deliver.ts).
 *   What was left out is counted on screen.
 */
import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { i18n } from '../../../i18n'
import { Markdown } from '../../Markdown'
import type { AnalysisFile } from '../../../labiia/ai/ai-bridge'
import { CHATGPT_USAGE_URL } from '../../../labiia/ai/AiConnectionsDialog'
import { corpusBeforeMask, deleteAnalysis, refreshAiRuns, runAction, useAiRuns, useAiRunsStore, watchAiRuns, type AiRun } from '../../../labiia/ai/ai-runs-store'
import { useAiProject } from '../../../labiia/ai/ai-project'
import { bringThemes, retryDelivery, useAiDeliveryStore } from '../../../labiia/ai/deliver'
import type { DeliveryCounts } from '../../../labiia/ai/ai-project-state'
import { proposalKey, type NotFoundReason } from '../../../labiia/ai/atr-to-project'
import type { AnalysisKind } from '../../../labiia/ai/types'
import { isQuick } from '../../../labiia/ai/run-steps'
import { serviceAndModel } from '../../../labiia/ai/ai-connections-store'
import { useDocumentStore } from '../../../stores/document-store'
import { AI_REVIEW_TAB_ID } from '../../../utils/tab-ids'
import { ExportAllActions } from './AiExportActions'
import { AiFileViewer, baseName, guardAiLink } from './AiFileViewer'
import { RunProgressView } from './RunProgressView'
import './ai-results.css'

/** The warnings the analysis leaves for the researcher, shown above everything else. */
export const WARNINGS_FILE = 'saida/AVISOS.md'

const kindName = (run: AiRun): string => i18n.t(`labiia.ai.results.kind.${isQuick(run) ? 'atrQuick' : run.kind}`)

/** A time of return: the hour today, else the date and hour. */
export function formatReturn(iso: string, now = new Date()): string {
  const at = new Date(iso)
  if (Number.isNaN(at.getTime())) return iso
  const language = i18n.language || 'en'
  const sameDay = at.toDateString() === now.toDateString()
  return sameDay
    ? at.toLocaleTimeString(language, { hour: '2-digit', minute: '2-digit' })
    : at.toLocaleString(language, { dateStyle: 'short', timeStyle: 'short' })
}

/**
 * Why a run stopped, in the interface language. Only a `labiia.` key the
 * catalogue knows is shown, the same rule the program applies to the run
 * state; anything else gives the general reason, never other text.
 */
export function reasonText(key: unknown): string {
  if (typeof key === 'string' && key.startsWith('labiia.') && i18n.exists(key)) {
    // A key naming a group of texts resolves to an object: not a reason.
    const text: unknown = i18n.t(key, { returnObjects: true })
    if (typeof text === 'string') return text
  }
  return i18n.t('labiia.ai.run.failed')
}

function formatDate(iso: string | null): string {
  if (!iso) return ''
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleString(i18n.language || 'en', { dateStyle: 'short', timeStyle: 'short' })
}

interface TreeNode {
  name: string
  path: string
  folders: TreeNode[]
  files: AnalysisFile[]
}

/** The analysis folder as a tree, folders first, each level in name order. */
export function buildTree(files: AnalysisFile[]): TreeNode {
  const root: TreeNode = { name: '', path: '', folders: [], files: [] }
  for (const f of files) {
    const parts = f.path.split('/')
    let node = root
    for (const part of parts.slice(0, -1)) {
      let next = node.folders.find((n) => n.name === part)
      if (!next) {
        next = { name: part, path: node.path ? `${node.path}/${part}` : part, folders: [], files: [] }
        node.folders.push(next)
      }
      node = next
    }
    node.files.push(f)
  }
  const sort = (n: TreeNode) => {
    n.folders.sort((a, b) => a.name.localeCompare(b.name))
    n.files.sort((a, b) => a.path.localeCompare(b.path))
    n.folders.forEach(sort)
  }
  sort(root)
  return root
}

function FileTree({ node, chosen, onChoose }: { node: TreeNode; chosen: string | null; onChoose: (f: AnalysisFile) => void }) {
  return (
    <ul className="labiia-ai-tree">
      {node.folders.map((f) => (
        <li key={f.path}>
          <details open={f.path === 'saida'}>
            <summary>{f.name}/</summary>
            <FileTree node={f} chosen={chosen} onChoose={onChoose} />
          </details>
        </li>
      ))}
      {node.files.map((f) => (
        <li key={f.path}>
          <button className={`labiia-ai-tree-file${chosen === f.path ? ' chosen' : ''}`} onClick={() => onChoose(f)} title={f.path}>
            {baseName(f.path)}
          </button>
        </li>
      ))}
    </ul>
  )
}

function StatusBlock({ run }: { run: AiRun }) {
  const { t } = useTranslation()
  const resume = <button onClick={() => void runAction('resume', run.id)}>{t('labiia.ai.results.resume')}</button>
  switch (run.view) {
    case 'running':
      return (
        <div className="labiia-ai-results-status" data-view="running">
          <div className="labiia-ai-results-actions">
            <button onClick={() => void runAction('pause', run.id)}>{t('labiia.ai.results.pause')}</button>
            <button onClick={() => void runAction('cancel', run.id)}>{t('labiia.ai.results.cancel')}</button>
          </div>
        </div>
      )
    case 'paused':
    case 'interrupted':
      return (
        <div className="labiia-ai-results-status" data-view={run.view}>
          {run.errorKey && <div>{reasonText(run.errorKey)}</div>}
          <div className="labiia-ai-results-actions">{resume}</div>
        </div>
      )
    case 'limit':
      if (run.resetsAt) {
        return (
          <div className="labiia-ai-results-status" data-view="limit">
            <div>{t('labiia.ai.results.limitUntil', { time: formatReturn(run.resetsAt) })}</div>
            <div className="labiia-ai-muted">{t('labiia.ai.results.limitAutoResume')}</div>
          </div>
        )
      }
      return (
        <div className="labiia-ai-results-status" data-view="limit">
          <div>{run.service === 'chatgpt' ? t('labiia.ai.results.limitPlan') : t('labiia.ai.results.limitNoTime')}</div>
          <div className="labiia-ai-results-actions">
            {run.service === 'chatgpt' && (
              <button className="primary" onClick={() => window.open(CHATGPT_USAGE_URL, '_blank')}>{t('labiia.ai.results.manageUsage')}</button>
            )}
            {resume}
          </div>
        </div>
      )
    case 'error':
      return (
        <div className="labiia-ai-results-status" data-view="error">
          <div>{reasonText(run.errorKey)}</div>
          {run.errorDetail && <div className="labiia-ai-muted">{run.errorDetail}</div>}
          <div className="labiia-ai-results-actions">{resume}</div>
        </div>
      )
    case 'elsewhere':
      return (
        <div className="labiia-ai-results-status" data-view="elsewhere">
          <div>{t('labiia.ai.results.elsewhere')}</div>
        </div>
      )
    default:
      return null
  }
}

/** At most this many excerpts not found are listed (the count says how many there are). */
const NOT_FOUND_SHOWN = 50

const NOT_FOUND_REASONS: Record<NotFoundReason, string> = {
  'not-verified': 'labiia.ai.proposals.reason.notVerified',
  'not-located': 'labiia.ai.proposals.reason.notLocated',
  ambiguous: 'labiia.ai.proposals.reason.ambiguous',
  omission: 'labiia.ai.proposals.reason.omission'
}

function shortQuote(text: string): string {
  const one = text.replace(/\s+/g, ' ').trim()
  return Array.from(one).length > 160 ? Array.from(one).slice(0, 157).join('') + '…' : one
}

/** The numbers of a delivery: this session's, else those kept with the project. */
function DeliveryCountsView({ counts, kind }: { counts: DeliveryCounts; kind: AnalysisKind }) {
  const { t } = useTranslation()
  return (
    <>
      <div>{counts.codings > 0 ? t('labiia.ai.proposals.sent', { count: counts.codings }) : t('labiia.ai.proposals.noneSent')}</div>
      {counts.counterEvidence !== undefined && <div>{t(kind === 'ac' ? 'labiia.ai.proposals.counterEvidence' : proposalKey(kind, 'counterEvidence'), { count: counts.counterEvidence })}</div>}
      {counts.skipped && (
        <>
          <div>{t('labiia.ai.proposals.skippedAlreadyCoded', { count: counts.skipped.alreadyCoded })}</div>
          {!!counts.skipped.noCategory && <div>{t('labiia.ai.proposals.skippedNoCategory', { count: counts.skipped.noCategory })}</div>}
          <div>{t('labiia.ai.proposals.skippedNoMajority', { count: counts.skipped.noMajority })}</div>
          <div>{t('labiia.ai.proposals.skippedInvalid', { count: counts.skipped.invalid })}</div>
        </>
      )}
      {counts.notFound !== undefined && <div>{t('labiia.ai.proposals.notFound', { count: counts.notFound })}</div>}
    </>
  )
}

/**
 * A finished analysis and the project: the button to bring in the themes,
 * categories or theses, the content analysis's delivery (or why it failed,
 * with a way to try again), and what each left out (excerpts not found,
 * counter-evidence, units skipped).
 */
function ProposalsBlock({ run }: { run: AiRun }) {
  const { t } = useTranslation()
  const ai = useAiProject()
  const entry = ai?.analyses.find((a) => a.id === run.id)
  const delivered = !!entry?.proposalsDelivered
  const report = useAiDeliveryStore((s) => s.reports[run.id])
  const failed = useAiDeliveryStore((s) => !!s.failed[run.id])
  const [busy, setBusy] = useState(false)

  if (run.status !== 'done' || !run.kind) return null
  const act = async (action: () => Promise<unknown>) => {
    setBusy(true)
    try {
      await action()
    } finally {
      setBusy(false)
    }
  }
  const openViewer = () => useDocumentStore.getState().openToolTab(AI_REVIEW_TAB_ID)
  const counts: DeliveryCounts | undefined = report
    ? { codings: report.codings, codes: report.codes, counterEvidence: report.counterEvidence, skipped: report.skipped, notFound: report.notFound?.length }
    : delivered
      ? entry?.delivery
      : undefined
  return (
    <section className="labiia-ai-results-proposals" data-testid="ai-proposals">
      <h3>{t('labiia.ai.proposals.title')}</h3>
      {run.kind !== 'ac' && (
        <>
          {delivered && <p className="labiia-ai-muted">{t(proposalKey(run.kind, 'broughtBefore'))}</p>}
          <div className="labiia-ai-results-actions">
            <button className="primary" disabled={busy} onClick={() => void act(() => bringThemes(run.id))}>{t(proposalKey(run.kind, 'bringThemes'))}</button>
            {delivered && <button onClick={openViewer}>{t('labiia.ai.proposals.openViewer')}</button>}
          </div>
        </>
      )}
      {run.kind === 'ac' && !delivered && failed && (
        <>
          <p data-testid="ai-delivery-failed">{t('labiia.ai.proposals.loadFailed')}</p>
          <div className="labiia-ai-results-actions">
            <button disabled={busy} onClick={() => void act(() => retryDelivery(run.id))}>{t('labiia.ai.proposals.retry')}</button>
          </div>
        </>
      )}
      {run.kind === 'ac' && (delivered || !failed) && (
        <>
          <p className="labiia-ai-muted">{delivered ? t('labiia.ai.proposals.acDelivered') : t('labiia.ai.proposals.acPending')}</p>
          {delivered && (
            <div className="labiia-ai-results-actions">
              <button onClick={openViewer}>{t('labiia.ai.proposals.openViewer')}</button>
            </div>
          )}
        </>
      )}
      {counts && (
        <div className="labiia-ai-results-report">
          <DeliveryCountsView counts={counts} kind={run.kind} />
          {report?.notFound && report.notFound.length > 0 && (
            <ul className="labiia-ai-results-notfound">
              {report.notFound.slice(0, NOT_FOUND_SHOWN).map((n, i) => (
                <li key={i}>
                  {t('labiia.ai.proposals.notFoundItem', { quote: shortQuote(n.quote), file: n.file, reason: t(NOT_FOUND_REASONS[n.reason]) })}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  )
}

function RunDetail({ run }: { run: AiRun }) {
  const { t } = useTranslation()
  const [files, setFiles] = useState<AnalysisFile[] | null>(null)
  const [warnings, setWarnings] = useState<string | null>(null)
  const [chosen, setChosen] = useState<AnalysisFile | null>(null)

  useEffect(() => {
    let live = true
    window.api.ai
      .analysisFiles(run.id)
      .then((list) => live && setFiles(list ?? []))
      .catch(() => live && setFiles([]))
    return () => {
      live = false
    }
  }, [run.id, run.files, run.status])

  useEffect(() => {
    setChosen(null)
  }, [run.id])

  const hasWarnings = !!files?.some((f) => f.path === WARNINGS_FILE)
  useEffect(() => {
    let live = true
    setWarnings(null)
    if (hasWarnings) {
      window.api.ai
        .analysisReadAll(run.id, WARNINGS_FILE)
        .then((text) => live && setWarnings(text))
        .catch(() => {})
    }
    return () => {
      live = false
    }
  }, [run.id, hasWarnings, run.files])

  const tree = useMemo(() => buildTree(files ?? []), [files])
  // A link to another file of this analysis opens it in the viewer.
  const openPath = (path: string): void => {
    const found = files?.find((f) => f.path === path)
    if (found) setChosen(found)
  }

  return (
    <div className="labiia-ai-results-detail">
      {warnings !== null && (
        <section className="labiia-ai-results-warnings" data-testid="ai-warnings" onClick={(e) => guardAiLink(e, WARNINGS_FILE, openPath)} onAuxClick={(e) => guardAiLink(e, WARNINGS_FILE)}>
          <h3>{t('labiia.ai.results.warnings')}</h3>
          <Markdown text={warnings} />
        </section>
      )}
      <header className="labiia-ai-results-head">
        <h2>
          {run.kind ? kindName(run) : ''} · {t(`labiia.ai.results.status.${run.view}`)}
        </h2>
        {run.question && <p className="labiia-ai-results-question">{run.question}</p>}
        <p className="labiia-ai-muted">
          {serviceAndModel(run.service, run.model)}
          {run.createdAt ? ` · ${t('labiia.ai.results.started', { date: formatDate(run.createdAt) })}` : ''}
        </p>
      </header>
      {run.view !== 'elsewhere' && run.view !== 'unreadable' && <RunProgressView run={run} files={files} />}
      {run.view !== 'done' && run.view !== 'cancelled' && run.view !== 'elsewhere' && corpusBeforeMask(run.id) && (
        <p className="labiia-ai-warning" data-testid="corpus-before-mask">{t('labiia.ai.results.maskOlder')}</p>
      )}
      <StatusBlock run={run} />
      <ProposalsBlock run={run} />
      <div className="labiia-ai-results-actions">
        <button onClick={() => void deleteAnalysis(run.id)} disabled={run.view === 'running'}>{t('labiia.ai.results.delete')}</button>
      </div>
      <ExportAllActions runId={run.id} disabled={run.view === 'running'} />
      <section className="labiia-ai-results-files">
        <div className="labiia-ai-results-tree">
          <h3>{t('labiia.ai.results.files')}</h3>
          {files && files.length === 0 && <p className="labiia-ai-muted">{t('labiia.ai.results.noFiles')}</p>}
          {files && files.length > 0 && <FileTree node={tree} chosen={chosen?.path ?? null} onChoose={setChosen} />}
        </div>
        <div className="labiia-ai-results-viewer">
          {chosen ? <AiFileViewer key={chosen.path} runId={run.id} file={chosen} onOpenPath={openPath} /> : <p className="labiia-ai-muted">{t('labiia.ai.results.chooseFile')}</p>}
        </div>
      </section>
    </div>
  )
}

export function AiResultsTab() {
  const { t } = useTranslation()
  const { runs, active } = useAiRuns()
  const selected = useAiRunsStore((s) => s.selected)

  useEffect(() => {
    watchAiRuns()
    void refreshAiRuns()
  }, [])

  const shown = runs.find((r) => r.id === selected) ?? runs.find((r) => r.id === active) ?? runs[runs.length - 1]

  return (
    <div className="labiia-ai-results">
      <aside className="labiia-ai-results-list">
        <div className="labiia-ai-results-list-head">
          <h2>{t('labiia.ai.results.title')}</h2>
          <button onClick={() => void refreshAiRuns()}>{t('labiia.ai.results.refresh')}</button>
        </div>
        {runs.length === 0 && <p className="labiia-ai-muted">{t('labiia.ai.results.empty')}</p>}
        <ul>
          {runs.map((r) => (
            <li key={r.id}>
              <button
                className={`labiia-ai-results-item${shown?.id === r.id ? ' chosen' : ''}`}
                data-run={r.id}
                onClick={() => useAiRunsStore.setState({ selected: r.id })}
              >
                <span className="labiia-ai-results-item-title">
                  {r.kind ? kindName(r) : r.id}
                  <span className={`labiia-ai-results-badge ${r.view}`}>{t(`labiia.ai.results.status.${r.view}`)}</span>
                </span>
                {r.question && <span className="labiia-ai-results-item-question">{r.question}</span>}
                <span className="labiia-ai-muted">{formatDate(r.createdAt)}</span>
              </button>
            </li>
          ))}
        </ul>
      </aside>
      {shown ? <RunDetail key={shown.id} run={shown} /> : <div className="labiia-ai-results-detail" />}
    </div>
  )
}

/** Follows the runs from the start, so AI Results opens when an analysis starts and the project's index stays current. */
export function AiResultsWatcher() {
  useEffect(() => {
    watchAiRuns()
  }, [])
  return null
}
