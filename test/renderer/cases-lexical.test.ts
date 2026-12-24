import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { createHash } from 'node:crypto'
import { i18n } from '../../src/renderer/i18n'
import type { AnalysisInitData, PlainTextSelection } from '../../src/renderer/models/types'
import {
  caseInDocumentUnits,
  caseUnits,
  codeUnits,
  documentUnits,
  leftOutBySpeech,
  lexicalUnitOf,
  lexicalUnitOptions,
  readingSignature,
  rowsWithoutText,
  unitsSignature
} from '../../src/renderer/components/Lexical/lexical-units'
import { buildUnits, speakerMarks } from '../../src/renderer/labiia/units'
import { toIramuteq } from '../../src/renderer/labiia/tabular-import/iramuteq-export'
import { applySurveyCellScope } from '../../src/renderer/components/Analysis/analysis-helpers'
import { buildClusteringInput, type BuildClusteringOptions } from '../../src/renderer/labiia/coding-units/units'
import { analyzeClusteringLocal, atOriginalPlaces, sharedReferences } from '../../src/renderer/labiia/clustering/model'
import { corpusKey } from '../../src/helper/lexical/corpus/cache'
import { ALL, CODES, GROUP, INTERVIEW, PLAIN, TALK, data, sel, span } from '../fixtures/cases-lexical'

const texts = (units: { name: string; text: string }[]) => units.map((u) => [u.name, u.text])
const noCases = { ...data, labiia: undefined } as AnalysisInitData
const PEOPLE = { participantsOnly: true }
const CLEAN = { ignoreLabels: true }

describe('with nothing turned on', () => {
  // Taken from the program before these options existed: texts, the signature
  // that marks a result as outdated and the corpus cache key.
  const before = {
    documents: ['1b48268f1aafafce', 'de1d0340e00816f6', 'cbda794b4fa63986f40ee12c713ebfae97bc386658bd9c44938932be40d8bae3'],
    rows: ['7b4b89416d0dd510', '64d8170dc9298dc4', 'e975fc6ee23ffe59fd0946a1ad84d78d427353ead962047db127647f8e820c94'],
    cases: ['c242bbf93d313fbe', '928e42554f51600d', '3684e02811dc7b217d54ec2d9504813a9e38283348134ecb7b0ffd8f9c176fd7'],
    codes: ['19135f8d98988693', 'c2d8d14a9fc420ce', 'c01dc85c0a2e14a3ddcd70cf5f2dce660aa053aaf02defb6cc167145298a5f33']
  }
  const sha = (x: unknown) => createHash('sha256').update(JSON.stringify(x)).digest('hex').slice(0, 16)

  it('gives the same texts, signature and cache key as before, byte for byte', () => {
    const off = { participantsOnly: false, ignoreLabels: false }
    const now = {
      documents: documentUnits(data, ALL, undefined, off).units,
      rows: documentUnits(data, ALL, new Set(['S']), off).units,
      cases: caseUnits(data, ALL, off).units,
      codes: codeUnits(data, ALL, CODES, true, off).units
    }
    for (const [name, units] of Object.entries(now)) {
      expect([sha(units), sha(unitsSignature(units)), corpusKey(units, { language: 'pt', uceSize: 40 })], name)
        .toEqual(before[name as keyof typeof before])
      expect(readingSignature(off, units)).toEqual({})
    }
    expect(lexicalUnitOptions('document', ['G'], off)).toEqual({ unit: 'document', sourceGuids: ['G'] })
  })
})

