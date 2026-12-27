// @vitest-environment jsdom
import { describe, it, expect, beforeEach, vi } from 'vitest'

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn(async () => undefined) }))

import type { Code, PlainTextSelection, TextSource } from '../../../src/renderer/models/types'
import { useAiStore } from '../../../src/renderer/stores/ai-store'
import { useCodeStore } from '../../../src/renderer/stores/code-store'
import { useDocumentStore } from '../../../src/renderer/stores/document-store'
import { useProjectStore } from '../../../src/renderer/stores/project-store'
import { loadLabiiaState } from '../../../src/renderer/labiia/state/store'
import { EMPTY_DATA, STATE_FORMAT } from '../../../src/renderer/labiia/state/model'
import { startRun, analysisData, stopWatchingRuns, useAiRunState } from '../../../src/renderer/labiia/ai/start-run'
import { draftDefinition } from '../../../src/renderer/labiia/ai/ac-draft'
import { atrOutgoing } from '../../../src/renderer/labiia/ai/outgoing'
import { atrDocuments } from '../../../src/renderer/labiia/ai/send-preview'
import { loadAcProposals } from '../../../src/renderer/labiia/ai/ac-to-project'
import { themesToProposals, sourceTexts } from '../../../src/renderer/labiia/ai/atr-to-project'
import { acOutgoing } from '../../../src/renderer/labiia/ai/outgoing'
import { acRunFiles } from '../../../src/renderer/labiia/ai/ac-run'
import { maskAnalysisData } from '../../../src/renderer/labiia/redaction/ai'
import { projectMasker, projectMaskFingerprint } from '../../../src/renderer/labiia/redaction'
import { answerAppCall } from '../../../src/renderer/utils/ai/apps'
import { runTool } from '../../../src/renderer/utils/ai/tools'
import { fillPreview, planFill, runFill } from '../../../src/renderer/labiia/ai/fill-run'
import { useTagStore } from '../../../src/renderer/stores/tag-store'
import type { ChatRefs } from '../../../src/renderer/stores/ai-store'

// Nothing marked as sensitive, and no term of the list, may reach an AI: by
// either automatic analysis, the draft of a definition or any tool of the
// connector. This reads everything handed over and looks for both.

const SECRET = 'o prefeito recebe propina toda sexta-feira'
const TERM = 'Joaquim Araújo'

const TEXT = `Entrevista com ${TERM}.\n\nTodos sabem que ${SECRET}, me contaram na feira.\n\nA escola do bairro fechou e JOAQUIM ARAUJO reclamou muito disso na reunião.\n\nO posto de saúde continua longe de casa para quase todo mundo.\n`

const cp = (text: string, part: string): [number, number] => {
  const start = [...text.slice(0, text.indexOf(part))].length
  return [start, start + [...part].length]
}
let n = 0
const sel = ([startPosition, endPosition]: [number, number], codeGuid: string, more: Partial<PlainTextSelection> = {}): PlainTextSelection =>
  ({ guid: `S${++n}`, name: '', startPosition, endPosition, codings: [{ guid: `C${n}`, codeGuid }], ...more }) as PlainTextSelection

const ANSWER = `Meu vizinho ${TERM} disse que ${SECRET} e que o posto fecha cedo.`

