// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const invoke = vi.fn()
vi.mock('@tauri-apps/api/core', () => ({ invoke: (...a: unknown[]) => invoke(...a) }))

import { createElement, act } from 'react'
import { createRoot } from 'react-dom/client'
import { i18n } from '../../../src/renderer/i18n'
import { AiResultsTab } from '../../../src/renderer/components/AI/Auto/AiResultsTab'
import type { AnalysisInitData, TextSource } from '../../../src/renderer/models/types'
import { emptyRefs } from '../../../src/renderer/utils/ai/tools'
import { useAiStore } from '../../../src/renderer/stores/ai-store'
import { useCodeStore } from '../../../src/renderer/stores/code-store'
import { useDocumentStore } from '../../../src/renderer/stores/document-store'
import { useProjectStore } from '../../../src/renderer/stores/project-store'
import { AI_REVIEW_TAB_ID } from '../../../src/renderer/utils/tab-ids'
import { loadAtrProposals, parseJsonl, sourceTexts, themesToProposals, type ProposalItem } from '../../../src/renderer/labiia/ai/atr-to-project'
import { acToProposals, type UnitResult } from '../../../src/renderer/labiia/ai/ac-to-project'
import { unitHash } from '../../../src/renderer/labiia/ai/ac-units'
import { acRunFiles } from '../../../src/renderer/labiia/ai/ac-run'
import type { AcCategory } from '../../../src/renderer/labiia/ai/ac-codebook'
import type { Paragraph } from '../../../src/renderer/labiia/ai/ac-units'
import type { AtrManifest } from '../../../src/renderer/labiia/ai/atr-corpus'
import { aiFor, normalizeAi, normalizeDelivery, projectKey, rememberOpenedAi, useAiState } from '../../../src/renderer/labiia/ai/ai-project-state'
import { aiProjectOpened, refreshAiRuns, stopWatchingAiRuns, useAiRunsStore } from '../../../src/renderer/labiia/ai/ai-runs-store'
import { deliverPendingAc, retryDelivery, useAiDeliveryStore } from '../../../src/renderer/labiia/ai/deliver'
import type { RunSummary } from '../../../src/renderer/labiia/ai/ai-bridge'

// A finished analysis becomes proposals for the AI Assistance Viewer: final
// themes as new codes with their checked excerpts as codings, and content
// analysis units as codings at their own paragraphs. Nothing is placed by
// guesswork, and each analysis reaches only the project it started in, once.

const REGISTER = parseJsonl(readFileSync(join(__dirname, 'fixtures', 'evidencias.jsonl'), 'utf8'))
const CHECKS = [
  { citation_id: 'Q001', status: 'verified_exact' },
  { citation_id: 'Q002', status: 'verified_exact' },
  { citation_id: 'Q003', status: 'verified_normalized' }
]

// p1.txt: Q001 on line 4 and Q003 on line 9; an emoji first, so code points and UTF-16 indices differ.
const P1 = [
  'Entrevista na horta 🌱',
  'P1: bom dia',
  'P2: sobre a horta',
  'P2: Quem cobra regra de mim tem que estar com a mão na terra também.',
  'P1: certo',
  'P3: a terra é dura',
  'P3: e o sol forte',
  'P1: e então',
  'P1: cada um passou a avisar o vizinho do lado',
  'fim'
].join('\n')
const P2 = ['a', 'b', 'c', 'd', 'e', 'f', 'P4: Levar alface para casa sem ter plantado não é roubo', 'h'].join('\n')

const cps = (s: string) => [...s].length
/** The code-point range of `quote` in `text`, at its `nth` occurrence. */
function range(text: string, quote: string, nth = 1): { start: number; end: number } {
  let i = -1
  for (let k = 0; k < nth; k++) i = text.indexOf(quote, i + 1)
  if (i < 0) throw new Error('not in text')
  const start = cps(text.slice(0, i))
  return { start, end: start + cps(quote) }
}

function wholeBlock(text: string) {
  return { line: 1, lines: text.split('\n').length, start: 0, end: cps(text) }
}

function manifestOf(docs: { file: string; guid: string; name: string; text: string }[]): AtrManifest {
  return { sources: docs.map((d) => ({ file: `corpus/${d.file}`, sourceGuid: d.guid, name: d.name, kind: 'text' as const, blocks: [wholeBlock(d.text)] })) }
}

const MANIFEST = manifestOf([
  { file: 'p1.txt', guid: 'd1', name: 'Entrevista 1', text: P1 },
  { file: 'p2.txt', guid: 'd2', name: 'Entrevista 2', text: P2 }
])
const TEXTS = { d1: P1, d2: P2 }

const codings = (items: ProposalItem[]) => items.filter((i) => i.change.type === 'addCoding').map((i) => i.change as Extract<ProposalItem['change'], { type: 'addCoding' }>)
const newCodes = (items: ProposalItem[]) => items.filter((i) => i.change.type === 'newCode').map((i) => i.change as Extract<ProposalItem['change'], { type: 'newCode' }>)

