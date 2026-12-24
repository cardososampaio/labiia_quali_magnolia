import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mkdtempSync } from 'fs'
import { join } from 'path'
import { tmpdir } from 'os'
import type { LexicalRunRequest, LexicalRunResult } from '../../src/renderer/models/lexical-api'

// Topic models refuse a text with no counted word, which short spreadsheet
// rows often are: the run is done again without them, and only then.

const RES = join(__dirname, '..', '..', 'resources', 'lexical')
const cacheDir = mkdtempSync(join(tmpdir(), 'lda-rows-'))
const engine = vi.hoisted(() => ({ run: vi.fn() }))
vi.mock('../../src/helper/lexical/engine', () => ({
  runLexicalTest: engine.run,
  lexicalCacheDir: () => cacheDir,
  lexicalResourcesDir: () => RES
}))

const { runLexical, textsWithoutTerms } = await import('../../src/helper/lda-rows')

const row = (id: string, text: string) => ({ id, name: `Pesquisa · ${id}`, document: 'Pesquisa', text, variables: [] })
const units = [
  row('a', 'O posto de saúde do bairro atende mal.'),
  row('b', 'Não sei.'),
  row('c', 'A escola do bairro precisa de professores.'),
  row('d', 'O atendimento no posto e na escola piorou.')
]
const req = (testId: string): LexicalRunRequest =>
  ({ runId: 'r', testId: testId as LexicalRunRequest['testId'], language: 'pt', params: { min_freq: 2, max_features: 2000, use_lemmas: true }, units })
const refusal: LexicalRunResult = { ok: false, error: 'r-failed', detail: 'LDA_R_ERROR: topicmodels::LDA failed: Each row of the input matrix needs to contain at least one non-zero entry' }

describe('topics of short texts', () => {
  beforeEach(() => engine.run.mockReset())

  it('finds the texts in which no counted word appears', () => {
    expect([...textsWithoutTerms(req('lda'), RES, cacheDir)]).toEqual(['b'])
  })

  it('leaves a run that works exactly as it was', async () => {
    const done: LexicalRunResult = { ok: true, files: [], summary: { topics: 6 } }
    engine.run.mockResolvedValue(done)
    expect(await runLexical(req('lda'), () => {})).toBe(done)
    expect(engine.run).toHaveBeenCalledTimes(1)
  })

  it('runs again without those texts and says how many were left out', async () => {
    engine.run.mockResolvedValueOnce(refusal).mockResolvedValueOnce({ ok: true, files: [], summary: { topics: 2 } })
    const result = await runLexical(req('lda'), () => {})
    expect(engine.run.mock.calls[1][0].units.map((u: { id: string }) => u.id)).toEqual(['a', 'c', 'd'])
    expect(result.summary).toEqual({ topics: 2, textsWithoutTerms: 1 })
  })

  it('does not run again for another failure or another test', async () => {
    engine.run.mockResolvedValue({ ok: false, error: 'r-failed', detail: 'no package called topicmodels' })
    await runLexical(req('lda'), () => {})
    engine.run.mockResolvedValue(refusal)
    await runLexical(req('chd'), () => {})
    expect(engine.run).toHaveBeenCalledTimes(2)
  })
})
