import { describe, it, expect } from 'vitest'
import { executeQuery } from '../../src/renderer/utils/query-engine'
import { sentenceSpans } from '../../src/renderer/utils/sentences'
import { codepointSlice, getContext } from '../../src/renderer/utils/unicode'
import { isWordBoundary, isWordEdge } from '../../src/renderer/utils/words'
import { validateCondition } from '../../src/renderer/utils/query-validate'
import { describeCondition } from '../../src/renderer/app/query-description'
import { matchFields } from '../../src/renderer/labiia/text-match'
import type { CodeCondition, TextSource } from '../../src/renderer/models/types'

type Text = Extract<CodeCondition, { type: 'text' }>

const source = (content: string, selections: TextSource['selections'] = []): TextSource =>
  ({ guid: 'doc', name: 'Doc', plainTextContent: content, selections }) as unknown as TextSource

const run = (content: string, cond: CodeCondition, selections: TextSource['selections'] = []) =>
  executeQuery({ documentFilter: {}, codeCondition: cond }, [source(content, selections)], {}, [], [])

const text = (searchText: string, extra: Partial<Text> = {}): Text => ({ type: 'text', searchText, ...extra })

// ── The exact-text search as it was before the other ways of searching ──

function previousMatches(content: string, cond: Text) {
  const next = (haystack: string, needle: string, from: number): number => {
    const startsInWord = !isWordBoundary(needle[0])
    const endsInWord = !isWordBoundary(needle[needle.length - 1])
    let pos = from
    while (true) {
      const idx = haystack.indexOf(needle, pos)
      if (idx === -1 || !cond.wholeWord) return idx
      if ((!startsInWord || isWordEdge(haystack, idx)) && (!endsInWord || isWordEdge(haystack, idx + needle.length))) return idx
      pos = idx + 1
    }
  }
  const fold = (ch: string) => (ch.toLowerCase() === 'ς' ? 'σ' : ch.toLowerCase())
  let folded = ''
  const startAt: number[] = []
  const endAt: number[] = []
  let i = 0
  for (const ch of content) {
    const f = fold(ch)
    folded += f
    for (let k = 0; k < f.length; k++) {
      startAt.push(i)
      endAt.push(k === 0 ? i : i + ch.length)
    }
    i += ch.length
  }
  endAt.push(i)
  const haystack = cond.caseSensitive ? content : folded
  const needle = cond.caseSensitive ? cond.searchText : Array.from(cond.searchText, fold).join('')
  let out: { start: number; end: number; matched: string; before: string; after: string }[] = []
  let pos = 0
  while (true) {
    const idx = next(haystack, needle, pos)
    if (idx === -1) break
    const s = cond.caseSensitive ? idx : startAt[idx]
    const e = cond.caseSensitive ? idx + needle.length : endAt[idx + needle.length]
    const start = Array.from(content.slice(0, s)).length
    const end = start + Array.from(content.slice(s, e)).length
    out.push({ start, end, matched: codepointSlice(content, start, end), ...getContext(content, start, end) })
    pos = idx + (needle.length || 1)
  }
  if (!cond.sentences || out.length === 0) return out
  const sentences = sentenceSpans(content)
  const widened: typeof out = []
  let a = 0
  for (const m of out) {
    while (a < sentences.length && sentences[a].end <= m.start) a++
    let b = a
    while (b + 1 < sentences.length && sentences[b + 1].start < m.end) b++
    const start = a < sentences.length ? Math.min(sentences[a].start, m.start) : m.start
    const end = Math.max(b < sentences.length ? sentences[b].end : m.end, m.end)
    const last = widened[widened.length - 1]
    if (last && start < last.end) {
      if (end > last.end) {
        last.end = end
        last.matched = codepointSlice(content, last.start, end)
        last.after = getContext(content, last.start, end).after
      }
      continue
    }
    widened.push({ start, end, matched: codepointSlice(content, start, end), ...getContext(content, start, end) })
  }
  return widened
}