/** A register with one theme over one excerpt, for the placing rules. */
function oneExcerpt(texto: string, localizador?: string) {
  return [
    { tipo: 'fonte', id: 'F01', arquivo: 'p1.txt', estatuto: 'fala_primaria' },
    { tipo: 'excerto', id: 'Q1', fonte: 'F01', forma: 'literal', texto, ...(localizador ? { localizador } : {}) },
    { tipo: 'codigo', id: 'C1', rotulo: 'c', excertos: ['Q1'] },
    { tipo: 'tema', id: 'TF1', fase: 'final', nome: 'Tema', conceito: 'conceito', codigos: ['C1'] }
  ]
}
const VERIFIED = [{ citation_id: 'Q1', status: 'verified_exact' }]

describe('thematic analysis to proposals', () => {
  it('final themes become new codes with the concept as description', () => {
    const { items } = themesToProposals(REGISTER, CHECKS, MANIFEST, TEXTS, emptyRefs())
    expect(newCodes(items).map((c) => [c.ref, c.name, c.description])).toEqual([
      ['N1', 'A regra vale quando quem cobra trabalha junto', 'legitimidade pelo trabalho comum'],
      ['N2', 'Avisar no lugar de vigiar', 'cuidado lateral']
    ])
    // References continue after the project's own proposed codes.
    const later = themesToProposals(REGISTER, CHECKS, MANIFEST, TEXTS, { ...emptyRefs(), newCodes: { N1: 'outro' } })
    expect(newCodes(later.items).map((c) => c.ref)).toEqual(['N2', 'N3'])
  })

  it('candidate themes and merged or refused codes are left out', () => {
    const extra = [
      ...REGISTER,
      { tipo: 'tema', id: 'TF9', fase: 'final', nome: 'Só códigos fora', conceito: 'x', codigos: ['C04', 'C05', 'C06'] }
    ]
    const checks = [...CHECKS, { citation_id: 'Q004', status: 'verified_exact' }, { citation_id: 'Q005', status: 'verified_exact' }]
    const { items } = themesToProposals(extra, checks, MANIFEST, TEXTS, emptyRefs())
    const names = newCodes(items).map((c) => c.name)
    expect(names).not.toContain('Regras da horta')
    expect(names).not.toContain('Colheita')
    expect(names).not.toContain('Conflitos')
    const nine = newCodes(items).find((c) => c.name === 'Só códigos fora')!
    expect(codings(items).filter((c) => c.codeRef === nine.ref)).toEqual([])
    expect(codings(items).some((c) => c.text.includes('fiscal de canteiro'))).toBe(false)
  })

  it('verified excerpt becomes addCoding at the located position with codeRef', () => {
    const { items } = themesToProposals(REGISTER, CHECKS, MANIFEST, TEXTS, emptyRefs())
    const quote = 'Quem cobra regra de mim tem que estar com a mão na terra também'
    const q1 = codings(items).filter((c) => c.text === quote)
    expect(q1).toEqual([{ type: 'addCoding', sourceGuid: 'd1', ...range(P1, quote), codeRef: 'N1', text: quote }])
    const q2 = codings(items).find((c) => c.sourceGuid === 'd2')!
    expect(q2).toMatchObject({ codeRef: 'N1', ...range(P2, 'Levar alface para casa sem ter plantado não é roubo') })
    // An excerpt in a code of the theme and in its anchors is coded once.
    expect(codings(items).filter((c) => c.codeRef === 'N1')).toHaveLength(2)
  })

  it('excerpt not verified_exact is listed and not proposed', () => {
    const { items, notFound } = themesToProposals(REGISTER, CHECKS, MANIFEST, TEXTS, emptyRefs())
    expect(codings(items).some((c) => c.text.includes('avisar o vizinho'))).toBe(false)
    expect(notFound).toContainEqual({ quote: 'cada um passou a avisar o vizinho do lado', file: 'Entrevista 1', reason: 'not-verified' })
  })

  it('tension excerpts are counted and not proposed', () => {
    const checks = [...CHECKS, { citation_id: 'Q004', status: 'verified_exact' }]
    const { items, counterEvidence } = themesToProposals(REGISTER, checks, MANIFEST, TEXTS, emptyRefs())
    expect(counterEvidence).toBe(1)
    expect(codings(items).some((c) => c.text.includes('fiscal de canteiro'))).toBe(false)
  })

  it('excerpt with curly quotes is located on the second try', () => {
    const text = 'Abertura\nEla disse "chega de fiscal" — e saiu.'
    const manifest = manifestOf([{ file: 'p1.txt', guid: 'd1', name: 'Doc', text }])
    const quote = 'Ela disse “chega de fiscal” – e saiu.'
    const { items, notFound } = themesToProposals(oneExcerpt(quote, 'linha 2'), VERIFIED, manifest, { d1: text }, emptyRefs())
    expect(notFound).toEqual([])
    const original = 'Ela disse "chega de fiscal" — e saiu.'
    expect(codings(items)).toEqual([{ type: 'addCoding', sourceGuid: 'd1', ...range(text, original), codeRef: 'N1', text: original }])
  })

  it('in a grounded theory and a discourse analysis, what goes against the result never supports it', () => {
    // The code holds the negative case too, and the record also lists it as a tension.
    const register = [
      { tipo: 'fonte', id: 'F01', arquivo: 'p1.txt', estatuto: 'fala_primaria' },
      { tipo: 'excerto', id: 'Q1', fonte: 'F01', forma: 'literal', texto: 'a terra é dura', localizador: 'linha 6' },
      { tipo: 'excerto', id: 'Q2', fonte: 'F01', forma: 'literal', texto: 'e o sol forte', localizador: 'linha 7' },
      { tipo: 'codigo', id: 'C1', rotulo: 'c', excertos: ['Q1', 'Q2'] },
      { tipo: 'tema', id: 'TF1', fase: 'final', nome: 'Resultado', conceito: 'conceito', codigos: ['C1'], ancoras: ['Q1'], tensoes: ['Q2'] }
    ]
    const checks = [...VERIFIED, { citation_id: 'Q2', status: 'verified_exact' }]
    const bring = (kind?: 'tf' | 'ad') => themesToProposals(register, checks, MANIFEST, TEXTS, emptyRefs(), undefined, kind)
    for (const kind of ['tf', 'ad'] as const) {
      const { items, counterEvidence } = bring(kind)
      expect(codings(items).map((c) => c.text)).toEqual(['a terra é dura'])
      expect(counterEvidence).toBe(1)
      expect(items.map((i) => i.reason)).toEqual([
        i18n.t(`labiia.ai.proposals.${kind}.themeReason`, { id: 'TF1' }),
        i18n.t(`labiia.ai.proposals.${kind}.excerptReason`, { id: 'Q1', theme: 'Resultado' })
      ])
      // Its count is told in the words of the analysis: only the thematic one speaks of tensions.
      expect(i18n.exists(`labiia.ai.proposals.${kind}.counterEvidence`, { count: 1 })).toBe(true)
    }
    // In a thematic analysis an excerpt of the theme's own code stays its support.
    expect(codings(bring().items)).toHaveLength(2)
  })

  it('a thesis has no codes: its extracts in favour come from its anchors', () => {
    const register = [
      ...oneExcerpt('a terra é dura', 'linha 6').slice(0, 2),
      { tipo: 'tema', id: 'T1', fase: 'final', nome: 'Tese', conceito: 'texto da tese', codigos: [], ancoras: ['Q1'], tensoes: [] }
    ]
    const { items } = themesToProposals(register, VERIFIED, MANIFEST, TEXTS, emptyRefs(), undefined, 'ad')
    expect(newCodes(items)).toEqual([expect.objectContaining({ name: 'Tese', description: 'texto da tese' })])
    expect(codings(items)).toEqual([expect.objectContaining(range(P1, 'a terra é dura'))])
  })

  it('repeated quote is placed by its declared line', () => {
    const text = ['início', 'a horta é de todos', 'meio', 'outra fala', 'P2: a horta é de todos, disse', 'fim'].join('\n')
    const manifest = manifestOf([{ file: 'p1.txt', guid: 'd1', name: 'Doc', text }])
    const placed = themesToProposals(oneExcerpt('a horta é de todos', 'linha 5'), VERIFIED, manifest, { d1: text }, emptyRefs())
    expect(codings(placed.items)).toEqual([expect.objectContaining(range(text, 'a horta é de todos', 2))])
    // Without a line there is no telling which: listed, not proposed.
    const unplaced = themesToProposals(oneExcerpt('a horta é de todos'), VERIFIED, manifest, { d1: text }, emptyRefs())
    expect(codings(unplaced.items)).toEqual([])
    expect(unplaced.notFound).toEqual([{ quote: 'a horta é de todos', file: 'Doc', reason: 'ambiguous' }])
  })

  it('excerpt with a cut marked [...] is listed as such', () => {
    const quote = 'Quem cobra regra [...] com a mão na terra'
    const { items, notFound } = themesToProposals(oneExcerpt(quote, 'linha 4'), VERIFIED, MANIFEST, TEXTS, emptyRefs())
    expect(codings(items)).toEqual([])
    expect(notFound).toEqual([{ quote, file: 'Entrevista 1', reason: 'omission' }])
    // Not checked word for word: that stays the reason.
    const unchecked = themesToProposals(oneExcerpt(quote, 'linha 4'), [], MANIFEST, TEXTS, emptyRefs())
    expect(unchecked.notFound).toEqual([{ quote, file: 'Entrevista 1', reason: 'not-verified' }])
  })

  it('excerpt not found is listed and not proposed', () => {
    const { items, notFound } = themesToProposals(oneExcerpt('uma frase que não existe', 'linha 3'), VERIFIED, MANIFEST, TEXTS, emptyRefs())
    expect(codings(items)).toEqual([])
    expect(notFound).toEqual([{ quote: 'uma frase que não existe', file: 'Entrevista 1', reason: 'not-located' }])
  })

  it('codes mode excerpt lands at the passage offsets of the document', () => {
    // The phrase is in the document twice; only the second is a coded passage in the corpus file.
    const doc = 'Antes: a regra é de quem planta.\nOutra coisa.\nDepois ela disse que a regra é de quem planta e saiu.'
    const passage = 'Depois ela disse que a regra é de quem planta e saiu.'
    const at = range(doc, passage)
    const manifest: AtrManifest = {
      sources: [{ file: 'corpus/D001.txt', sourceGuid: 'd1', name: 'Doc', kind: 'text', blocks: [{ line: 2, lines: 1, ...at }] }]
    }
    const register = oneExcerpt('a regra é de quem planta', 'linha 2')
    register[0] = { ...register[0], arquivo: 'D001.txt' }
    const { items } = themesToProposals(register, VERIFIED, manifest, { d1: doc }, emptyRefs())
    expect(codings(items)).toEqual([expect.objectContaining({ sourceGuid: 'd1', ...range(doc, 'a regra é de quem planta', 2), text: 'a regra é de quem planta' })])
  })

  it('anonymized excerpt is mapped back before locating', async () => {
    const register = oneExcerpt('[PESSOA_1] cobra regra de mim', 'linha 4')
    register[3] = { ...register[3], nome: 'Regra de [PESSOA_1]' }
    const text = ['a', 'b', 'c', 'Maria cobra regra de mim todo dia'].join('\n')
    const files: Record<string, string> = {
      'evidencias.jsonl': register.map((r) => JSON.stringify(r)).join('\n') + '\n',
      'verificacao-citacoes.jsonl': JSON.stringify(VERIFIED[0]) + '\n',
      'labiia-manifesto.json': JSON.stringify({ ...manifestOf([{ file: 'p1.txt', guid: 'd1', name: 'Doc', text }]), anonymize: true })
    }
    const unanonymize = vi.fn(async (_id: string, texts: string[]) => texts.map((s) => s.replace(/\[PESSOA_1\]/g, 'Maria')))
    ;(window as unknown as { api: unknown }).api = {
      ai: { analysisReadAll: vi.fn(async (_id: string, path: string) => files[path] ?? Promise.reject(new Error('not-found'))), unanonymize }
    }
    const data = { sources: [], codes: [], sourceContents: { d1: text }, sourceSelections: {} } as unknown as AnalysisInitData
    const { items, notFound } = await loadAtrProposals('atr-1', data, emptyRefs())
    expect(unanonymize).toHaveBeenCalledWith('atr-1', expect.arrayContaining(['[PESSOA_1] cobra regra de mim']))
    expect(notFound).toEqual([])
    expect(newCodes(items)[0].name).toBe('Regra de Maria')
    expect(codings(items)).toEqual([expect.objectContaining({ ...range(text, 'Maria cobra regra de mim'), text: 'Maria cobra regra de mim' })])
  })
})

