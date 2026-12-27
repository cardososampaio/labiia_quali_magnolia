/**
 * How the AI Results screen describes a run in progress: the steps of its
 * method with the ones done and the current one, what it is doing now, and
 * its running time. Analyses take long, and the person needs to see that the
 * run is moving and roughly where it is, without a made-up percentage.
 *
 * - Thematic analysis: a step counts as written when its file exists in
 *   `saida/` (`00-…` to `05-…`; the report needs both `06-…` and `07-…`). The
 *   current step is the first without its file. The method goes back to
 *   earlier steps on purpose; that shows in the activity, not here.
 * - Quick thematic analysis, content analysis, grounded theory and discourse
 *   analysis: the step is the one the engine records.
 */
import { t } from '../../i18n'
import type { Activity, AnalysisFile, RunDetail } from './ai-bridge'

export type StepState = 'done' | 'current' | 'pending'

export interface Step {
  /** Under `labiia.ai.results.steps`. */
  key: string
  state: StepState
}

/** The thematic analysis's phases, by the prefix of the files that write them. */
const ATR_PHASES: { key: string; prefixes: string[] }[] = [
  { key: 'f0', prefixes: ['saida/00-'] },
  { key: 'f1', prefixes: ['saida/01-'] },
  { key: 'f2', prefixes: ['saida/02-'] },
  { key: 'f3', prefixes: ['saida/03-'] },
  { key: 'f4', prefixes: ['saida/04-'] },
  { key: 'f5', prefixes: ['saida/05-'] },
  { key: 'f6', prefixes: ['saida/06-', 'saida/07-'] }
]

/** The content analysis's steps, in the engine's order. */
const AC_PHASES = ['anonymize', 'induce', 'pilot', 'review', 'classify', 'write'] as const

/** The quick thematic analysis's steps, in the engine's order
 *  (`src/helper/ai/atr-conduzida/rapida.ts`). */
const QUICK_PHASES = ['anonymize', 'quickCode', 'f3', 'quickReview', 'write'] as const

/** The steps of the grounded theory and of the discourse analysis, in the
 *  engine's order (`src/helper/ai/metodos/teoria.ts` and `discurso.ts`). */
const METHOD_PHASES = {
  tf: ['anonymize', 'tfFrame', 'tfWaves', 'tfFocus', 'tfCategories', 'tfIntegration', 'tfAudit', 'write'],
  ad: ['anonymize', 'adPrepare', 'adMap', 'adEpisodes', 'adMovements', 'adTheses', 'adAudit', 'write']
} as const

/** Marks the first step not done as current, unless the run finished. */
function withCurrent(done: boolean[], keys: string[], finished: boolean): Step[] {
  if (finished) return keys.map((key) => ({ key, state: 'done' }))
  const current = done.indexOf(false)
  return keys.map((key, i) => ({ key, state: done[i] ? 'done' : i === current ? 'current' : 'pending' }))
}

/** The thematic analysis's steps, from the files in its folder. */
export function atrSteps(files: readonly Pick<AnalysisFile, 'path'>[], o: { anonymize: boolean; detail?: RunDetail; finished: boolean }): Step[] {
  const paths = files.map((f) => f.path.replace(/\\/g, '/'))
  const has = (prefix: string): boolean => paths.some((p) => p.startsWith(prefix) && p.endsWith('.md'))
  const phases = ATR_PHASES.map((p) => p.prefixes.every(has))
  const keys = ATR_PHASES.map((p) => p.key)
  if (!o.anonymize) return withCurrent(phases, keys, o.finished)
  const anonDone =
    o.detail?.phase !== 'anonymize' && (paths.some((p) => p.startsWith('corpus-anonimizado/')) || phases.some(Boolean))
  return withCurrent([anonDone, ...phases], ['anonymize', ...keys], o.finished)
}

/** The content analysis's steps, from the step its engine records. */
export function acSteps(o: { phase?: string; mode?: string; anonymize: boolean; finished: boolean }): Step[] {
  const keys = AC_PHASES.filter(
    (k) => (k !== 'anonymize' || o.anonymize) && (o.mode === 'ai' || (k !== 'induce' && k !== 'pilot' && k !== 'review'))
  )
  return recorded(keys, o)
}

