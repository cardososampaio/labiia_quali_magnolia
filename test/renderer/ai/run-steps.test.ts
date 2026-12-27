import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { t } from '../../../src/renderer/i18n'
import { acSteps, activityLines, activityText, atrSteps, formatElapsed, isQuick, methodSteps, quickSteps } from '../../../src/renderer/labiia/ai/run-steps'

// The AI Results screen shows where a long analysis is without a made-up
// percentage: the method's steps, what the run is doing and its running time.

const paths = (...p: string[]) => p.map((path) => ({ path }))
const states = (steps: { key: string; state: string }[]) => steps.map((s) => `${s.key}:${s.state}`)

describe('thematic analysis steps', () => {
  it('a step is written when its file is in saida/; the first without one is the current step', () => {
    const steps = atrSteps(paths('saida/00-constituicao-analitica.md', 'saida/01-familiarizacao.md', 'leitura.jsonl'), { anonymize: false, finished: false })
    expect(states(steps)).toEqual(['f0:done', 'f1:done', 'f2:current', 'f3:pending', 'f4:pending', 'f5:pending', 'f6:pending'])
  })

  it('files the model names freely (a gate file, a note) do not move the steps', () => {
    const steps = atrSteps(paths('saida/portao-F0.md', 'saida/notas.md', 'auditoria-F1.json'), { anonymize: false, finished: false })
    expect(steps[0]).toEqual({ key: 'f0', state: 'current' })
  })

  it('the report needs both the final report and the audit dossier', () => {
    const before = paths('00', '01', '02', '03', '04', '05').map((n, i) => ({ path: `saida/${n.path}-x.md`, i }))
    const one = atrSteps([...before, { path: 'saida/06-relatorio-final.md' }], { anonymize: false, finished: false })
    expect(one.at(-1)).toEqual({ key: 'f6', state: 'current' })
    const both = atrSteps([...before, { path: 'saida/06-relatorio-final.md' }, { path: 'saida/07-dossie-de-auditoria.md' }], { anonymize: false, finished: false })
    expect(both.every((s) => s.state === 'done')).toBe(true)
  })

  it('with anonymisation on, it comes first and is current while the run anonymises', () => {
    const during = atrSteps([], { anonymize: true, detail: { phase: 'anonymize', activeMs: 0 }, finished: false })
    expect(states(during).slice(0, 2)).toEqual(['anonymize:current', 'f0:pending'])
    const after = atrSteps(paths('corpus-anonimizado/d1.txt'), { anonymize: true, detail: { activeMs: 0 }, finished: false })
    expect(states(after).slice(0, 2)).toEqual(['anonymize:done', 'f0:current'])
  })

  it('a finished run has every step done', () => {
    expect(atrSteps([], { anonymize: true, finished: true }).every((s) => s.state === 'done')).toBe(true)
  })
})

describe('quick thematic analysis steps', () => {
  it('follow the step the engine records, with anonymisation first when it is on', () => {
    expect(states(quickSteps({ phase: 'f3', anonymize: true, finished: false }))).toEqual(['anonymize:done', 'quickCode:done', 'f3:current', 'quickReview:pending', 'write:pending'])
    expect(states(quickSteps({ anonymize: false, finished: true }))).toEqual(['quickCode:done', 'f3:done', 'quickReview:done', 'write:done'])
  })

  it('only a thematic analysis of quick depth is one', () => {
    expect(isQuick({ kind: 'atr', mode: 'rapida' })).toBe(true)
    expect(isQuick({ kind: 'atr', mode: 'essencial' })).toBe(false)
    expect(isQuick({ kind: 'ac', mode: 'ai' })).toBe(false)
  })
})

describe('grounded theory and discourse analysis steps', () => {
  it('follow the step the engine records, with anonymisation first only when it is on', () => {
    expect(states(methodSteps('tf', { phase: 'tfFocus', anonymize: true, finished: false }))).toEqual([
      'anonymize:done', 'tfFrame:done', 'tfWaves:done', 'tfFocus:current', 'tfCategories:pending', 'tfIntegration:pending', 'tfAudit:pending', 'write:pending'
    ])
    expect(states(methodSteps('ad', { phase: 'adPrepare', anonymize: false, finished: false }))[0]).toBe('adPrepare:current')
    expect(methodSteps('ad', { anonymize: false, finished: true }).every((s) => s.state === 'done')).toBe(true)
  })

  it('are every step the engines record, in their order, and each has a name', () => {
    for (const [kind, file] of [['tf', 'teoria'], ['ad', 'discurso']] as const) {
      const recorded = [...readFileSync(`src/helper/ai/metodos/${file}.ts`, 'utf8').matchAll(/cx\.etapa = '(\w+)'/g)].map((m) => m[1])
      expect(methodSteps(kind, { anonymize: false, finished: false }).map((s) => s.key)).toEqual(recorded)
      for (const step of recorded) expect(t(`labiia.ai.results.steps.${step}`)).not.toMatch(/labiia\./)
    }
  })
})