// ── Content analysis ─────────────────────────────────────────────────

const DOC = 'Primeira fala sobre regras.\nSegunda fala sobre colheita 🌽.\nTerceira fala.'
const lines = DOC.split('\n')
function unit(n: number): Paragraph {
  const start = cps(lines.slice(0, n - 1).join('\n')) + (n > 1 ? 1 : 0)
  return { unitId: `U${n}`, sourceGuid: 'd1', start, end: start + cps(lines[n - 1]), text: lines[n - 1] }
}
const UNITS = [unit(1), unit(2), unit(3)]
const CELL = { respondentId: 'r1', questionId: 'q1' }
const SURVEY_UNIT: Paragraph = { unitId: 'U4', sourceGuid: 's1', start: 0, end: 12, text: 'Resposta boa', surveyCell: CELL }

function acData(selections: AnalysisInitData['sourceSelections'] = {}): AnalysisInitData {
  return {
    sources: [],
    codes: [{ guid: 'c1', name: 'Regras', isCodable: true, description: 'Fala de regras' }],
    sourceContents: { d1: DOC, s1: 'csv' },
    sourceSelections: selections,
    surveyCodableCells: { s1: [{ ...CELL, text: 'Resposta boa' }] }
  } as unknown as AnalysisInitData
}

const cat = (ref: string, over: Partial<AcCategory> = {}): AcCategory => ({ ref, name: `Cat ${ref}`, definition: `Definição ${ref}`, examplesPos: [], examplesNeg: [], ...over })
const row = (unitId: string, over: Partial<UnitResult> = {}): UnitResult => ({ unitId, categories: ['K1'], confidence: 0.67, reasoning: 'Fala de regra', status: 'ok', votes: [], ...over })