describe('the exact-text search', () => {
  it('finds what it found before, on varied texts and options', () => {
    const pieces = ['a', 'A', 'ana', 'ação', ' ', ' ', '.', '! ', '\n', '😀', '𝔸', 'İ', 'ς', 'Σ', 'é', 'e\u0301', "d'água", ', ', '中文', 'x'.repeat(70)]
    let seed = 11
    const rnd = (n: number) => (seed = (seed * 16807) % 2147483647) % n
    for (let round = 0; round < 60; round++) {
      const content = Array.from({ length: 5 + rnd(150) }, () => pieces[rnd(pieces.length)]).join('')
      const needle = Array.from({ length: 1 + rnd(2) }, () => pieces[rnd(pieces.length)]).join('')
      for (const options of [{}, { caseSensitive: true }, { wholeWord: true }, { sentences: true }, { caseSensitive: true, wholeWord: true, sentences: true }]) {
        const cond = text(needle, options)
        const now = run(content, cond).map((r) => ({ start: r.startPosition, end: r.endPosition, matched: r.matchedText, before: r.contextBefore, after: r.contextAfter }))
        expect(now).toEqual(previousMatches(content, cond))
      }
    }
  })

  it('takes time in proportion to the text, not to its square', () => {
    const content = 'escola 😀 pública. '.repeat(20_000)
    const start = performance.now()
    expect(run(content, text('escola'))).toHaveLength(20_000)
    expect(run(content, text('escola', { sentences: true }))).toHaveLength(20_000)
    expect(performance.now() - start).toBeLessThan(8000)
  })
})

describe('the other ways of searching in a query', () => {
  it('reports what was searched and the form found', () => {
    const results = run('Escolas e escola', text('escol*', { mode: 'wildcard' }))
    expect(results.map((r) => [r.matchedPattern, r.matchedForm, r.matchedText])).toEqual([
      ['escol*', 'Escolas', 'Escolas'],
      ['escol*', 'escola', 'escola']
    ])
    const [sentence] = run('Nós fizemos tudo. Nada.', text('fazer', { mode: 'lemma', forms: ['fizemos'], sentences: true }))
    expect([sentence.matchedText, sentence.matchedForm]).toEqual(['Nós fizemos tudo.', 'fizemos'])
  })

  it('searches survey answers', () => {
    const survey = {
      guid: 's', name: 'S', sourceType: 'survey', selections: [],
      formatData: { survey: { questions: [{ id: 'q', type: 'open-ended' }], respondents: [{ id: 'r', answers: { q: 'As escolas' } }] } }
    } as unknown as TextSource
    const [r] = executeQuery({ documentFilter: {}, codeCondition: text('escol*', { mode: 'wildcard' }) }, [survey], {}, [], [])
    expect([r.matchedText, r.surveyCell]).toEqual(['escolas', { respondentId: 'r', questionId: 'q' }])
  })

  it('keeps running the rest of a query when one expression is invalid', () => {
    const cond: CodeCondition = { type: 'or', conditions: [text('(', { mode: 'regex' }), text('escola')] }
    expect(run('a escola', cond).map((r) => r.matchedText)).toEqual(['escola'])
    expect(validateCondition(cond)).toBeTruthy()
    expect(validateCondition(text('esc.la', { mode: 'regex' }))).toBeNull()
  })

  it('works as an operand beside coded passages', () => {
    const selections = [{ guid: 'p', startPosition: 0, endPosition: 17, codings: [{ guid: 'c', codeGuid: 'code' }] }] as unknown as TextSource['selections']
    const content = 'As escolas daqui. Outra escola.'
    const code: CodeCondition = { type: 'code', codeGuid: 'code' }
    const word = text('escol*', { mode: 'wildcard' })
    expect(run(content, { type: 'inside', condition1: word, condition2: code }, selections).map((r) => r.matchedText)).toEqual(['escolas'])
    expect(run(content, { type: 'sameSentence', condition1: word, condition2: code }, selections).map((r) => r.matchedText)).toEqual(['As escolas daqui.'])
    expect(run(content, { type: 'and', conditions: [code, word] }, selections)).toHaveLength(1)
    // A passage merely containing the word isn't an occurrence of it.
    expect(run(content, { type: 'overlap', condition1: code, condition2: word }, selections).map((r) => r.matchedText)).toEqual(['escolas'])
  })

  it('saves an exact-text search as it always was', () => {
    expect(matchFields({ mode: 'literal', foldAccents: false, language: 'pt', forms: ['a'] })).toEqual({})
    expect(matchFields({ mode: 'wildcard', language: 'pt', forms: ['a'] })).toEqual({ mode: 'wildcard' })
    expect(matchFields({ mode: 'lemma', language: 'es', forms: ['a'], foldAccents: true })).toEqual({ mode: 'lemma', language: 'es', forms: ['a'], foldAccents: true })
  })

  it('names the way of searching', () => {
    const none = () => undefined
    expect(describeCondition(text('casa'), none)).toBe('"casa"')
    expect(describeCondition(text('cas?', { mode: 'wildcard' }), none)).toBe('"cas?" (wildcards)')
    expect(describeCondition(text('fazer', { mode: 'lemma', foldAccents: true }), none)).toBe('inflections of "fazer", ignoring accents')
  })
})