describe('content analysis steps', () => {
  it('AI mode builds, pilots and reviews its categories before classifying', () => {
    expect(states(acSteps({ phase: 'pilot', mode: 'ai', anonymize: true, finished: false }))).toEqual([
      'anonymize:done',
      'induce:done',
      'pilot:current',
      'review:pending',
      'classify:pending',
      'write:pending'
    ])
  })

  it("the project's codebook mode goes straight to the classification", () => {
    expect(states(acSteps({ phase: 'classify', mode: 'project', anonymize: false, finished: false }))).toEqual(['classify:current', 'write:pending'])
  })

  it('an unknown step marks none as current', () => {
    expect(acSteps({ mode: 'project', anonymize: false, finished: false }).every((s) => s.state === 'pending')).toBe(true)
  })
})

describe('activity and time', () => {
  it('names every step of the analysis led by the program, with what is done of it', () => {
    const passos = readFileSync('src/helper/ai/progress-detail.ts', 'utf8').match(/export type GuidedStep =([\s\S]*?)\r?\n\r?\n/)![1]!.match(/'(\w+)'/g)!.map((x) => x.slice(1, -1))
    expect(passos.length).toBeGreaterThan(15)
    for (const step of passos) expect(activityText({ kind: 'guided', step, phase: 'F2' }), step).not.toMatch(/labiia\.|\{\{/)
    expect(activityText({ kind: 'guided', step: 'gate', phase: 'F3' })).toContain('F3')
    expect(activityText({ kind: 'guided', step: 'code', count: { done: 2, total: 7 } })).toMatch(/2 .*7/)
    expect(activityText({ kind: 'guided', step: 'passo-novo' })).toBe(t('labiia.ai.results.activity.model'))
  })

  it('says what the run is doing, and which independent reader does it', () => {
    expect(activityText({ kind: 'model' })).toBe(t('labiia.ai.results.activity.model'))
    expect(activityText({ kind: 'write', file: 'saida/02-codificacao-reflexiva.md' })).toBe(
      t('labiia.ai.results.activity.write', { file: 'saida/02-codificacao-reflexiva.md' })
    )
    expect(activityText({ kind: 'audit', audit: 'integridade' })).toBe(t('labiia.ai.results.activity.auditNamed', { name: 'integridade' }))
    expect(activityText({ kind: 'read', sub: 2 })).toBe(t('labiia.ai.results.activity.bySub', { n: 2, text: t('labiia.ai.results.activity.readAny') }))
  })

  it('with evaluators in parallel, one line per conversation, the main analyst named first, at most three', () => {
    const main = { kind: 'write' as const, file: 'saida/02-codigos.md' }
    const lines = activityLines({
      activity: main,
      activities: [main, { kind: 'block' as const, block: 'B04', sub: 3 }, { kind: 'model' as const, sub: 4 }, { kind: 'model' as const, sub: 5 }]
    })
    expect(lines).toEqual([
      t('labiia.ai.results.activity.byMain', { text: activityText(main) }),
      activityText({ kind: 'block', block: 'B04', sub: 3 }),
      activityText({ kind: 'model', sub: 4 })
    ])
    // One conversation: the one activity, as before.
    expect(activityLines({ activity: main })).toEqual([activityText(main)])
    expect(activityLines(undefined)).toEqual([])
  })

  it('running time in hours and minutes, minutes and seconds, or seconds', () => {
    expect(formatElapsed(72 * 60_000)).toBe(t('labiia.ai.results.time.hm', { h: 1, m: '12' }))
    expect(formatElapsed(4 * 60_000 + 5_000)).toBe(t('labiia.ai.results.time.ms', { m: 4, s: '05' }))
    expect(formatElapsed(20_400)).toBe(t('labiia.ai.results.time.s', { s: 20 }))
    expect(formatElapsed(-5)).toBe(t('labiia.ai.results.time.s', { s: 0 }))
  })
})
