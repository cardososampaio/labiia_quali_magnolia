/**
 * Handing a finished AI analysis to the AI Assistance Viewer, as proposals
 * the researcher approves or denies there (the same path as an AI app's).
 *
 * - Content analysis: delivered by itself once the run is done, while the
 *   project it started in is open (its `projectId`), and only once
 *   (`proposalsDelivered` in the project's index, which marks the project
 *   changed). A run that ends while another project is open is delivered
 *   the next time its own project opens. The run's event and the project's
 *   opening may both ask: a delivery in progress is never started twice,
 *   and a delivered analysis is never delivered again.
 * - Thematic analysis, grounded theory and discourse analysis: only from AI
 *   Results ("Bring themes into the project", or categories, or theses);
 *   bringing them again asks first.
 * - A project still being opened is skipped: its documents and its own
 *   proposals are not loaded yet. The opening's end asks again
 *   (`aiProjectOpened`).
 * - What was left out (excerpts not found, counter-evidence, units skipped)
 *   is kept for AI Results to show: the numbers with the project's index
 *   (`delivery`), the excerpts for this session.
 * - A content analysis whose files are damaged or missing on this machine
 *   is not tried again on every refresh: AI Results says it failed and
 *   offers to try again.
 */
import { create } from 'zustand'
import { t } from '../../i18n'
import { useAiStore, type AiProposal, type AiSession } from '../../stores/ai-store'
import { useCodeStore } from '../../stores/code-store'
import { useDocumentStore } from '../../stores/document-store'
import { usePreferencesStore } from '../../stores/preferences-store'
import { useProjectStore } from '../../stores/project-store'
import { buildAnalysisInitData } from '../../utils/build-analysis-init-data'
import { codeColourPresetsFor } from '../../utils/code-colours'
import { generateGuid } from '../../utils/guid'
import { AI_REVIEW_TAB_ID } from '../../utils/tab-ids'
import type { AiChange } from '../../utils/ai/tools'
import { AnalysisFileMissing, loadAcProposals, type AcSkipped } from './ac-to-project'
import { updateAiAnalyses } from './ai-project'
import { aiFor, aiProjectLoading, projectKey, type DeliveryCounts } from './ai-project-state'
import { loadAtrProposals, proposalKey, type NotFoundExcerpt, type ProposalItem } from './atr-to-project'

/** What a delivery sent and what it left out, for AI Results. */
export interface DeliveryReport {
  /** Codings proposed. */
  codings: number
  /** Codes proposed. */
  codes: number
  notFound?: NotFoundExcerpt[]
  counterEvidence?: number
  skipped?: AcSkipped
}

interface DeliveryState {
  /** This session's deliveries, with the excerpts left out. */
  reports: Record<string, DeliveryReport>
  /**
   * Content analyses whose results could not be turned into proposals (a
   * damaged or missing file, names that could not be put back). They are
   * not tried again until the project is opened again or the researcher
   * asks (`retryDelivery`). Only the fact is kept, never file contents.
   */
  failed: Record<string, true>
}

export const useAiDeliveryStore = create<DeliveryState>(() => ({ reports: {}, failed: {} }))

function report(id: string, items: ProposalItem[], extra: Partial<DeliveryReport>): DeliveryReport {
  const r: DeliveryReport = {
    codings: items.filter((i) => i.change.type === 'addCoding').length,
    codes: items.filter((i) => i.change.type === 'newCode').length,
    ...extra
  }
  useAiDeliveryStore.setState((s) => ({ reports: { ...s.reports, [id]: r } }))
  return r
}

/** The numbers of a delivery, as kept in the project's index (no text). */
function countsOf(r: DeliveryReport): DeliveryCounts {
  return {
    codings: r.codings,
    codes: r.codes,
    ...(r.notFound ? { notFound: r.notFound.length } : {}),
    ...(r.counterEvidence !== undefined ? { counterEvidence: r.counterEvidence } : {}),
    ...(r.skipped ? { skipped: { ...r.skipped } } : {})
  }
}

function setFailed(id: string, failed: boolean): void {
  useAiDeliveryStore.setState((s) => {
    const next = { ...s.failed }
    if (failed) next[id] = true
    else delete next[id]
    return { failed: next }
  })
}

/** A project was opened: its failed deliveries may be tried again. */
export function clearDeliveryFailures(): void {
  useAiDeliveryStore.setState({ failed: {} })
}

/**
 * The researcher asks to try a failed content analysis delivery again. The
 * analysis is taken as on this machine, so a file still missing shows the
 * failure again rather than waiting as if the folder were on its way.
 */
export async function retryDelivery(id: string): Promise<void> {
  setFailed(id, false)
  await deliverPendingAc(new Set([id]))
}

/**
 * Adds proposals to the Viewer under a new session named `app`, each
 * attributed to `model`, and opens the Viewer. New codes get references
 * after the project's own (renumbered if one is taken meanwhile) and a
 * colour, as the Viewer's other proposals do.
 *
 * `added` runs as soon as the proposals are in the Viewer's list (or at once,
 * with none): whatever fails after that point must not lead to a second
 * delivery of the same proposals.
 */