/** A quick thematic analysis has its own steps and its own name. */
export const isQuick = (run: { kind?: string | null; mode?: string }): boolean => run.kind === 'atr' && run.mode === 'rapida'

/** The quick thematic analysis's steps, from the step its engine records. */
export function quickSteps(o: { phase?: string; anonymize: boolean; finished: boolean }): Step[] {
  return recorded(QUICK_PHASES.filter((k) => k !== 'anonymize' || o.anonymize), o)
}

/** The steps of a grounded theory or a discourse analysis, from the step its engine records. */
export function methodSteps(kind: keyof typeof METHOD_PHASES, o: { phase?: string; anonymize: boolean; finished: boolean }): Step[] {
  return recorded(METHOD_PHASES[kind].filter((k) => k !== 'anonymize' || o.anonymize), o)
}

function recorded(keys: readonly string[], o: { phase?: string; finished: boolean }): Step[] {
  const at = o.phase ? keys.indexOf(o.phase) : -1
  if (o.finished) return keys.map((key) => ({ key, state: 'done' }))
  // An unknown step (a run from before the steps were recorded) marks none.
  if (at < 0) return keys.map((key) => ({ key, state: 'pending' }))
  return keys.map((key, i) => ({ key, state: i < at ? 'done' : i === at ? 'current' : 'pending' }))
}

/** What the run is doing, in a short sentence. */
export function activityText(a: Activity): string {
  let text: string
  switch (a.kind) {
    case 'read':
    case 'write':
    case 'append':
    case 'edit':
      text = a.file ? t(`labiia.ai.results.activity.${a.kind}`, { file: a.file }) : t(`labiia.ai.results.activity.${a.kind}Any`)
      break
    case 'audit':
      text = a.audit ? t('labiia.ai.results.activity.auditNamed', { name: a.audit }) : t('labiia.ai.results.activity.audit')
      break
    case 'block':
      text = a.block ? t('labiia.ai.results.activity.blockNamed', { block: a.block }) : t('labiia.ai.results.activity.block')
      break
    case 'blockClose':
      text =
        a.block && a.phase
          ? t('labiia.ai.results.activity.blockCloseNamed', { block: a.block, phase: a.phase })
          : t('labiia.ai.results.activity.blockClose')
      break
    case 'guided': {
      // A step this window has no name for (a newer helper) is still work going on.
      const key = `labiia.ai.results.activity.guided.${a.step}`
      const name = t(key, { phase: a.phase ?? '' })
      text = !a.step || name === key ? t('labiia.ai.results.activity.model') : name
      if (a.count && a.count.total > 1) text = t('labiia.ai.results.activity.guided.counted', { text, done: a.count.done, total: a.count.total })
      break
    }
    default:
      text = t(`labiia.ai.results.activity.${a.kind}`)
  }
  return a.sub ? t('labiia.ai.results.activity.bySub', { n: a.sub, text }) : text
}

/**
 * The lines of what the run is doing: one per conversation while evaluators
 * work in parallel (the main analyst first, named, at most 3), otherwise the
 * one activity there is.
 */
export function activityLines(detail: { activity?: Activity; activities?: Activity[] } | undefined): string[] {
  const list = detail?.activities?.slice(0, 3) ?? []
  if (list.length > 1) {
    return list.map((a) => (a.sub ? activityText(a) : t('labiia.ai.results.activity.byMain', { text: activityText(a) })))
  }
  return detail?.activity ? [activityText(detail.activity)] : []
}

/** A running time: hours and minutes, or minutes and seconds, or seconds. */
export function formatElapsed(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000))
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  if (h > 0) return t('labiia.ai.results.time.hm', { h, m: String(m).padStart(2, '0') })
  if (m > 0) return t('labiia.ai.results.time.ms', { m, s: String(s).padStart(2, '0') })
  return t('labiia.ai.results.time.s', { s })
}