describe('only what participants say', () => {
  it('takes moderation out of the corpus, and reads an interview that is a participant\'s but for its questions', () => {
    const { units } = documentUnits(data, ALL, undefined, PEOPLE)
    expect(units.map((u) => u.name)).toEqual(['Grupo.txt', 'Entrevista.txt'])
    expect(units[0].text).toBe('o posto 😀 fechou.\nfica longe\na água é cara.\nmuito cara.')
    // The questions go, and the labels of whoever asked them with them.
    expect(units[1].text).not.toContain('quando mudou')
    expect(units[1].text).not.toContain('Entrevistadora')
    expect(units[1].text).toContain('em maio, no posto.')
    expect(units[1].text).toContain('depois melhorou.')
  })

  it('says which documents it leaves out, telling no speakers from no participants', () => {
    const only = { ...data, labiia: { ...data.labiia!, caseSelections: { ...data.labiia!.caseSelections, L: [sel(0, 3, ['MOD'])] } } }
    const { noSpeakers, noParticipants } = leftOutBySpeech(only, ALL)
    // The image holds no text at all, so it is not counted here.
    expect([...noSpeakers]).toEqual(['T', 'S'])
    expect([...noParticipants]).toEqual(['L'])
  })

  it('does not count as empty a row left out for who speaks', () => {
    const rows = new Set(['S'])
    const units = documentUnits(data, ALL, rows, PEOPLE).units
    expect(units.filter((u) => u.row)).toEqual([])
    // r3 answered nothing; r1 and r2 did.
    expect(rowsWithoutText(data, data, { sourceGuids: [], tagGuids: [], tagExcludeGuids: [] }, rows, units)).toBe(1)
  })

  it('keeps of a code\'s passages only what they say', () => {
    const { units } = codeUnits(data, ['G', 'N'], CODES, true, PEOPLE)
    expect(units.map((u) => [u.name, u.parts])).toEqual([
      ['Saúde', ['o posto 😀 fechou.', 'no posto']],
      // The moderator's question about water is left out, and the label in the last passage.
      ['Água', ['a água é cara.', 'muito cara.']]
    ])
  })

  it('marks an earlier result as outdated, also when only who speaks changed', () => {
    const units = documentUnits(data, ['G'], undefined, PEOPLE).units
    const swapped = { ...data, labiia: { ...data.labiia!, cases: data.labiia!.cases.map((c) => (c.codeGuid === 'BIA' ? { ...c, role: 'moderator' as const } : c)) } }
    const other = documentUnits(swapped, ['G'], undefined, PEOPLE).units
    expect(unitsSignature(other)).toEqual(unitsSignature(units))
    expect(readingSignature(PEOPLE, other)).not.toEqual(readingSignature(PEOPLE, units))
  })
})

describe('cases as texts', () => {
  it('adds up what one person said in two documents', () => {
    const [ana] = caseUnits(data, ALL).units
    expect(ana.name).toBe('Ana Lúcia')
    expect(ana.parts).toHaveLength(5)
    expect(ana.text).toContain('o posto 😀 fechou.')
    expect(ana.text).toContain('em maio, no posto.')
    expect(ana.text).not.toContain('quando mudou')
    expect(ana.variables).toEqual(['*caso_analucia', '*genero_f'])
  })

  it('gives a text for each case in each document, with the variables of both', () => {
    const { units } = caseInDocumentUnits(data, ALL, PEOPLE)
    expect(units.map((u) => [u.name, u.document, u.variables])).toEqual([
      ['Ana Lúcia · Grupo.txt', 'Grupo.txt', ['*caso_analucia', '*genero_f', '*pasta_bairroaguaverde']],
      ['Ana Lúcia · Entrevista.txt', 'Entrevista.txt', ['*ano_2024', '*caso_analucia', '*genero_f']],
      ['Bia · Grupo.txt', 'Grupo.txt', ['*caso_bia', '*genero_f', '*pasta_bairroaguaverde']]
    ])
    expect(units[0].parts).toEqual(['o posto 😀 fechou.', 'a água é cara.'])
    // Ids go to files R reads.
    expect(units.every((u) => !u.id.includes('\u0000'))).toBe(true)
  })

  it('does not give whoever asks the characteristics of the person whose interview it is', () => {
    const moderator = caseInDocumentUnits(data, ['N']).units.find((u) => u.name.startsWith('Moderadora'))!
    expect(moderator.variables).toEqual(['*ano_2024', '*caso_moderadora'])
  })

  it('names variables the same in every language of the screen', async () => {
    const before = i18n.language
    await i18n.changeLanguage('en')
    expect(caseUnits(data, ALL).units[0].variables).toEqual(['*caso_analucia', '*genero_f'])
    await i18n.changeLanguage(before)
  })

  it('exports for IRaMuTeQ what the analysis reads', () => {
    const built = buildUnits(data, lexicalUnitOptions('case-in-document', ['N'], PEOPLE))
    expect(toIramuteq(data, built.units).split('\n')[0]).toBe('**** *ano_2024 *caso_analucia *doc_entrevistatxt *genero_f')
    expect(lexicalUnitOf('documents', 'case-in-document')).toBe('case-in-document')
  })

  it('follows the filter by cases', () => {
    const scoped = applySurveyCellScope(data, { caseScope: { G: { cases: ['BIA'] }, N: { cases: [], owners: ['ANA'] } } })
    expect(texts(documentUnits(scoped, ['G']).units)).toEqual([['Grupo.txt', 'fica longe\nmuito cara.']])
    expect(caseUnits(scoped, ['G', 'N']).units.map((u) => u.name)).toEqual(['Bia'])
  })
})