export function deliver(app: string, model: string, items: { change: AiChange; reason: string }[], added?: () => void): void {
  if (!items.length) {
    added?.()
    return
  }
  const ai = useAiStore.getState()
  const refs = structuredClone(ai.refs)
  const palette = codeColourPresetsFor(usePreferencesStore.getState())
  const codeCount = useCodeStore.getState().flatCodes().length
  const renamed = new Map<string, string>()
  const changes: AiChange[] = items.map(({ change }) => {
    if (change.type !== 'newCode') return change
    let n = Object.keys(refs.newCodes).length + 1
    while (refs.newCodes[`N${n}`] !== undefined) n++
    const ref = `N${n}`
    renamed.set(change.ref, ref)
    refs.newCodes[ref] = change.name
    const parentRef = change.parentRef ? renamed.get(change.parentRef) ?? change.parentRef : undefined
    const color = change.color || (parentRef && refs.newCodeColours?.[parentRef]) || palette[(codeCount + Object.keys(refs.newCodes).length - 1) % palette.length]
    refs.newCodeColours = { ...refs.newCodeColours, [ref]: color }
    return { ...change, ref, ...(parentRef ? { parentRef } : {}), color }
  })
  const now = new Date().toISOString()
  const session: AiSession = { id: `auto:${generateGuid()}`, app, createdAt: now }
  const proposals: AiProposal[] = changes.map((change, i) => ({
    id: generateGuid(),
    chatId: session.id,
    change: change.type === 'addCoding' && change.codeRef ? { ...change, codeRef: renamed.get(change.codeRef) ?? change.codeRef } : change,
    reason: items[i].reason,
    status: 'pending',
    createdAt: now,
    model
  }))
  useAiStore.setState((s) => ({ refs, sessions: [session, ...s.sessions], proposals: [...s.proposals, ...proposals] }))
  added?.()
  useProjectStore.getState().markDirty()
  useDocumentStore.getState().openToolTab(AI_REVIEW_TAB_ID)
}

function markDelivered(id: string, r: DeliveryReport): void {
  const delivery = countsOf(r)
  updateAiAnalyses((list) => list.map((a) => (a.id === id ? { ...a, proposalsDelivered: true, delivery } : a)))
}

/** The open project's index entry for `id`, while the project is fully open and still `owner`. */
function entryNow(id: string, owner: { key: string; projectId: string }) {
  const project = useProjectStore.getState()
  if (aiProjectLoading(project) || projectKey(project) !== owner.key) return null
  const ai = aiFor(project)
  if (ai?.projectId !== owner.projectId) return null
  return ai.analyses.find((a) => a.id === id) ?? null
}

/** Deliveries being prepared, by `projectId|analysis id`. */
const preparing = new Set<string>()

/**
 * Delivers every finished content analysis of the open project not yet
 * delivered. `present`: the analyses whose folder is on this machine. A file
 * missing from one of them is a lasting failure; from any other, the folder
 * may still be coming back from the project file, and a later refresh tries
 * again.
 */
export async function deliverPendingAc(present?: ReadonlySet<string>): Promise<void> {
  const project = useProjectStore.getState()
  if (aiProjectLoading(project)) return
  const ai = aiFor(project)
  if (!ai) return
  const owner = { key: projectKey(project), projectId: ai.projectId }
  for (const a of ai.analyses) {
    const key = `${ai.projectId}|${a.id}`
    if (a.kind !== 'ac' || a.status !== 'done' || a.proposalsDelivered || preparing.has(key) || useAiDeliveryStore.getState().failed[a.id]) continue
    preparing.add(key)
    try {
      const result = await loadAcProposals(a.id, buildAnalysisInitData('word-frequencies'), useAiStore.getState().refs)
      // Checked again with no wait before delivering: another project, or a
      // delivery that got there first, stops this one.
      const entry = entryNow(a.id, owner)
      if (!entry || entry.proposalsDelivered || entry.status !== 'done') continue
      deliver(t('labiia.ai.proposals.appAc'), entry.model, result.items, () =>
        markDelivered(a.id, report(a.id, result.items, { skipped: result.skipped }))
      )
    } catch (e) {
      // Not on this machine yet: the next refresh tries again. Anything
      // else would fail the same way every time.
      const comingBack = e instanceof AnalysisFileMissing && !present?.has(a.id)
      // Delivered already (something failed after the proposals were added):
      // not a failure of the delivery.
      const entry = entryNow(a.id, owner)
      if (!comingBack && entry && !entry.proposalsDelivered) setFailed(a.id, true)
    } finally {
      preparing.delete(key)
    }
  }
}

/**
 * "Bring themes into the project": the finished analysis `id` as proposals
 * (themes, or the categories of a grounded theory, or the theses of a
 * discourse analysis). Asks first when they were brought before. Returns whether
 * anything was delivered.
 */
export async function bringThemes(id: string): Promise<boolean> {
  const project = useProjectStore.getState()
  const ai = aiFor(project)
  const entry = ai?.analyses.find((a) => a.id === id)
  if (!ai || !entry || entry.kind === 'ac' || entry.status !== 'done' || aiProjectLoading(project)) return false
  const kind = entry.kind
  if (entry.proposalsDelivered && !(await window.api.askConfirm(t(proposalKey(kind, 'alreadyBrought')), t('labiia.ai.proposals.bringAgain')))) return false
  const owner = { key: projectKey(project), projectId: ai.projectId }
  const key = `${ai.projectId}|${id}`
  if (preparing.has(key)) return false
  preparing.add(key)
  try {
    const result = await loadAtrProposals(id, buildAnalysisInitData('word-frequencies'), useAiStore.getState().refs, kind)
    const now = entryNow(id, owner)
    if (!now) return false
    let added = false
    try {
      deliver(t(kind === 'atr' ? 'labiia.ai.proposals.appAtr' : proposalKey(kind, 'app')), now.model, result.items, () => {
        added = true
        markDelivered(id, report(id, result.items, { notFound: result.notFound, counterEvidence: result.counterEvidence }))
      })
    } catch {
      // The proposals are in the Viewer: opening it is all that failed.
      if (added) return true
      throw new Error('deliver-failed')
    }
    return true
  } catch {
    void window.api.showMessage?.(t('labiia.ai.proposals.loadFailed'), 'error')
    return false
  } finally {
    preparing.delete(key)
  }
}