describe('content analysis to proposals', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('pt-BR')
  })
  afterEach(async () => {
    await i18n.changeLanguage('en')
  })

  it('ac ok row becomes addCoding with reason and confidence', () => {
    const { items, skipped } = acToProposals([row('U1'), row('U4')], [...UNITS, SURVEY_UNIT], [cat('K1', { codeGuid: 'c1' })], acData(), emptyRefs())
    expect(items).toEqual([
      { change: { type: 'addCoding', sourceGuid: 'd1', start: UNITS[0].start, end: UNITS[0].end, codeGuid: 'c1', text: 'Primeira fala sobre regras.' }, reason: 'Fala de regra (confiança 0,67)' },
      { change: { type: 'addCoding', sourceGuid: 's1', start: 0, end: 12, surveyCell: CELL, codeGuid: 'c1', text: 'Resposta boa' }, reason: 'Fala de regra (confiança 0,67)' }
    ])
    expect(skipped).toEqual({ alreadyCoded: 0, noMajority: 0, invalid: 0 })
  })

  it('ac new category becomes newCode plus codings by ref', () => {
    const rows = [row('U1'), row('U2', { categories: ['K1'] })]
    const { items } = acToProposals(rows, UNITS, [cat('K1'), cat('K2')], acData(), { ...emptyRefs(), newCodes: { N1: 'x' } })
    expect(items.map((i) => i.change.type)).toEqual(['newCode', 'addCoding', 'addCoding'])
    expect(items[0].change).toEqual({ type: 'newCode', ref: 'N2', name: 'Cat K1', description: 'Definição K1' })
    expect(codings(items).map((c) => [c.codeRef, c.text])).toEqual([
      ['N2', 'Primeira fala sobre regras.'],
      ['N2', 'Segunda fala sobre colheita 🌽.']
    ])
    expect(codings(items)[1]).toMatchObject({ start: UNITS[1].start, end: UNITS[1].end })
  })

  it('units whose place is not a non-empty range of their text are counted as invalid', () => {
    const len = cps(DOC)
    const bad: Paragraph[] = [
      { ...unit(1), unitId: 'B1', start: 5, end: 5 },
      { ...unit(1), unitId: 'B2', start: 8, end: 3 },
      { ...unit(1), unitId: 'B3', start: -1, end: 4 },
      { ...unit(1), unitId: 'B4', start: 0.5, end: 4 },
      { ...unit(1), unitId: 'B5', start: Number.NaN, end: 4 },
      { ...unit(1), unitId: 'B6', start: 0, end: len + 1 },
      { ...unit(1), unitId: 'B7', sourceGuid: 'gone' },
      { ...SURVEY_UNIT, unitId: 'B8', surveyCell: { respondentId: 'r9', questionId: 'q1' } }
    ]
    const rows = bad.map((u) => row(u.unitId))
    const { items, skipped } = acToProposals([...rows, row('U3')], [...bad, ...UNITS], [cat('K1', { codeGuid: 'c1' })], acData(), emptyRefs())
    expect(skipped).toEqual({ alreadyCoded: 0, noMajority: 0, invalid: bad.length })
    expect(codings(items).map((c) => c.text)).toEqual(['Terceira fala.'])
    // The last code point is still inside.
    const last = acToProposals([row('U3')], [{ ...unit(3), end: len }], [cat('K1', { codeGuid: 'c1' })], acData(), emptyRefs())
    expect(last.skipped.invalid).toBe(0)
  })

  it('already coded, no majority and invalid rows are counted and not proposed', () => {
    const selections = { d1: [{ guid: 'sel', startPosition: 5, endPosition: 10, codings: [{ guid: 'k', codeGuid: 'c1' }] }] } as unknown as AnalysisInitData['sourceSelections']
    const rows = [
      row('U1'),
      row('U2', { status: 'sem_maioria', categories: [] }),
      row('U3', { status: 'resposta_invalida', categories: [] }),
      row('U3', { status: 'ok', categories: ['K9'] }),
      row('U99')
    ]
    const { items, skipped } = acToProposals(rows, UNITS, [cat('K1', { codeGuid: 'c1' })], acData(selections), emptyRefs())
    expect(items).toEqual([])
    expect(skipped).toEqual({ alreadyCoded: 1, noMajority: 1, invalid: 2 })
  })

  it('a unit that fits no category is counted apart, and the count is kept with the project', () => {
    const { items, skipped } = acToProposals([row('U1', { status: 'sem_categoria', categories: [] })], UNITS, [cat('K1', { codeGuid: 'c1' })], acData(), emptyRefs())
    expect(items).toEqual([])
    expect(skipped).toEqual({ alreadyCoded: 0, noMajority: 0, invalid: 0, noCategory: 1 })
    expect(normalizeDelivery({ codings: 0, codes: 0, skipped })?.skipped).toEqual(skipped)
  })

  it('a unit whose text was edited since the analysis started is not proposed', () => {
    const kept = { ...unit(1), hash: unitHash(lines[0]) }
    // Same place, other words there now.
    const edited = { ...unit(2), hash: unitHash('Segunda fala sobre a seca.') }
    // Saved without a fingerprint: taken as it is.
    const older = unit(3)
    const { items, skipped } = acToProposals([row('U1'), row('U2'), row('U3')], [kept, edited, older], [cat('K1', { codeGuid: 'c1' })], acData(), emptyRefs())
    expect(codings(items).map((c) => c.text)).toEqual(['Primeira fala sobre regras.', 'Terceira fala.'])
    expect(skipped).toEqual({ alreadyCoded: 0, noMajority: 0, invalid: 1 })
  })

  it('the units file keeps each unit fingerprint and never its text', () => {
    const { files } = acRunFiles(
      { question: 'q', mode: 'project', source: 'documents', documents: ['d1'], codes: [], includeSubcodes: false, categoryCodes: ['c1'], multilabel: false, main: { service: 'openai', model: 'm' }, anonymize: false },
      UNITS,
      [cat('K1', { codeGuid: 'c1' })]
    )
    const saved = files.find((f) => f.path === 'programa/unidades.jsonl')!.text.trim().split('\n').map((l) => JSON.parse(l) as Record<string, unknown>)
    expect(saved.map((u) => u.hash)).toEqual(UNITS.map((u) => unitHash(u.text)))
    expect(saved.every((u) => !('text' in u))).toBe(true)
    expect(unitHash('Terceira fala.')).toMatch(/^[0-9a-f]{8}$/)
    expect(unitHash('a')).not.toBe(unitHash('b'))
  })
})

