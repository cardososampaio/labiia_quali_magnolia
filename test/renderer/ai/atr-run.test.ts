import { describe, expect, it } from 'vitest'
import type { AnalysisInitData } from '../../../src/renderer/models/types'
import { buildAtrCorpus, contextFileName, runFiles, type AdSpec, type AtrSpec, type TfSpec } from '../../../src/renderer/labiia/ai/atr-corpus'
import { ATR_DONE_FILES, atrAnonymizeCalls, atrFirstMessage, atrRunSpec, atrSystem, estimateAtr } from '../../../src/renderer/labiia/ai/atr-run'
import { fileChunks } from '../../../src/helper/ai/anonymize-text'
import { anonymizeBudget } from '../../../src/helper/ai/budget'
import { AD_DONE_FILES, AD_MAP_CHARS, AD_READINGS, TF_DONE_FILES, adRunSpec, estimateAd, estimateTf, tfRunSpec } from '../../../src/renderer/labiia/ai/method-run'
import { VERTENTES } from '../../../src/renderer/labiia/ai/types'
import * as pedidos from '../../../src/helper/ai/metodos/pedidos'
import { CADERNO_TF, RELATORIO_TF } from '../../../src/helper/ai/metodos/teoria'
import { CADERNO_AD, LEITURAS, MAPA_MAX, RELATORIO_AD } from '../../../src/helper/ai/metodos/discurso'
import { parseSpec } from '../../../src/helper/ai/run'

// The thematic analysis reads files the program writes from the project's
// original text, and a manifest ties each block back to its place in the
// document, so the quotes the model takes can be found again there.

const FIXED_ANSWER = 'siga com a melhor escolha documentada; o pesquisador não está disponível durante a execução'

function data(over: Partial<AnalysisInitData> = {}): AnalysisInitData {
  return {
    toolType: 'word-frequency',
    theme: 'light',
    sources: [],
    folders: [],
    codes: [],
    tags: [],
    categories: [],
    sourceContents: {},
    sourceSelections: {},
    tagMembers: {},
    ...over
  } as AnalysisInitData
}

function spec(over: Partial<AtrSpec> = {}): AtrSpec {
  return {
    question: 'Como os participantes falam do trabalho?',
    source: 'documents',
    documents: [],
    codes: [],
    includeSubcodes: true,
    depth: 'essencial',
    main: { service: 'chatgpt', model: 'gpt-x', effort: 'high' },
    anonymize: false,
    ...over
  }
}

function selection(guid: string, start: number, end: number, codeGuid: string, surveyCell?: { respondentId: string; questionId: string }) {
  return { guid, startPosition: start, endPosition: end, codings: [{ guid: `c-${guid}`, codeGuid }], ...(surveyCell ? { surveyCell } : {}) }
}

const cp = (text: string, start: number, end: number): string => [...text].slice(start, end).join('')