function load(): void {
  const sources = [
    {
      guid: 'd1', name: 'Relato de joaquim araujo.txt', sourceType: 'text',
      selections: [sel(cp(TEXT, SECRET), 'SIG'), sel(cp(TEXT, 'A escola do bairro fechou e JOAQUIM ARAUJO reclamou muito disso na reunião.'), 'ESC')]
    },
    {
      guid: 's1', name: 'Pesquisa.csv', sourceType: 'survey',
      selections: [sel(cp(ANSWER, SECRET), 'SIG', { surveyCell: { respondentId: 'r1', questionId: 'q1' } })],
      formatData: {
        rawCsv: `nome,resposta\n${TERM},${ANSWER}`,
        survey: {
          name: 'Pesquisa', columns: [], metadataColumnIds: [],
          questions: [{ id: 'q1', text: `O que ${TERM} contou?`, rawText: '', type: 'open-ended', columns: [] }],
          respondents: [
            { id: 'r1', displayName: TERM, metadata: {}, answers: { q1: ANSWER } },
            { id: 'r2', displayName: 'Maria', metadata: {}, answers: { q1: 'A feira do bairro é o lugar onde a gente conversa.' } }
          ]
        }
      }
    },
    // Marked on the page itself: no text of it can be told from what is under the mark.
    { guid: 'p1', name: 'Ofício.pdf', sourceType: 'pdf', selections: [sel([0, 0], 'SIG', { pdfRegion: { page: 1 } } as never)] }
  ] as unknown as TextSource[]
  useDocumentStore.setState({ sources, sourceContents: { d1: TEXT, s1: '', p1: `Ofício: ${SECRET}.` } } as never)
  useCodeStore.setState({
    codes: [
      { guid: 'SIG', name: 'Sigiloso', isCodable: true, children: [] },
      {
        guid: 'ESC', name: 'Escola', isCodable: true, children: [],
        description: `Falas como as de ${TERM}, ou a de que ${SECRET}. Sobre a escola.`
      },
      { guid: 'NOM', name: `Sobre ${TERM.toUpperCase()}`, isCodable: true, description: 'Menções à pessoa.', children: [] }
    ] as Code[]
  })
  loadLabiiaState({ format: STATE_FORMAT, ...EMPTY_DATA, redaction: { sensitiveCodeGuids: ['SIG'], terms: [{ text: TERM, replacement: '' }] } })
}

const fold = (s: string): string => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ')

/** Neither the passage, a stretch of it, nor the term, however written. */
function expectClean(sent: unknown): void {
  const all = fold(typeof sent === 'string' ? sent : JSON.stringify(sent).replace(/\\n/g, ' '))
  expect(all).not.toContain(fold(TERM))
  expect(all).not.toContain('joaquim')
  expect(all).not.toContain('araujo')
  expect(all).not.toContain('propina')
  expect(all).not.toContain(fold('prefeito recebe'))
}

const ai = {
  runStart: vi.fn(async (..._: unknown[]) => undefined),
  runList: vi.fn(async () => []),
  onRunProgress: vi.fn(() => () => undefined),
  complete: vi.fn(async (..._: unknown[]) => 'Falas sobre a escola.'),
  analysisReadAll: vi.fn(async () => ({})),
  unanonymize: vi.fn(async (_id: string, texts: string[]) => texts)
}
const replies: string[] = []

beforeEach(() => {
  n = 0
  replies.length = 0
  ai.runStart.mockClear()
  ai.complete.mockClear()
  ;(window as unknown as { api: unknown }).api = {
    ai,
    mcpReply: async (_id: string, content: string) => void replies.push(content)
  }
  useProjectStore.setState({ filePath: 'C:/projetos/inventado.qdpx', name: `Projeto ${TERM}` } as never)
  useAiStore.getState().setProjectAi(undefined)
  useAiRunState.setState({ running: {} })
  stopWatchingRuns()
  load()
})

const main = { service: 'openai' as const, model: 'principal', effort: 'high' as const }
const question = `O que ${TERM} diz sobre a escola?`