describe('ignoring speaker labels and timestamps', () => {
  it('takes them out of a conversation no one was made a case in, without joining speeches', () => {
    expect(texts(documentUnits(noCases, ['T', 'L'], undefined, CLEAN).units)).toEqual([
      ['Conversa.txt', ' a rua alagou\n de novo\n e ninguém veio\n nem a defesa civil'],
      // Not a conversation: read as written.
      ['Lei.txt', PLAIN]
    ])
    expect(speakerMarks(noCases, { guid: 'T', sourceType: 'text' })).not.toBeNull()
    expect(speakerMarks(noCases, { guid: 'L', sourceType: 'text' })).toBeNull()
    expect(speakerMarks(noCases, { guid: 'S', sourceType: 'survey' })).toBeNull()
  })

  it('leaves a space or a line break where taking a time out would join words', () => {
    const text = 'Rui: antes[00:00:05]depois\nLia: sim\nRui: não\nLia:\ntalvez'
    const one = { ...noCases, sourceContents: { L: text } } as AnalysisInitData
    const [unit] = documentUnits(one, ['L'], undefined, CLEAN).units
    expect(unit.text.split(/\s+/).filter(Boolean)).toEqual(['antes', 'depois', 'sim', 'não', 'talvez'])
  })

  it('keeps the places of passages, and a passage that is only a label is simply not read', () => {
    const coded = {
      ...noCases, sourceContents: { T: TALK },
      sourceSelections: { T: [sel(...span(TALK, 'Rui: a rua'), ['SAUDE']), sel(...span(TALK, 'Lia:'), ['SAUDE'])] }
    } as AnalysisInitData
    const built = codeUnits(coded, ['T'], ['SAUDE'], true, CLEAN)
    expect(built.units[0].parts).toEqual([' a rua'])
    expect(built.passagesWithoutText).toBe(0)
  })

  it('finds them in a text a filter has cut, by the whole conversation', () => {
    const owned = applySurveyCellScope(data, { caseScope: { N: { cases: ['ANA'], owners: ['ANA'] } } })
    const [unit] = documentUnits(owned, ['N'], undefined, CLEAN).units
    expect(unit.text).not.toContain('Entrevistadora')
    expect(unit.text).not.toContain('Ana:')
    expect(unit.text).toContain('em maio, no posto.')
    expect(unit.text).toContain('depois melhorou.')
    expect(documentUnits(data, ['N']).units[0].text).toBe(INTERVIEW)
    expect(documentUnits(data, ['G'], undefined, CLEAN).units[0].text).not.toContain('Bia:')
    expect(GROUP).toContain('Bia:')
  })
})