describe('ATR corpus', () => {
  it('documents mode writes the whole original text with LF and one block', () => {
    const raw = 'Primeira linha\r\nSegunda linha\rTerceira'
    const d = data({
      sources: [
        { guid: 'b', name: 'B.txt', sourceType: 'text' },
        { guid: 'a', name: 'A.txt', sourceType: 'text' },
        { guid: 'img', name: 'foto.png', sourceType: 'image' },
        { guid: 'vazio', name: 'vazio.txt', sourceType: 'text' }
      ],
      sourceContents: { a: raw, b: 'Outro documento', vazio: '  \n ' }
    })
    const { files, manifest } = buildAtrCorpus(d, spec({ documents: ['a', 'img', 'vazio', 'b'] }))
    // In the order of the choice; documents without text get no file and no number.
    expect(files).toEqual([
      { path: 'corpus/D001.txt', text: 'Primeira linha\nSegunda linha\nTerceira' },
      { path: 'corpus/D002.txt', text: 'Outro documento' }
    ])
    expect(manifest.sources[0]).toEqual({
      file: 'corpus/D001.txt',
      sourceGuid: 'a',
      name: 'A.txt',
      kind: 'text',
      blocks: [{ line: 1, lines: 3, start: 0, end: [...raw].length }]
    })
    expect(manifest.sources.map((s) => s.sourceGuid)).toEqual(['a', 'b'])
  })

  it('survey source writes one block per answer with its cell', () => {
    const d = data({
      sources: [{ guid: 's', name: 'pesquisa.csv', sourceType: 'survey' }],
      sourceContents: { s: 'id,q1\nr1,"cru"' },
      surveyCodableCells: {
        s: [
          { respondentId: 'r1', questionId: 'q1', text: 'Gosto do trabalho.\r\nMas cansa.' },
          { respondentId: 'r2', questionId: 'q1', text: '   ' },
          { respondentId: 'r3', questionId: 'q1', text: 'Não gosto 😀.' }
        ]
      }
    })
    const { files, manifest } = buildAtrCorpus(d, spec({ documents: ['s'] }))
    expect(files[0].text).toBe(
      '[resposta r1 · pergunta q1]\nGosto do trabalho.\nMas cansa.\n\n[resposta r3 · pergunta q1]\nNão gosto 😀.'
    )
    expect(manifest.sources[0].kind).toBe('survey')
    expect(manifest.sources[0].blocks).toEqual([
      { line: 2, lines: 2, start: 0, end: 30, surveyCell: { respondentId: 'r1', questionId: 'q1' } },
      // Code points: the emoji counts once.
      { line: 6, lines: 1, start: 0, end: 12, surveyCell: { respondentId: 'r3', questionId: 'q1' } }
    ])
    // The raw CSV never reaches the corpus.
    expect(files[0].text).not.toContain('cru')
  })

  it('codes mode writes coded passages with the code name and document offsets', () => {
    const raw = '😀 Começo. Falo do salário aqui. Depois da chefia. Fim.'
    const d = data({
      sources: [
        { guid: 'd1', name: 'Entrevista 1.txt', sourceType: 'text' },
        { guid: 'd2', name: 'Entrevista 2.txt', sourceType: 'text' }
      ],
      codes: [
        { guid: 'pai', name: 'Trabalho', isCodable: true },
        { guid: 'filho', name: 'Salário', isCodable: true, parentGuid: 'pai' },
        { guid: 'outro', name: 'Chefia', isCodable: true },
        { guid: 'fora', name: 'Fora', isCodable: true }
      ],
      sourceContents: { d1: raw, d2: 'Nada codificado aqui.' },
      sourceSelections: {
        d1: [
          selection('s2', 32, 49, 'outro'),
          selection('s1', 10, 31, 'filho'),
          selection('s1b', 10, 31, 'outro'),
          selection('s3', 50, 54, 'fora')
        ],
        d2: [selection('s4', 0, 4, 'fora')]
      }
    })
    const { files, manifest } = buildAtrCorpus(d, spec({ source: 'codes', documents: ['d1', 'd2'], codes: ['pai', 'outro'] }))
    // One file per document with chosen passages; the subcode counts for its parent.
    expect(files.map((f) => f.path)).toEqual(['corpus/D001.txt'])
    expect(files[0].text).toBe(
      `[código: Trabalho] [código: Chefia]\n${cp(raw, 10, 31)}\n\n[código: Chefia]\n${cp(raw, 32, 49)}`
    )
    expect(cp(raw, 10, 31)).toBe('Falo do salário aqui.')
    expect(manifest.sources[0].blocks).toEqual([
      { line: 2, lines: 1, start: 10, end: 31 },
      { line: 5, lines: 1, start: 32, end: 49 }
    ])
    // Without subcodes, the parent alone holds nothing here.
    const flat = buildAtrCorpus(d, spec({ source: 'codes', documents: ['d1'], codes: ['pai'], includeSubcodes: false }))
    expect(flat.files).toEqual([])
  })

  it('text with formatting keeps offsets of the original document', () => {
    const raw = '# Título\r\n\r\nEla disse: **muito** cansada.\r\nE seguiu.'
    const start = raw.indexOf('**muito**')
    const end = raw.indexOf('E seguiu.') + 'E seguiu.'.length
    const d = data({
      sources: [{ guid: 'm', name: 'notas.md', sourceType: 'markdown' }],
      codes: [{ guid: 'k', name: 'Cansaço', isCodable: true }],
      sourceContents: { m: raw },
      sourceSelections: { m: [selection('s', start, end, 'k')] }
    })
    const coded = buildAtrCorpus(d, spec({ source: 'codes', documents: ['m'], codes: ['k'] }))
    // The formatting stays (the original text), and so do the offsets.
    expect(coded.files[0].text).toBe('[código: Cansaço]\n**muito** cansada.\nE seguiu.')
    expect(coded.manifest.sources[0].blocks).toEqual([{ line: 2, lines: 2, start, end }])
    const whole = buildAtrCorpus(d, spec({ documents: ['m'] }))
    expect(whole.files[0].text).toBe('# Título\n\nEla disse: **muito** cansada.\nE seguiu.')
    expect(whole.manifest.sources[0].blocks).toEqual([{ line: 1, lines: 4, start: 0, end: raw.length }])
  })

  it('context file goes outside corpus', () => {
    const d = data({ sources: [{ guid: 'a', name: 'A.txt', sourceType: 'text' }], sourceContents: { a: 'fala' } })
    const s = spec({ documents: ['a'], contextFile: { name: 'Roteiro: entrevista.docx', text: 'P1\r\nP2' } })
    const corpus = buildAtrCorpus(d, s)
    expect(corpus.files.map((f) => f.path)).toEqual(['corpus/D001.txt', 'contexto/Roteiro_ entrevista.txt'])
    expect(corpus.files[1].text).toBe('P1\nP2')
    expect(corpus.manifest.sources).toHaveLength(1)
    expect(runFiles(corpus.files)).toEqual([
      { path: 'D001.txt', text: 'fala' },
      { path: 'Roteiro_ entrevista.txt', text: 'P1\nP2', area: 'contexto' }
    ])
    // A reserved Windows name is never written as such.
    const reserved = buildAtrCorpus(d, spec({ documents: ['a'], contextFile: { name: 'CON.txt', text: 'x' } }))
    expect(reserved.files[1].path).toBe('contexto/contexto-CON.txt')
    // Windows reserves the name before the first dot, too.
    expect(contextFileName('nul.v2.docx')).toBe('contexto-nul.v2.txt')
    expect(contextFileName('Com1 .notas.txt')).toBe('contexto-Com1 .notas.txt')
    expect(contextFileName('console.txt')).toBe('console.txt')
    const message = atrFirstMessage(s, corpus)
    expect(message).toContain('`contexto/Roteiro_ entrevista.txt`')
    expect(estimateAtr(s, corpus).calls).toBe(31)
  })

  it('notes and PDFs are named by their kind', () => {
    const d = data({
      sources: [
        { guid: 'n', name: 'Nota', sourceType: 'note' },
        { guid: 'p', name: 'artigo.pdf', sourceType: 'pdf' }
      ],
      sourceContents: { n: 'nota', p: 'pdf' }
    })
    expect(buildAtrCorpus(d, spec({ documents: ['n', 'p'] })).manifest.sources.map((s) => s.kind)).toEqual(['memo', 'pdf'])
  })
})

