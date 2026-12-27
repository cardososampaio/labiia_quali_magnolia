// @vitest-environment jsdom
import { describe, it, expect, beforeEach, vi } from 'vitest'
import type { Code, Memo, PlainTextSelection, Quote, TextSource } from '../../src/renderer/models/types'
import { useDocumentStore } from '../../src/renderer/stores/document-store'
import { useCodeStore } from '../../src/renderer/stores/code-store'
import { useMemoStore } from '../../src/renderer/stores/memo-store'
import { useQuoteStore } from '../../src/renderer/stores/quote-store'
import { useProjectStore } from '../../src/renderer/stores/project-store'
import { useAiStore } from '../../src/renderer/stores/ai-store'
import { startUndoAfresh, useUndoStore } from '../../src/renderer/stores/undo-store'
import { loadLabiiaState, useLabiiaState } from '../../src/renderer/labiia/state/store'
import { SYSTEM_ROOT_GUID } from '../../src/renderer/labiia/system-codes'
import { useAiRunState } from '../../src/renderer/labiia/ai/start-run'
import { codepointSlice } from '../../src/renderer/utils/unicode'
import {
  backToEditing, cancelEdit, concludeEdit, concludeThenSave, confirmConclude, isEditableText, setDraft, startEdit, useTextEdit
} from '../../src/renderer/labiia/text-edit/session'

// Concluding an edit of a document's text is one change: everything that
// points into the text goes with it, the person is told first what would be
// lost, and one Undo brings all of it back.

const messages: string[] = []
let answer = true
beforeEach(() => {
  messages.length = 0
  answer = true
  ;(window as unknown as { api: unknown }).api = {
    showMessage: vi.fn(async (m: string) => { messages.push(m) }),
    askConfirm: vi.fn(async () => answer)
  }
})

const P1 = 'Ana: a escola abre cedo.'
const P2 = 'Bia: o posto fica longe.'
const TEXT = `${P1}\n${P2}\nFim da conversa.`
const at = (text: string, words: string): [number, number] => {
  const i = [...text.slice(0, text.indexOf(words))].length
  return [i, i + [...words].length]
}
const sel = (guid: string, words: string, ...codeGuids: string[]): PlainTextSelection => {
  const [startPosition, endPosition] = at(TEXT, words)
  return { guid, name: words, startPosition, endPosition, codings: codeGuids.map((c) => ({ guid: `${guid}-${c}`, codeGuid: c })) } as PlainTextSelection
}
const code = (guid: string, name: string, children: Code[] = []): Code => ({ guid, name, isCodable: true, color: '#123456', children }) as Code
const codes = [
  code('ESCOLA', 'Escola'), code('SAUDE', 'Saúde'),
  code(SYSTEM_ROOT_GUID.cases, 'Casos', [code('BIA', 'Bia')]),
  code(SYSTEM_ROOT_GUID.records, 'Fichas', [code('TIPO', 'Serviço')])
]

const memo = (guid: string, words: string): Memo => {
  const [startPosition, endPosition] = at(TEXT, words)
  return { guid, type: 'content', title: guid, content: 'nota', sourceGuid: 'DOC', startPosition, endPosition, createdDateTime: '' }
}
const quote = (guid: string, words: string): Quote => {
  const [startPosition, endPosition] = at(TEXT, words)
  return { guid, sourceGuid: 'DOC', sourceName: 'Grupo', startPosition, endPosition, text: words, createdDateTime: '' }
}

