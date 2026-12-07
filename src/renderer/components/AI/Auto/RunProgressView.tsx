/**
 * Where an AI analysis is: the steps of its method (done, current, still to
 * come), what it is doing now and how long ago it last did something, the
 * counts whose total is known, its calls and its running time.
 *
 * It shows for every status except an analysis with no state here, so a
 * paused, stopped or finished run still says where it stopped and how long
 * it ran. There is no overall percentage and no time left: the model decides
 * how much work each step takes, so either would be a guess.
 */
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { AnalysisFile, Count } from '../../../labiia/ai/ai-bridge'
import type { AiRun } from '../../../labiia/ai/ai-runs-store'
import { acSteps, activityLines, atrSteps, formatElapsed, type Step } from '../../../labiia/ai/run-steps'

/** Re-renders every second while `on`, so the times move. */
function useClock(on: boolean): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!on) return
    setNow(Date.now())
    const id = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(id)
  }, [on])
  return now
}

function CountLine({ label, count }: { label: string; count: Count }) {
  return (
    <div className="labiia-ai-count">
      <span>{label}</span>
      <progress max={Math.max(count.total, 1)} value={Math.min(count.done, count.total)} aria-label={label} />
    </div>
  )
}

export function RunProgressView({ run, files }: { run: AiRun; files: AnalysisFile[] | null }) {
  const { t } = useTranslation()
  const running = run.view === 'running'
  const now = useClock(running)
  const detail = run.detail
  const finished = run.status === 'done'
  const activities = activityLines(detail)

  let steps: Step[] = []
  if (run.kind === 'atr' && (files || detail)) steps = atrSteps(files ?? [], { anonymize: run.anonymize, ...(detail ? { detail } : {}), finished })
  else if (run.kind === 'ac' && (detail?.phase || finished))
    steps = acSteps({ ...(detail?.phase ? { phase: detail.phase } : {}), ...(run.mode ? { mode: run.mode } : {}), anonymize: run.anonymize, finished })

  const elapsed = detail ? detail.activeMs + (running && run.lastActivityAt ? Math.max(0, now - run.lastActivityAt) : 0) : null
  const stepLabel = (s: Step): string => {
    const name = t(`labiia.ai.results.steps.${s.key}`)
    if (s.state === 'done') return t('labiia.ai.results.stepDone', { name })
    if (s.state === 'current') return t(running ? 'labiia.ai.results.stepCurrent' : 'labiia.ai.results.stepStopped', { name })
    return name
  }

  return (
    <div className="labiia-ai-progress" data-testid="ai-progress">
      {steps.length > 0 && (
        <ol className="labiia-ai-steps" aria-label={t('labiia.ai.results.stepsTitle')}>
          {steps.map((s) => (
            <li key={s.key} data-state={s.state} aria-current={s.state === 'current' ? 'step' : undefined} title={stepLabel(s)}>
              <span className="labiia-ai-step-mark" aria-hidden="true">
                {s.state === 'done' ? '✓' : s.state === 'current' ? '●' : '○'}
              </span>
              <span className="labiia-ai-step-name">{t(`labiia.ai.results.steps.${s.key}`)}</span>
            </li>
          ))}
        </ol>
      )}
      {running && activities.length === 1 && <div className="labiia-ai-activity" data-testid="ai-activity">{activities[0]}</div>}
      {running && activities.length > 1 && (
        <ul className="labiia-ai-activity labiia-ai-activity-list" data-testid="ai-activity" aria-label={t('labiia.ai.results.activity.listTitle')}>
          {activities.map((line, i) => (
            <li key={i}>{line}</li>
          ))}
        </ul>
      )}
      {running && run.lastActivityAt !== undefined && (
        <div className="labiia-ai-muted">{t('labiia.ai.results.lastActivity', { ago: formatElapsed(now - run.lastActivityAt) })}</div>
      )}
      {detail?.anon && detail.phase === 'anonymize' && (
        <CountLine label={t('labiia.ai.results.counts.anon', { done: detail.anon.done, total: detail.anon.total })} count={detail.anon} />
      )}
      {detail?.read && <CountLine label={t('labiia.ai.results.counts.read', { done: detail.read.done, total: detail.read.total })} count={detail.read} />}
      {detail?.quotes && (
        <CountLine label={t('labiia.ai.results.counts.quotes', { done: detail.quotes.done, total: detail.quotes.total })} count={detail.quotes} />
      )}
      {detail?.units && <CountLine label={t('labiia.ai.results.counts.units', { done: detail.units.done, total: detail.units.total })} count={detail.units} />}
      <div>{t('labiia.ai.results.calls', { count: run.calls })}</div>
      {elapsed !== null && elapsed > 0 && (
        <div>{t(running ? 'labiia.ai.results.elapsed' : finished ? 'labiia.ai.results.duration' : 'labiia.ai.results.timeSoFar', { time: formatElapsed(elapsed) })}</div>
      )}
    </div>
  )
}