describe('ATR first message and run', () => {
  const corpus = { files: [{ path: 'corpus/D001.txt', text: 'um dois três' }, { path: 'corpus/D002.txt', text: 'quatro' }] }

  it('first message states route 1, literature 1, profile Isolado, the folders and the done files', () => {
    const m = atrFirstMessage(spec({ depth: 'aprofundada' }), corpus)
    expect(m).toContain('Como os participantes falam do trabalho?')
    expect(m).toContain('`skill/SKILL.md`')
    expect(m).toContain('Rota: 1, Autônoma')
    expect(m).toContain('Profundidade: 2, Aprofundada')
    expect(m).toContain('Literatura: 1, Sem literatura')
    expect(m).toContain('Perfil de execução: Isolado')
    expect(m).toContain('`CORPUS` = `corpus/`')
    expect(m).toContain('`PASTA_DE_SAIDA` = `saida/`')
    expect(m).toContain('`<PASTA_DA_SKILL>` = `skill/`')
    expect(m).toContain('- `corpus/D001.txt`')
    expect(m).toContain('- `corpus/D002.txt`')
    for (const f of ATR_DONE_FILES) expect(m).toContain(f)
    expect(m).toContain(FIXED_ANSWER)
    // Every rule of the adaptation reaches the model.
    for (const rule of ['verificar_citacoes', 'auditar_analise', 'abrir_subagente', 'rubrica-e-ancoras.md', 'entrega', 'rival/03-temas-candidatos.md', 'revisao_dirigida', 'Fases já gravadas', 'integrador', 'analista rival', 'acrescentar_arquivo', 'editar_arquivo', 'falhas', 'subagentes.jsonl', 'evidencias.jsonl', 'manifesto-corpus.jsonl', 'leitura.jsonl', 'verificacao-citacoes.jsonl', 'decisão automática', 'inapto', 'saida/AVISOS.md', 'FAIL']) {
      expect(m, rule).toContain(rule)
    }
    expect(m).not.toMatch(/<!--/)
    expect(atrFirstMessage(spec(), corpus)).toContain('Profundidade: 1, Essencial')
  })

  it('privacy text differs for each checkbox value', () => {
    const on = atrFirstMessage(spec({ anonymize: true }), corpus)
    const off = atrFirstMessage(spec({ anonymize: false }), corpus)
    expect(on).toContain('`anonimizar`')
    expect(on).toContain('corpus-anonimizado/')
    expect(on).toContain('subcomando: "privacidade"')
    expect(on).toContain('anonimização feita pelo programa; decisão pendente de confirmação do pesquisador')
    expect(on).not.toContain('já são pseudônimos')
    expect(off).toContain('já são pseudônimos ou que tem autorização para mantê-los')
    expect(off).not.toContain('corpus-anonimizado/')
    expect(off).not.toContain('decisão pendente de confirmação')
  })

  it('with anonymisation the model is pointed at the anonymised corpus only', () => {
    const on = atrFirstMessage(spec({ anonymize: true }), corpus)
    expect(on).toContain('`CORPUS` = `corpus-anonimizado/`')
    expect(on).toContain('- `corpus-anonimizado/D001.txt`')
    expect(on).not.toContain('- `corpus/D001.txt`')
    expect(on).toContain('já anonimizou o corpus inteiro antes desta conversa')
    expect(on).toContain('`corpus/` com o texto original não está disponível')
    const off = atrFirstMessage(spec({ anonymize: false }), corpus)
    expect(off).toContain('`CORPUS` = `corpus/`')
  })

  it('the estimate is a range that grows with the corpus blocks and the depth', () => {
    expect(estimateAtr(spec(), corpus)).toEqual({ words: 4, blocks: 2, calls: 34, callsMax: 62, minutes: { min: 16, max: 35 }, anonymize: 0 })
    expect(estimateAtr(spec({ depth: 'aprofundada' }), corpus)).toMatchObject({ calls: 37, callsMax: 67, minutes: { min: 17, max: 38 } })
    const three = { files: [...corpus.files, { path: 'corpus/D003.txt', text: 'cinco' }] }
    expect(estimateAtr(spec(), three).calls).toBe(37)
    // A long document is several blocks, each coded by both analysts and reread.
    const paragraph = 'palavra '.repeat(500).trim()
    const long = { files: [{ path: 'corpus/D001.txt', text: Array.from({ length: 8 }, () => paragraph).join('\n\n') }] }
    const sized = estimateAtr(spec(), long)
    expect(sized.blocks).toBeGreaterThan(1)
    expect(sized.calls).toBe(28 + 3 * sized.blocks)
    // A local model answers one request at a time, so its blocks do not share the time.
    const local = estimateAtr(spec({ main: { service: 'ollama', model: 'm', effort: 'high' } }), long)
    expect(local.calls).toBe(sized.calls)
    expect(local.minutes.max).toBeGreaterThan(sized.minutes.max)
  })

  it('the quick analysis reads each block once, goes back to the corpus once and asks three more things', () => {
    const quick = estimateAtr(spec({ depth: 'rapida' }), corpus)
    expect(quick).toMatchObject({ blocks: 2, calls: 6 })
    expect(quick.minutes.max).toBeLessThan(estimateAtr(spec(), corpus).minutes.min)
    // A return to a large corpus is split.
    const text = Array.from({ length: 60 }, () => 'palavra '.repeat(500).trim()).join('\n\n')
    const big = estimateAtr(spec({ depth: 'rapida' }), { files: [{ path: 'corpus/D001.txt', text }] })
    expect(big.calls).toBe(3 + Math.ceil(text.length / 100_000) + big.blocks)
  })

  it('a quick run has one report to deliver and no independent evaluator', () => {
    const run = atrRunSpec(spec({ depth: 'rapida', secondary: { service: 'anthropic', model: 'm2', effort: 'medium' } }), 'a3', corpus)
    expect(run).toMatchObject({ atrFlow: 3, atr: { depth: 'rapida' }, doneFiles: ['saida/analise-tematica-rapida.md'] })
    expect('secondary' in run).toBe(false)
    expect(run.firstMessage).not.toContain('F0')
  })

  it('the anonymisation calls of the estimate are the chunks the helper sends', () => {
    const main = { service: 'openai' as const, model: 'm', effort: 'high' as const, contextTokens: 40 }
    const big = {
      files: [
        { path: 'corpus/D002.txt', text: 'Segundo documento com a Ana.\n\nOutro parágrafo do segundo documento.' },
        { path: 'corpus/D001.txt', text: 'Primeiro.' },
        { path: 'contexto/roteiro.txt', text: 'não é corpus e não vai ao anonimizador' }
      ]
    }
    const chunks = fileChunks(big.files.filter((f) => f.path.startsWith('corpus/')), anonymizeBudget(main))
    expect(chunks.length).toBeGreaterThan(1)
    expect(atrAnonymizeCalls(big, main)).toBe(chunks.length)
    expect(estimateAtr(spec({ anonymize: true, main }), big).anonymize).toBe(chunks.length)
    expect(estimateAtr(spec({ anonymize: false, main }), big).anonymize).toBe(0)
  })

  it('run spec carries the prompts, the models and the done files', () => {
    const secondary = { service: 'anthropic' as const, model: 'm2', effort: 'medium' as const }
    const run = atrRunSpec(spec({ anonymize: true, secondary }), 'a1', corpus)
    expect(run).toMatchObject({ id: 'a1', kind: 'atr', anonymize: true, secondary, doneFiles: ATR_DONE_FILES })
    expect(run.system).toBe(atrSystem())
    expect(run.system).toContain('skill/')
    expect(run.system).not.toMatch(/\r/)
    expect(run.firstMessage).toBe(atrFirstMessage(spec({ anonymize: true, secondary }), corpus))
    expect('secondary' in atrRunSpec(spec(), 'a2', corpus)).toBe(false)
  })

  it('tells the analyst how many corpus blocks there are and how to read them, when the analysis has them', () => {
    const withBlocks = {
      files: [...corpus.files, { path: 'programa/blocos.jsonl', text: '{"bloco":"B01"}\n{"bloco":"B02"}\n' }]
    }
    const message = atrFirstMessage(spec(), withBlocks)
    expect(message).toContain('O corpus está dividido em 2 blocos, listados em `programa/blocos.jsonl`')
    expect(message).toContain('`ler_bloco`')
    expect(atrFirstMessage(spec(), corpus)).not.toContain('dividido em')
  })

  it('asks for the analysis led by the program, with the choices the researcher made', () => {
    const run = atrRunSpec(spec({ context: '  roda de conversa  ', depth: 'aprofundada' }), 'a1', corpus)
    expect(run.atrFlow).toBe(3)
    expect(run.atr).toEqual({ question: spec().question.trim(), depth: 'aprofundada', source: spec().source, context: 'roda de conversa' })
    expect('context' in atrRunSpec(spec({ context: ' ' }), 'a1', corpus).atr!).toBe(false)
  })
})