beforeEach(() => {
  useTextEdit.setState({ editing: null, changed: false, review: null, concluding: false })
  useAiRunState.setState({ running: {} })
  useProjectStore.getState().loadProject({ name: 'P', origin: '', users: [] })
  useProjectStore.setState({ newerFormat: null, checkoutMarker: null })
  useDocumentStore.setState({
    sources: [{ guid: 'DOC', name: 'Grupo', sourceType: 'text', selections: [
      sel('S-ESCOLA', 'a escola abre cedo', 'ESCOLA'),
      sel('S-POSTO', 'o posto fica longe', 'SAUDE', 'BIA'),
      sel('S-EVID', 'posto', 'TIPO'),
      sel('S-FIM', 'conversa', 'ESCOLA')
    ] } as TextSource],
    sourceContents: { DOC: TEXT }, folders: [], sourceFolder: {}, viewedDocumentGuid: 'DOC'
  })
  useCodeStore.getState().setCodes(codes)
  useMemoStore.setState({ memos: [memo('M-POSTO', 'longe'), memo('M-FIM', 'Fim')] })
  useQuoteStore.setState({ quotes: [quote('Q', 'abre cedo')] })
  const [start, end] = at(TEXT, 'posto')
  const evidence = { sourceGuid: 'DOC', selectionGuid: 'S-EVID', start, end, text: 'posto' }
  loadLabiiaState({
    records: [{ guid: 'R', typeGuid: 'T', values: {}, evidence: [evidence], createdAt: '', origin: 'manual' }],
    links: [{ guid: 'L', typeGuid: 'LT', from: { kind: 'code', guid: 'ESCOLA' }, to: { kind: 'code', guid: 'SAUDE' }, evidence, createdAt: '' }]
  })
  const [ps, pe] = at(TEXT, 'conversa')
  useAiStore.getState().setProjectAi({ proposals: [{
    id: 'N', chatId: 'c', reason: '', status: 'pending', createdAt: '', model: 'm',
    change: { type: 'addCoding', sourceGuid: 'DOC', start: ps, end: pe, codeGuid: 'SAUDE', text: 'conversa' }
  }], refs: { documents: {}, codes: {}, newCodes: {}, passages: { P1: { sourceGuid: 'DOC', start: ps, end: pe } } } })
  const [ms, me] = at(TEXT, 'conversa')
  useProjectStore.setState({ savedAnalyses: [{ guid: 'MAP', toolType: 'relationship-map', name: 'Mapa', createdDateTime: '', config: {
    elements: [{ id: 'E', kind: 'quote', label: '', sourceGuid: 'DOC', startPosition: ms, endPosition: me, snippet: 'conversa', x: 0, y: 0, width: 1, height: 1 }],
    freeTexts: [], connections: [], pan: { x: 0, y: 0 }
  } as never }] })
  startUndoAfresh()
})

const doc = () => useDocumentStore.getState()
const content = () => doc().sourceContents.DOC
const covered = (guid: string): string | null => {
  const s = doc().sources[0].selections.find((x) => x.guid === guid)
  return s ? codepointSlice(content(), s.startPosition, s.endPosition) : null
}
const memoWords = (guid: string) => {
  const m = useMemoStore.getState().findMemo(guid)!
  return codepointSlice(content(), m.startPosition!, m.endPosition!)
}
const evidenceWords = () => {
  const e = useLabiiaState.getState().data.records[0].evidence[0]
  return e.start === undefined ? { lost: e.text } : codepointSlice(content(), e.start, e.end!)
}
const proposal = () => useAiStore.getState().proposals[0].change as { start: number; end: number; text: string }
const card = () => (useProjectStore.getState().savedAnalyses[0].config as unknown as { elements: { startPosition: number; endPosition: number }[] }).elements[0]
const edit = (text: string): void => {
  expect(startEdit('DOC')).toBe(true)
  setDraft(text)
}
/** Everything that points into the text, as words. */
const everything = () => ({
  text: content(),
  passages: ['S-ESCOLA', 'S-POSTO', 'S-EVID', 'S-FIM'].map(covered),
  memos: ['M-POSTO', 'M-FIM'].map(memoWords),
  quotes: useQuoteStore.getState().quotes.map((q) => [q.text, codepointSlice(content(), q.startPosition, q.endPosition)]),
  evidence: evidenceWords(),
  proposal: codepointSlice(content(), proposal().start, proposal().end),
  card: codepointSlice(content(), card().startPosition, card().endPosition)
})

describe('an edit that only moves what was marked', () => {
  it('is written at once, with everything on the same words', () => {
    const before = everything()
    edit('😀 Transcrição revisada.\n' + TEXT)
    concludeEdit()
    expect(useTextEdit.getState()).toMatchObject({ editing: null, review: null })
    expect(everything()).toEqual({ ...before, text: '😀 Transcrição revisada.\n' + TEXT })
    expect(useProjectStore.getState().isDirty).toBe(true)
  })

  it('records one operation in the history, with counts and never the text', () => {
    edit('Nota. ' + TEXT)
    concludeEdit()
    const events = useLabiiaState.getState().events
    expect(events).toHaveLength(1)
    expect(events[0]).toMatchObject({ scope: 'text-edit', action: 'edit', target: { guid: 'DOC', name: 'Grupo' }, counts: { charactersAdded: 6 } })
    expect(JSON.stringify(events)).not.toMatch(/escola abre|Nota/)
  })
})