// ── Delivery ─────────────────────────────────────────────────────────

describe('delivery', () => {
  const A = { filePath: 'C:/pesquisa/a.qdpx', creatingUserGUID: 'ua', creationDateTime: '2026-01-01T00:00:00Z' }
  const B = { filePath: 'C:/pesquisa/b.qdpx', creatingUserGUID: 'ub', creationDateTime: '2026-02-01T00:00:00Z' }
  let summaries: (RunSummary & { projectId: string })[]
  let files: Record<string, string>

  const flush = async () => {
    for (let i = 0; i < 20; i++) await new Promise((r) => setTimeout(r, 0))
  }

  function open(project: typeof A, projectId: string) {
    useProjectStore.setState({ ...project, isDirty: false })
    useAiState.setState({ owner: projectKey(project), ai: { projectId, analyses: [] } })
  }

  beforeEach(() => {
    stopWatchingAiRuns()
    useAiStore.getState().clearAll()
    useAiDeliveryStore.setState({ reports: {}, failed: {} })
    useCodeStore.setState({ codes: [] } as never)
    useDocumentStore.setState({
      sources: [{ guid: 'd1', name: 'Doc', sourceType: 'text', selections: [] } as unknown as TextSource],
      sourceContents: { d1: DOC },
      openTabs: [],
      viewedDocumentGuid: null
    } as never)
    summaries = [{ id: 'ac-1', projectId: 'pA', kind: 'ac', status: 'done', createdAt: '2026-12-05T10:00:00Z', service: 'openai', model: 'gpt-x', question: 'q', calls: 3, files: 4 }]
    files = {
      'labiia-manifesto.json': JSON.stringify({ mode: 'ai', anonymize: false, projectId: 'pA' }),
      'programa/unidades.jsonl': UNITS.map(({ text: _t, ...u }) => JSON.stringify(u)).join('\n') + '\n',
      'classificacoes.jsonl': [row('U1'), row('U2', { status: 'sem_maioria', categories: [] })].map((r) => JSON.stringify(r)).join('\n') + '\n',
      'livro-de-categorias.json': JSON.stringify([{ ref: 'K1', name: 'Regras', definition: 'Fala de regras' }])
    }
    ;(window as unknown as { api: unknown }).api = {
      platform: 'win32',
      ai: {
        runList: vi.fn(async (projectId: string) => summaries.filter((s) => s.projectId === projectId)),
        analysisReadAll: vi.fn(async (_id: string, path: string) => (path in files ? files[path] : Promise.reject(new Error('not-found')))),
        unanonymize: vi.fn(async (_id: string, texts: string[]) => texts)
      },
      askConfirm: vi.fn(async () => true),
      showMessage: vi.fn(async () => undefined)
    }
  })

  afterEach(() => {
    stopWatchingAiRuns()
  })

  it('proposals are delivered once and only to the project that started the analysis', async () => {
    // Another project is open when the run ends: nothing reaches it.
    open(B, 'pB')
    await refreshAiRuns()
    await deliverPendingAc()
    await flush()
    expect(useAiStore.getState().proposals).toEqual([])
    expect(aiFor(useProjectStore.getState())?.analyses).toEqual([])

    // Its own project is being opened: nothing yet, its stores are still filling.
    useProjectStore.setState({ ...A, isDirty: false })
    rememberOpenedAi({ ...A, labiiaAi: { projectId: 'pA', analyses: [] } })
    await refreshAiRuns()
    await flush()
    expect(useAiStore.getState().proposals).toEqual([])

    // The opening ends; the run's event and a refresh ask at the same time.
    aiProjectOpened()
    void refreshAiRuns()
    void deliverPendingAc()
    await flush()
    const { proposals, sessions } = useAiStore.getState()
    expect(sessions).toHaveLength(1)
    expect(sessions[0].app).toBe(i18n.t('labiia.ai.proposals.appAc'))
    expect(proposals.map((p) => p.change.type)).toEqual(['newCode', 'addCoding'])
    expect(proposals.every((p) => p.status === 'pending' && p.chatId === sessions[0].id && p.model === 'gpt-x')).toBe(true)
    expect(useAiStore.getState().refs.newCodes).toEqual({ N1: 'Regras' })
    expect(aiFor(useProjectStore.getState())?.analyses.find((a) => a.id === 'ac-1')?.proposalsDelivered).toBe(true)
    expect(useProjectStore.getState().isDirty).toBe(true)
    expect(useDocumentStore.getState().openTabs.some((tab) => (typeof tab === 'string' ? tab : (tab as { id?: string }).id) === AI_REVIEW_TAB_ID)).toBe(true)
    expect(useAiDeliveryStore.getState().reports['ac-1']).toMatchObject({ codings: 1, codes: 1, skipped: { alreadyCoded: 0, noMajority: 1, invalid: 0 } })
    // The numbers stay with the project (no text), so a later session shows what was delivered.
    const kept = aiFor(useProjectStore.getState())?.analyses.find((a) => a.id === 'ac-1')?.delivery
    expect(kept).toEqual({ codings: 1, codes: 1, skipped: { alreadyCoded: 0, noMajority: 1, invalid: 0 } })
    expect(normalizeAi({ projectId: 'pA', analyses: [{ id: 'ac-1', kind: 'ac', delivery: kept }] })?.analyses[0].delivery).toEqual(kept)

    // Later events and openings deliver nothing more.
    await refreshAiRuns()
    await deliverPendingAc()
    await flush()
    expect(useAiStore.getState().proposals).toHaveLength(2)
    expect(useAiRunsStore.getState().projectId).toBe('pA')
  })

  it('two analyses that end together both reach the project, without taking each other’s place', async () => {
    summaries.push({ ...summaries[0], id: 'ac-2', model: 'outro' })
    open(A, 'pA')
    useAiState.setState({ owner: projectKey(A), ai: { projectId: 'pA', analyses: ['ac-1', 'ac-2'].map((id) => ({ id, kind: 'ac', createdAt: '', service: 'openai', model: id === 'ac-1' ? 'gpt-x' : 'outro', question: 'q', status: 'running', anonymize: false, proposalsDelivered: false })) } })
    await Promise.all([refreshAiRuns(), refreshAiRuns(), deliverPendingAc()])
    await flush()
    const { proposals, sessions, refs } = useAiStore.getState()
    expect(sessions).toHaveLength(2)
    for (const model of ['gpt-x', 'outro']) {
      const [code, coding] = proposals.filter((p) => p.model === model).map((p) => p.change)
      expect(code.type).toBe('newCode')
      // Each coding goes to the code its own analysis proposed.
      expect((coding as { codeRef?: string }).codeRef).toBe((code as { ref: string }).ref)
    }
    expect(Object.keys(refs.newCodes)).toEqual(['N1', 'N2'])
    const saved = aiFor(useProjectStore.getState())!.analyses
    expect(saved.map((a) => [a.id, a.status, a.proposalsDelivered])).toEqual([['ac-1', 'done', true], ['ac-2', 'done', true]])
  })

  it('results written in parts are read whole', async () => {
    open(A, 'pA')
    useAiState.setState({ owner: projectKey(A), ai: { projectId: 'pA', analyses: [{ id: 'ac-1', kind: 'ac', createdAt: '', service: 'openai', model: 'gpt-x', question: 'q', status: 'done', anonymize: false, proposalsDelivered: false }] } })
    files['classificacoes.jsonl'] = JSON.stringify(row('U1')) + '\n'
    files['classificacoes-002.jsonl'] = JSON.stringify(row('U2')) + '\n'
    await deliverPendingAc(new Set(['ac-1']))
    await flush()
    expect(useAiDeliveryStore.getState().reports['ac-1']).toMatchObject({ codings: 2 })
  })

  it('a delivery that cannot be read stops, is shown as failed and runs again only when asked', async () => {
    open(A, 'pA')
    useAiState.setState({ owner: projectKey(A), ai: { projectId: 'pA', analyses: [{ id: 'ac-1', kind: 'ac', createdAt: '', service: 'openai', model: 'gpt-x', question: 'q', status: 'done', anonymize: false, proposalsDelivered: false }] } })
    const read = (window.api.ai as unknown as { analysisReadAll: ReturnType<typeof vi.fn> }).analysisReadAll

    // A file missing from a folder not yet on this machine: tried again later, not a failure.
    delete files['classificacoes.jsonl']
    await deliverPendingAc(new Set())
    expect(useAiDeliveryStore.getState().failed['ac-1']).toBeUndefined()
    // The same file missing from a folder that is here: a lasting failure.
    await deliverPendingAc(new Set(['ac-1']))
    expect(useAiDeliveryStore.getState().failed['ac-1']).toBe(true)
    files['classificacoes.jsonl'] = JSON.stringify(row('U1')) + '\n'

    // A damaged file: a lasting failure too, and later refreshes do not read again.
    useAiDeliveryStore.setState({ failed: {} })
    const manifest = files['labiia-manifesto.json']
    files['labiia-manifesto.json'] = '{quebrado'
    await deliverPendingAc()
    expect(useAiDeliveryStore.getState().failed['ac-1']).toBe(true)
    read.mockClear()
    await deliverPendingAc()
    await refreshAiRuns()
    await flush()
    expect(read).not.toHaveBeenCalled()
    expect(useAiStore.getState().proposals).toEqual([])

    // AI Results says so instead of "on its way", with a way to try again.
    ;(window.api.ai as unknown as Record<string, unknown>).analysisFiles = vi.fn(async () => [])
    ;(window.api.ai as unknown as Record<string, unknown>).onRunProgress = vi.fn(() => () => {})
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    const host = document.createElement('div')
    document.body.appendChild(host)
    const root = createRoot(host)
    await act(async () => { root.render(createElement(AiResultsTab)) })
    await act(flush)
    expect(host.textContent).toContain(i18n.t('labiia.ai.proposals.loadFailed'))
    expect(host.textContent).not.toContain(i18n.t('labiia.ai.proposals.acPending'))

    // Fixed and retried: delivered once.
    files['labiia-manifesto.json'] = manifest
    const retry = [...host.querySelectorAll('button')].find((b) => b.textContent === i18n.t('labiia.ai.proposals.retry'))!
    await act(async () => { retry.click() })
    await act(flush)
    expect(useAiDeliveryStore.getState().failed['ac-1']).toBeUndefined()
    expect(useAiStore.getState().proposals.map((p) => p.change.type)).toEqual(['newCode', 'addCoding'])
    expect(host.textContent).toContain(i18n.t('labiia.ai.proposals.acDelivered'))
    await act(async () => { root.unmount() })
    host.remove()

    // Opening the project again also clears a failure.

    useAiDeliveryStore.setState({ failed: { 'ac-2': true } })
    aiProjectOpened()
    expect(useAiDeliveryStore.getState().failed).toEqual({})
  })

  it('a retry asked by the researcher takes the folder as here, so a file still missing fails again', async () => {
    open(A, 'pA')
    useAiState.setState({ owner: projectKey(A), ai: { projectId: 'pA', analyses: [{ id: 'ac-1', kind: 'ac', createdAt: '', service: 'openai', model: 'gpt-x', question: 'q', status: 'done', anonymize: false, proposalsDelivered: false }] } })
    delete files['classificacoes.jsonl']
    useAiDeliveryStore.setState({ failed: { 'ac-1': true } })
    await retryDelivery('ac-1')
    expect(useAiDeliveryStore.getState().failed['ac-1']).toBe(true)
    expect(useAiStore.getState().proposals).toEqual([])
  })

  it('proposals already added are never added again when opening the Viewer fails', async () => {
    open(A, 'pA')
    useAiState.setState({ owner: projectKey(A), ai: { projectId: 'pA', analyses: [{ id: 'ac-1', kind: 'ac', createdAt: '', service: 'openai', model: 'gpt-x', question: 'q', status: 'done', anonymize: false, proposalsDelivered: false }] } })
    const openToolTab = vi.fn(() => {
      throw new Error('no tab')
    })
    const original = useDocumentStore.getState().openToolTab
    useDocumentStore.setState({ openToolTab } as never)
    try {
      await deliverPendingAc(new Set(['ac-1']))
      expect(openToolTab).toHaveBeenCalled()
      expect(useAiStore.getState().proposals).toHaveLength(2)
      expect(aiFor(useProjectStore.getState())?.analyses[0].proposalsDelivered).toBe(true)
      expect(useAiDeliveryStore.getState().failed['ac-1']).toBeUndefined()
      await retryDelivery('ac-1')
      await deliverPendingAc(new Set(['ac-1']))
      expect(useAiStore.getState().proposals).toHaveLength(2)
    } finally {
      useDocumentStore.setState({ openToolTab: original } as never)
    }
  })
})

describe('source texts', () => {
  it('documents and survey cells each have their own text', () => {
    const texts = sourceTexts(acData())
    expect(texts.d1).toBe(DOC)
    expect(texts['s1\u0000r1\u0000q1']).toBe('Resposta boa')
  })
})