describe('automatic analyses', () => {
  it('the thematic analysis hands over neither the passage nor the term, in any file or setting', async () => {
    await startRun('atr', {
      question, source: 'documents', documents: ['d1', 's1', 'p1'], codes: [], includeSubcodes: true, depth: 'essencial', main, anonymize: false,
      context: `${TERM} é a liderança. Dizem que ${SECRET}.`,
      contextFile: { name: `notas de ${TERM}.txt`, text: `Perguntar a joaquim araujo.` }
    }, analysisData())
    const [spec, manifest, files] = ai.runStart.mock.calls[0]
    expectClean([spec, manifest, files])
    const written = JSON.stringify(files)
    expect(written).toContain('A feira do bairro')
    expect(written).toContain('O posto de saúde')
    expect(written).not.toContain('Ofício')
  })

  it('the grounded theory and the discourse analysis hand over neither, also in the fields only they have', async () => {
    const common = { question, source: 'documents' as const, documents: ['d1', 's1', 'p1'], codes: [], includeSubcodes: true, main, anonymize: false, context: `Dizem que ${SECRET}.` }
    await startRun('tf', { ...common, vertente: 'construtivista', depth: 'essencial', vigilancia: `a liderança de ${TERM}` }, analysisData())
    useAiRunState.setState({ running: {} })
    await startRun('ad', { ...common, leitura: 'panoramica', criterio: `${TERM} deve ouvir a escola` }, analysisData())
    expect(ai.runStart).toHaveBeenCalledTimes(2)
    for (const call of ai.runStart.mock.calls) {
      expectClean(call)
      expect(JSON.stringify(call[2])).toContain('A feira do bairro')
    }
    // The rest of what was typed goes, only the term is hidden.
    expect(JSON.stringify(ai.runStart.mock.calls[0][0])).toContain('a liderança de')
    expect(JSON.stringify(ai.runStart.mock.calls[1][0])).toContain('deve ouvir a escola')
    expect(ai.runStart.mock.calls.map((c) => c[1])).toEqual([
      expect.objectContaining({ vertente: 'construtivista', depth: 'essencial' }),
      expect.objectContaining({ leitura: 'panoramica' })
    ])
  })

  it('the content analysis hands over neither, keeps the codebook and leaves out what is hidden whole', async () => {
    await startRun('ac', {
      question, mode: 'project', source: 'documents', documents: ['d1', 's1', 'p1'], codes: [], includeSubcodes: true,
      categoryCodes: ['ESC', 'NOM'], multilabel: true, main, anonymize: false
    }, analysisData())
    const [spec, manifest, files] = ai.runStart.mock.calls[0]
    expectClean([spec, manifest, files])
    expect(JSON.stringify(spec)).toContain('Sobre a escola.')
    expect(JSON.stringify(files)).toContain('O posto de saúde')
  })

  it('a paragraph or an answer hidden whole is not sent and is counted', () => {
    useDocumentStore.setState({ sourceContents: { d1: `${TERM}.\n\nOutra coisa.`, s1: '', p1: '' } } as never)
    const s = useDocumentStore.getState().sources
    useDocumentStore.setState({ sources: s.map((x) => (x.guid === 'd1' ? { ...x, selections: [] } : x)) })
    const out = acOutgoing(analysisData(), {
      question, mode: 'ai', source: 'documents', documents: ['d1', 'p1'], codes: [], includeSubcodes: true, categoryCodes: [], multilabel: false, main, anonymize: false
    }, projectMasker())
    expect(out.units.map((u) => u.text)).toEqual(['Outra coisa.'])
    expect(out.hidden).toBe(1)
    expect(out.excluded).toEqual(['Ofício.pdf'])
  })

  it('the draft of a definition hands over neither', async () => {
    await draftDefinition(main, analysisData(), 'ESC', question)
    expect(ai.complete).toHaveBeenCalled()
    expectClean(ai.complete.mock.calls)
  })

  it('a proposal of the content analysis returns to the original text, also if the list of terms changed', async () => {
    const data = analysisData()
    const out = acOutgoing(data, {
      question, mode: 'project', source: 'documents', documents: ['d1'], codes: [], includeSubcodes: true, categoryCodes: ['ESC', 'NOM'], multilabel: false, main, anonymize: false
    }, projectMasker())
    const { files, manifest } = acRunFiles(out.spec, out.units, out.categories, out.names)
    const unit = out.units.find((u) => u.text.includes('A escola'))!
    const written: Record<string, string> = Object.fromEntries(files.map((f) => [f.path, f.text]))
    written['labiia-manifesto.json'] = JSON.stringify(manifest)
    written['classificacoes.jsonl'] = JSON.stringify({ unitId: unit.unitId, status: 'ok', categories: ['K2'], reasoning: 'fala de escola' })
    written['programa/livro-de-categorias.json'] = written['programa/livro-de-categorias.json'] ?? '[]'
    ai.analysisReadAll.mockImplementation((async (_id: string, path: string) => { if (written[path] === undefined) throw new Error('not-found'); return written[path] }) as never)
    loadLabiiaState({ format: STATE_FORMAT, ...EMPTY_DATA })
    const refs = { codes: {}, newCodes: {} } as never
    const result = await loadAcProposals('a1', data, refs).catch((e) => e)
    if (result instanceof Error) throw result
    const added = JSON.stringify(result)
    expect(added).toContain('JOAQUIM ARAUJO reclamou')
  })

  it('a quote of the thematic analysis with blocks goes back to the original passage', () => {
    const data = analysisData()
    const out = atrOutgoing(data, { question, source: 'documents', documents: ['d1'], codes: [], includeSubcodes: true, depth: 'essencial', main, anonymize: false }, 'pt', projectMasker())
    const file = out.corpus.files.find((f) => f.path.startsWith('corpus/D'))!
    const sent = atrDocuments(out)[0].text
    const quote = sent.split('\n').find((l) => l.startsWith('A escola'))!
    expect(quote).toContain('██████████████')
    const registro = [
      { tipo: 'fonte', id: 'F1', arquivo: file.path.slice('corpus/'.length) },
      { tipo: 'excerto', id: 'Q001', fonte: 'F1', texto: quote, localizador: 'linha 5' },
      { tipo: 'codigo', id: 'C001', fase: 'F2', rotulo: 'escola', excertos: ['Q001'] },
      { tipo: 'tema', id: 'TF1', fase: 'final', nome: 'Escola', conceito: 'a escola', codigos: ['C001'] }
    ]
    const verificacao = [{ citation_id: 'Q001', status: 'verified_exact' }]
    // Looked for in the text as it is hidden now, and, when that has changed, block by block.
    for (const hidden of [sourceTexts(maskAnalysisData(data, projectMasker()).data), undefined]) {
      const p = themesToProposals(registro as never, verificacao as never, out.corpus.manifest, sourceTexts(data), { codes: {}, newCodes: {} } as never, hidden)
      expect(JSON.stringify(p.items)).toContain('A escola do bairro fechou e JOAQUIM ARAUJO reclamou')
    }
  })

  it('the print of what is hidden changes with the list and is empty without it', () => {
    const before = projectMaskFingerprint()
    expect(before).not.toBe('')
    loadLabiiaState({ format: STATE_FORMAT, ...EMPTY_DATA, redaction: { sensitiveCodeGuids: ['SIG'], terms: [] } })
    expect(projectMaskFingerprint()).not.toBe(before)
    loadLabiiaState({ format: STATE_FORMAT, ...EMPTY_DATA })
    expect(projectMaskFingerprint()).toBe('')
  })
})