describe('grouping by coding, with cases', () => {
  const options: BuildClusteringOptions = {
    sourceGuids: ALL, selectedCodeGuids: CODES, target: 'cases', unit: 'document', includeSubcodes: true,
    expandSurveyRespondents: true, measure: 'cosine', linkage: 'average', minReferences: 1
  }

  it('describes each case by what is coded in its speech, over all its documents', () => {
    const prepared = buildClusteringInput(data, options)
    expect(prepared.request.target).toBe('documents')
    expect(prepared.request.units.map((u) => [prepared.itemLabels.get(u.id), u.selections])).toEqual([
      // In her own interview, also the passage no one else was given.
      ['Ana Lúcia', [['SAUDE'], ['AGUA'], ['SAUDE']]],
      // The last passage starts at the label and goes into her speech.
      ['Bia', [['AGUA']]],
      ['Moderadora', [['AGUA'], ['SAUDE']]]
    ])
    const result = analyzeClusteringLocal(prepared.request)
    expect(result.items.map((i) => i.guid)).toEqual(['case:ANA', 'case:BIA', 'case:MOD'])
    const refs = sharedReferences(prepared, result.items[0], result.items[1])
    expect(refs.map((r) => r.unitLabel)).toEqual(['Ana Lúcia · Grupo.txt', 'Bia · Grupo.txt'])
  })

  it('takes a case as the unit in which codes appear together', () => {
    const prepared = buildClusteringInput(data, { ...options, target: 'codes', unit: 'case' })
    expect(prepared.unit).toBe('case')
    expect(prepared.request.units.map((u) => u.id)).toEqual(['case:ANA', 'case:BIA', 'case:MOD'])
    const result = analyzeClusteringLocal(prepared.request)
    expect(result.items.map((i) => i.guid)).toEqual(CODES)
    // Bia only speaks of water, so only who speaks of both sustains the pair.
    const refs = sharedReferences(prepared, result.items[0], result.items[1])
    expect(new Set(refs.map((r) => r.unitLabel))).toEqual(new Set(['Ana Lúcia · Grupo.txt', 'Ana Lúcia · Entrevista.txt', 'Moderadora · Grupo.txt', 'Moderadora · Entrevista.txt']))
  })

  it('under a filter by cases, opens a passage where it is in the whole document', () => {
    const scoped = applySurveyCellScope(data, { caseScope: { G: { cases: ['BIA'] } } })
    const prepared = buildClusteringInput(scoped, { ...options, sourceGuids: ['G'] })
    const result = analyzeClusteringLocal(prepared.request)
    expect(result.items.map((i) => i.guid)).toEqual(['case:BIA'])
    const refs = sharedReferences(prepared, result.items[0], result.items[0])
    const place = (s: PlainTextSelection) => [s.startPosition, s.endPosition]
    expect(refs.map((r) => place(r.selection))).not.toEqual([span(GROUP, 'Bia: muito cara.')])
    expect(atOriginalPlaces(refs, data.sourceSelections).map((r) => place(r.selection))).toEqual([span(GROUP, 'Bia: muito cara.')])
  })

  it('handles a long focus group', () => {
    const lines = Array.from({ length: 2000 }, (_, i) => `P${i % 8}: fala número ${i}`)
    const text = lines.join('\n')
    let at = 0
    const turns = lines.map((l, i) => { const start = at + l.indexOf(':') + 2; const end = at + l.length; at = end + 1; return sel(start, end, [`C${i % 8}`]) })
    const big = {
      ...data, sources: [{ guid: 'G', name: 'G', sourceType: 'text' }], sourceContents: { G: text },
      sourceSelections: { G: turns.map((t, i) => ({ ...t, guid: `k${i}`, codings: [{ guid: `k${i}c`, codeGuid: CODES[i % 2] }] })) },
      labiia: { cases: Array.from({ length: 8 }, (_, p) => ({ codeGuid: `C${p}`, name: `P${p}`, role: 'participant', aliases: [], wholeSourceGuids: [] })), caseSelections: { G: turns }, codeTagMembers: {}, attributeMeta: {} }
    } as unknown as AnalysisInitData
    const start = process.cpuUsage()
    expect(documentUnits(big, ['G'], undefined, { participantsOnly: true, ignoreLabels: true }).units).toHaveLength(1)
    expect(caseInDocumentUnits(big, ['G']).units).toHaveLength(8)
    expect(buildClusteringInput(big, { ...options, sourceGuids: ['G'] }).request.units).toHaveLength(8)
    // And the same cut by a filter, as the Case box leaves it.
    const cut = applySurveyCellScope(big, { caseScope: { G: { cases: ['C0', 'C1', 'C2', 'C3'] } } })
    expect(documentUnits(cut, ['G'], undefined, { participantsOnly: true, ignoreLabels: true }).units[0].text).not.toContain('P1:')
    expect(process.cpuUsage(start).user / 1000).toBeLessThan(5000)
  })
})