describe('an edit that loses or changes what was marked', () => {
  const after = `${P1.replace('escola', 'creche')}\nFim da conversa.`

  it('shows what would happen and changes nothing until the person goes on', () => {
    edit(after)
    concludeEdit()
    const review = useTextEdit.getState().review!
    // The record's own mark is told as the record, not as one more coded passage.
    expect(review.plan.impact).toMatchObject({ lost: 1, altered: 1, cases: ['Bia'], records: 1, links: 1, memosLost: 1, quotesLost: 0 })
    expect(review.plan.impact.codes).toEqual(expect.arrayContaining([
      { name: 'Escola', lost: 0, altered: 1 }, { name: 'Saúde', lost: 1, altered: 0 }
    ]))
    expect(content()).toBe(TEXT)
    backToEditing()
    expect(useTextEdit.getState().editing).not.toBeNull()
    expect(content()).toBe(TEXT)
  })

  it('applies it on confirmation, keeping what is left', async () => {
    edit(after)
    concludeEdit()
    await confirmConclude('  o áudio dizia creche  ')
    expect(content()).toBe(after)
    expect(covered('S-ESCOLA')).toBe('a creche abre cedo')
    expect(covered('S-POSTO')).toBeNull()
    expect(covered('S-EVID')).toBeNull()
    expect(covered('S-FIM')).toBe('conversa')
    // Evidence whose words are gone keeps them, without a place.
    expect(evidenceWords()).toEqual({ lost: 'posto' })
    // A memo whose passage is gone stays, at the place.
    const m = useMemoStore.getState().findMemo('M-POSTO')!
    expect([m.content, m.endPosition! - m.startPosition!]).toEqual(['nota', 0])
    expect(codepointSlice(content(), proposal().start, proposal().end)).toBe('conversa')
    expect(codepointSlice(content(), card().startPosition, card().endPosition)).toBe('conversa')
    const passage = useAiStore.getState().refs.passages.P1
    expect(codepointSlice(content(), passage.start, passage.end)).toBe('conversa')
    expect(useLabiiaState.getState().events[0]).toMatchObject({ justification: 'o áudio dizia creche', counts: { passagesLost: 1, passagesAltered: 1, records: 1, cases: 1 } })
  })

  it('is taken back by one Undo and done again by one Redo', async () => {
    const before = everything()
    edit(after)
    concludeEdit()
    await confirmConclude('')
    const done = { text: content(), memo: useMemoStore.getState().memos.map((m) => [m.startPosition, m.endPosition]), proposal: { ...proposal() }, card: { ...card() } }
    expect(useUndoStore.getState().undoStack).toHaveLength(1)

    useUndoStore.getState().undo()
    expect(everything()).toEqual(before)
    expect(useUndoStore.getState().canUndo()).toBe(false)

    useUndoStore.getState().redo()
    expect({ text: content(), memo: useMemoStore.getState().memos.map((m) => [m.startPosition, m.endPosition]), proposal: proposal(), card: card() }).toEqual(done)
    expect(covered('S-ESCOLA')).toBe('a creche abre cedo')
    expect(useLabiiaState.getState().events.map((e) => e.origin)).toEqual(['edit', 'undo', 'redo'])
  })

  it('leaves alone on Undo what was changed by other means since', async () => {
    edit(after)
    concludeEdit()
    await confirmConclude('')
    // The memo's words are rewritten, another memo is moved, one is removed and one is written.
    useMemoStore.getState().updateMemo({ ...useMemoStore.getState().findMemo('M-POSTO')!, content: 'reescrita' })
    useMemoStore.getState().updateMemo({ ...useMemoStore.getState().findMemo('M-FIM')!, startPosition: 0, endPosition: 3 })
    const [s, e] = at(content(), 'conversa')
    useMemoStore.getState().addMemoFromDraft({ guid: 'M-NEW', type: 'content', title: 'novo', content: '', sourceGuid: 'DOC', startPosition: s, endPosition: e, createdDateTime: '' })

    useUndoStore.getState().undo()
    expect(content()).toBe(TEXT)
    expect(useMemoStore.getState().findMemo('M-POSTO')!.content).toBe('reescrita')
    expect(memoWords('M-POSTO')).toBe('longe')
    expect(useMemoStore.getState().findMemo('M-FIM')).toMatchObject({ startPosition: 0, endPosition: 3 })
    // Written after the edit, it follows the text back to the same words.
    expect(memoWords('M-NEW')).toBe('conversa')

    useMemoStore.getState().removeMemo('M-POSTO')
    useUndoStore.getState().redo()
    expect(useMemoStore.getState().findMemo('M-POSTO')).toBeUndefined()
    expect(memoWords('M-NEW')).toBe('conversa')
  })

  it('keeps an earlier step separate from the edit', async () => {
    useDocumentStore.getState().addCodingToSelection('DOC', 'S-FIM', 'SAUDE')
    edit(after)
    concludeEdit()
    await confirmConclude('')
    useUndoStore.getState().undo()
    expect(content()).toBe(TEXT)
    expect(doc().sources[0].selections.find((x) => x.guid === 'S-FIM')!.codings).toHaveLength(2)
  })
})