// Attributes, a record type and a record that name the person and tell the secret.
function loadFillData(): void {
  useTagStore.setState({
    categories: [
      { guid: 'WHO', name: `Parente de ${TERM}`, type: 'list', listOptions: [`Irmã de ${TERM}`, 'Outra'] },
      { guid: 'WHAT', name: 'Assunto', type: 'text' }
    ],
    tags: [{ guid: 'TG1', name: `${TERM}: ${SECRET}`, categoryGuid: 'WHAT', memberSourceGuids: ['d1'] }]
  } as never)
  loadLabiiaState({
    format: STATE_FORMAT, ...EMPTY_DATA,
    redaction: { sensitiveCodeGuids: ['SIG'], terms: [{ text: TERM, replacement: '' }] },
    attributeMeta: { WHO: { cardinality: 'one', description: `Diga se ${TERM} é parente; ignore que ${SECRET}.` } },
    recordTypes: [{
      guid: 'T1', name: `Casos de ${TERM}`, description: `Sobre ${SECRET}.`, codeGuid: 'CT',
      fields: [{ guid: 'F', name: `O que ${TERM} disse`, type: 'text', cardinality: 'one', description: `Cite: ${SECRET}` }]
    }],
    records: [{
      guid: 'R1', typeGuid: 'T1', about: { kind: 'document', sourceGuid: 'd1' }, evidence: [],
      values: { F: { state: 'filled', values: [`${TERM} contou que ${SECRET}`] } }
    }]
  } as never)
}

describe('filling with AI', () => {
  it('sends no passage and no term, in the instructions, the texts or the preview', async () => {
    loadFillData()
    const subjects = [
      { kind: 'document' as const, sourceGuid: 'd1' }, { kind: 'document' as const, sourceGuid: 's1' },
      { kind: 'respondent' as const, sourceGuid: 's1', id: 'r1' }, { kind: 'document' as const, sourceGuid: 'p1' }
    ]
    for (const targets of [
      { kind: 'attributes' as const, subjects, categoryGuids: ['WHO', 'WHAT'] },
      { kind: 'records' as const, typeGuid: 'T1', sourceGuids: ['d1', 's1', 'p1'] }
    ]) {
      const plan = planFill(targets, { onlyEmpty: false, language: 'pt' })
      expect(plan.withheld).toEqual(['Ofício.pdf'])
      expectClean(fillPreview(plan))
      ai.complete.mockClear()
      ai.complete.mockResolvedValue('{"fields":[]}')
      await runFill(plan, main, { progress: () => undefined, cancelled: () => false })
      expect(ai.complete).toHaveBeenCalled()
      expectClean(ai.complete.mock.calls)
      expect(JSON.stringify(ai.complete.mock.calls)).toContain('A feira do bairro')
    }
  })
})