// The window sends what the helper reads: a choice the helper does not know
// would stop the analysis at its start.
describe('grounded theory and discourse analysis runs', () => {
  const corpus = { files: [{ path: 'corpus/D001.txt', text: 'um dois três' }, { path: 'corpus/D002.txt', text: 'quatro' }] }
  const base = (): Omit<AtrSpec, 'depth'> => {
    const { depth: _depth, ...common } = spec({ question: ' Como decidem? ', context: ' Bairro rural ' })
    return common
  }
  const tf = (over: Partial<TfSpec> = {}): TfSpec => ({ ...base(), vertente: 'construtivista', depth: 'essencial', ...over })
  const ad = (over: Partial<AdSpec> = {}): AdSpec => ({ ...base(), leitura: 'panoramica', ...over })
  const paragraphs = (n: number): string => Array.from({ length: n }, () => 'palavra '.repeat(500).trim()).join('\n\n')

  it('every choice of the settings is one the helper accepts, and reaches it as chosen', () => {
    expect(VERTENTES).toEqual(pedidos.VERTENTES)
    for (const vertente of VERTENTES)
      for (const depth of ['essencial', 'aprofundada'] as const) {
        expect(parseSpec(tfRunSpec(tf({ vertente, depth, vigilancia: ' resiliência ' }), 'a1', 'es'))).toMatchObject({
          kind: 'tf', language: 'es', tf: { question: 'Como decidem?', source: 'documents', context: 'Bairro rural', vertente, depth, vigilancia: 'resiliência' }
        })
      }
    for (const leitura of ['panoramica', 'intensiva'] as const)
      expect(parseSpec(adRunSpec(ad({ leitura, criterio: 'participação' }), 'a2'))).toMatchObject({ kind: 'ad', ad: { question: 'Como decidem?', leitura, criterio: 'participação' } })
    // An empty optional field is not sent as an answer.
    expect(tfRunSpec(tf({ vigilancia: '  ' }), 'a3').tf).not.toHaveProperty('vigilancia')
    expect(adRunSpec(ad(), 'a4').ad).not.toHaveProperty('criterio')
  })

  it('a run is done with the report and the notebook its engine writes, and keeps the evaluators model', () => {
    expect(TF_DONE_FILES).toEqual([RELATORIO_TF, CADERNO_TF])
    expect(AD_DONE_FILES).toEqual([RELATORIO_AD, CADERNO_AD])
    const secondary = { service: 'anthropic' as const, model: 'm2', effort: 'medium' as const }
    expect(tfRunSpec(tf({ secondary }), 'a5')).toMatchObject({ doneFiles: TF_DONE_FILES, secondary })
    expect(adRunSpec(ad({ secondary }), 'a6')).toMatchObject({ doneFiles: AD_DONE_FILES, secondary })
  })

  it('the grounded theory estimate counts its waves, the axial coding and the blind reading', () => {
    // 8 fixed steps, 2 waves with their memos, 2 blocks and one return to the corpus.
    expect(estimateTf(tf(), corpus)).toMatchObject({ words: 4, blocks: 2, calls: 15 })
    expect(estimateTf(tf({ vertente: 'straussiana' }), corpus).calls).toBe(16)
    // Two documents allow two waves at most; the blind reading fits both blocks.
    expect(estimateTf(tf({ depth: 'aprofundada' }), corpus).calls).toBe(17)
    const three = { files: [...corpus.files, { path: 'corpus/D003.txt', text: 'cinco' }] }
    expect(estimateTf(tf({ depth: 'aprofundada' }), three).calls).toBe(10 + 3 + 3 + 1 + 3)
    // One short document has a single part, so a single wave.
    expect(estimateTf(tf(), { files: [corpus.files[0]] }).calls).toBe(10 + 1 + 1 + 1)
    const big = estimateTf(tf(), { files: [{ path: 'corpus/D001.txt', text: paragraphs(60) }] })
    expect(big.callsMax).toBeGreaterThan(big.calls)
    expect(big.minutes.max).toBeGreaterThan(estimateTf(tf(), corpus).minutes.max)
  })

  it('the discourse estimate counts the parts of the map and the episodes of the reading', () => {
    expect(AD_READINGS).toEqual(LEITURAS)
    expect(AD_MAP_CHARS).toBe(MAPA_MAX)
    const text = paragraphs(60)
    const big = { files: [{ path: 'corpus/D001.txt', text }] }
    const map = Math.ceil(text.length / MAPA_MAX)
    expect(estimateAd(ad(), big).calls).toBe(9 + 2 * map + 8)
    expect(estimateAd(ad({ leitura: 'intensiva' }), big).calls).toBe(9 + 2 * map + 14)
    // A short corpus has fewer episodes than the reading takes, one for each document at least.
    expect(estimateAd(ad({ leitura: 'intensiva' }), corpus).calls).toBe(9 + 2 + 2)
    const local = estimateAd(ad({ main: { service: 'ollama', model: 'm', effort: 'high' } }), big)
    expect(local.minutes.max).toBeGreaterThan(estimateAd(ad(), big).minutes.max)
  })
})