describe('when the text can’t be changed', () => {
  const refused = () => {
    expect(startEdit('DOC')).toBe(false)
    expect(useTextEdit.getState().editing).toBeNull()
  }

  it('refuses a project that is read only, or in use by someone else', () => {
    useProjectStore.setState({ newerFormat: 'labiia_quali 9' })
    refused()
    useProjectStore.setState({ newerFormat: null, checkoutMarker: { userName: 'Outra pessoa', timestamp: '' } as never })
    refused()
  })

  it('refuses while an AI analysis runs, at the start and at the end', () => {
    useAiRunState.setState({ running: { 'atr-1': [] } })
    refused()
    expect(messages).toHaveLength(1)
    useAiRunState.setState({ running: {} })
    edit('x ' + TEXT)
    useAiRunState.setState({ running: { 'atr-1': [] } })
    concludeEdit()
    expect(content()).toBe(TEXT)
    expect(useTextEdit.getState().editing).not.toBeNull()
  })

  it('refuses to write over a text changed by other means', () => {
    edit('x ' + TEXT)
    useDocumentStore.getState().updateSourceContent('DOC', TEXT + ' Mais.')
    concludeEdit()
    expect(content()).toBe(TEXT + ' Mais.')
    expect(messages).toHaveLength(1)
  })

  it('offers only documents of plain text and Markdown', () => {
    const source = doc().sources[0]
    expect(isEditableText(source, 'text')).toBe(true)
    expect(isEditableText({ ...source, sourceType: 'markdown' }, 'markdown')).toBe(true)
    expect(isEditableText({ ...source, sourceType: undefined }, undefined)).toBe(true)
    for (const type of ['pdf', 'audio', 'video', 'image', 'survey', 'note'] as const) {
      expect(isEditableText({ ...source, sourceType: type }, type)).toBe(false)
    }
    expect(isEditableText({ ...source, formatData: { pdfFilePath: 'x.pdf' } }, 'text')).toBe(false)
  })
})

describe('leaving the edit', () => {
  it('asks before discarding what was typed, and keeps editing when told no', async () => {
    edit('x ' + TEXT)
    answer = false
    expect(await cancelEdit()).toBe(false)
    expect(useTextEdit.getState().editing).not.toBeNull()
    answer = true
    expect(await cancelEdit()).toBe(true)
    expect(useTextEdit.getState().editing).toBeNull()
    expect(content()).toBe(TEXT)
    expect(useLabiiaState.getState().events).toEqual([])
  })

  it('asks nothing when nothing was typed', async () => {
    startEdit('DOC')
    answer = false
    expect(await cancelEdit()).toBe(true)
  })

  it('concludes, then saves, on Save with the document in view', async () => {
    const save = vi.fn()
    expect(concludeThenSave(save)).toBe(false)
    edit(TEXT.replace('conversa', 'entrevista'))
    expect(concludeThenSave(save)).toBe(true)
    expect(save).not.toHaveBeenCalled()
    await confirmConclude('')
    expect(save).toHaveBeenCalledTimes(1)
    expect(content()).toContain('entrevista')
  })
})

describe('line endings', () => {
  it('keeps a CRLF document as it was, and its passages in place', () => {
    const crlf = TEXT.replace(/\n/g, '\r\n')
    const [startPosition, endPosition] = at(crlf, 'conversa')
    useDocumentStore.setState((s) => ({
      sourceContents: { DOC: crlf },
      sources: [{ ...s.sources[0], selections: [{ guid: 'S', startPosition, endPosition, codings: [{ guid: 'c', codeGuid: 'ESCOLA' }] } as PlainTextSelection] }]
    }))
    useMemoStore.setState({ memos: [] })
    useQuoteStore.setState({ quotes: [] })
    edit(crlf.replace(/\r\n/g, '\n').replace('Ana:', 'Ana Maria:'))
    concludeEdit()
    expect(content()).toBe(crlf.replace('Ana:', 'Ana Maria:'))
    expect(covered('S')).toBe('conversa')
  })
})

describe('text edited as it is typed (notes and transcripts)', () => {
  it('carries the evidence of records and relations with its passage', () => {
    useDocumentStore.getState().applyTranscriptEdit('DOC', 'Antes. ' + TEXT)
    expect(evidenceWords()).toBe('posto')
    expect(useLabiiaState.getState().data.links[0].evidence!.start).toBe(at(content(), 'posto')[0])
    useDocumentStore.getState().applyTranscriptEdit('DOC', content().replace('posto', ''))
    expect(evidenceWords()).toEqual({ lost: 'posto' })
  })
})