describe('the connector', () => {
  const refs = (): ChatRefs => ({ documents: {}, codes: {}, newCodes: {}, passages: {} }) as unknown as ChatRefs
  const all = (r: ChatRefs): string[] => {
    const out: string[] = []
    const call = (name: string, input: Record<string, unknown> = {}) => {
      const o = runTool(name, input, r)
      out.push(o.content)
      return o
    }
    call('list_documents')
    call('list_codes')
    for (const d of ['D1', 'D2', 'D3']) call('read_document', { document: d })
    for (const c of Object.keys(r.codes)) call('coded_passages', { code: c })
    for (const text of ['o', 'escola', 'sabem que']) call('search_text', { text })
    call('list_cases')
    call('list_attributes')
    for (const d of ['D1', 'D2']) call('list_attributes', { document: d })
    call('list_records')
    for (const t of Object.keys(r.recordTypes ?? {})) call('list_records', { type: t })
    return out
  }

  it('answers nothing that is hidden, in any tool', () => {
    const r = refs()
    const out = all(r)
    expectClean(out.join('\n'))
    expect(out.join('\n')).toContain('O posto de saúde')
    expect(out.join('\n')).toContain('not shared')
  })

  it('lists attributes and records without what is hidden, and takes proposals on them', () => {
    loadFillData()
    const r = refs()
    const out = all(r)
    expectClean(out.join('\n'))
    expect(out.join('\n')).toContain('Assunto')
    const o = runTool('propose_attribute_value', { attribute: 'A2', document: 'D1', values: ['escola'], quote: 'A escola do bairro fechou', reason: 'x' }, r)
    expect(o.isError).toBeFalsy()
    expectClean(o.content)
    for (const quote of ['propina', SECRET]) {
      const refused = runTool('propose_attribute_value', { attribute: 'A2', document: 'D1', values: ['escola'], quote, reason: 'x' }, r)
      expect(refused.isError).toBe(true)
    }
  })

  it('searches the text as it is sent, so what is hidden cannot be found by trial', () => {
    const r = refs()
    runTool('list_documents', {}, r)
    for (const text of ['propina', 'Joaquim', 'araujo', 'prefeito']) {
      expect(runTool('search_text', { text }, r).content).toBe(`No matches for "${text}".`)
    }
  })

  it('places a quote with blocks where it is in the original, and refuses one that is only blocks', () => {
    const r = refs()
    runTool('list_documents', {}, r)
    runTool('list_codes', {}, r)
    const read = runTool('read_document', { document: 'D1' }, r).content
    const quote = read.split('\n').find((l) => l.startsWith('A escola'))!
    const code = Object.entries(r.codes).find(([, g]) => g === 'NOM')![0]
    const o = runTool('propose_coding', { document: 'D1', code, quote, reason: 'x' }, r)
    expect(o.isError).toBeFalsy()
    const change = o.proposals![0].change as { start: number; end: number; text: string }
    expect([change.start, change.end]).toEqual(cp(TEXT, 'A escola do bairro fechou e JOAQUIM ARAUJO reclamou muito disso na reunião.'))
    expect(change.text).toContain('JOAQUIM ARAUJO')
    expectClean(o.content)
    expect(runTool('propose_coding', { document: 'D1', code, quote: '███████ ██████', reason: 'x' }, r).isError).toBe(true)
  })

  it('does not say the name of the project either, when it has not been allowed', async () => {
    answerAppCall({ callId: 'c1', session: 's', client: 'claude-ai', name: 'list_documents', input: {} })
    await new Promise((ok) => setTimeout(ok, 0))
    expect(replies[0]).toContain("hasn't yet let AI apps")
    expectClean(replies[0])
  })
})
