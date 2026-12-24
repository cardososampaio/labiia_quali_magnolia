import { describe, expect, it } from 'vitest'
import type { AnalysisInitData } from '../../../src/renderer/models/types'
import systemText from '../../../src/renderer/labiia/ai/prompts/ac-sistema.md?raw'
import { AC_CATEGORIES_SLOT, acSystem, codebookFromProject, type AcCategory } from '../../../src/renderer/labiia/ai/ac-codebook'
import { acRunFiles, acRunSpec, AC_UNIT_CUT, unitCorpus, type AcSpec } from '../../../src/renderer/labiia/ai/ac-run'
import { unitHash, type Paragraph } from '../../../src/renderer/labiia/ai/ac-units'
import { runFiles } from '../../../src/renderer/labiia/ai/atr-corpus'

// In the project mode each chosen code is a category defined by its
// description, with its own passages as positive examples and its siblings'
// as negative ones; the model answers with the category's ref.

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

function sel(guid: string, start: number, end: number, codeGuid: string) {
  return { guid, startPosition: start, endPosition: end, codings: [{ guid: `c-${guid}`, codeGuid }] }
}

const long = (word: string, n = 50): string => `${word} ${'x'.repeat(n)}`

describe('AC codebook', () => {
  it('definition comes from code description and missingDefinition lists codes without it', () => {
    const d = data({
      codes: [
        { guid: 'a', name: 'Saúde', isCodable: true, description: '  Falas sobre saúde.  ' },
        { guid: 'b', name: 'Sem definição', isCodable: true },
        { guid: 'c', name: 'Espaços', isCodable: true, description: '   ' },
        { guid: 'd', name: 'Escola', isCodable: true, description: 'Falas sobre escola.' }
      ]
    })
    const { categories, missingDefinition } = codebookFromProject(d, ['a', 'b', 'c', 'd', 'nao-existe'])
    expect(missingDefinition).toEqual(['b', 'c'])
    // Refs follow the categories that stay, so the model never sees a gap.
    expect(categories.map((c) => [c.ref, c.codeGuid, c.name, c.definition])).toEqual([
      ['K1', 'a', 'Saúde', 'Falas sobre saúde.'],
      ['K2', 'd', 'Escola', 'Falas sobre escola.']
    ])
  })

  it("positive examples are the code's own passages and negatives come from siblings", () => {
    const texts = [
      long('curto', 45), // 51 code points
      'pequeno demais',
      long('médio', 80),
      long('longo', 900),
      long('quarto', 46),
      long('quinto', 47),
      long('sexto', 48),
      long('irmão', 60),
      long('outro-pai', 41),
      long('filho', 42)
    ]
    const raw = texts.join('\n')
    const at: number[] = []
    let pos = 0
    for (const t of texts) { at.push(pos); pos += [...t].length + 1 }
    const span = (i: number): [number, number] => [at[i], at[i] + [...texts[i]].length]
    const d = data({
      sources: [{ guid: 's', name: 'S.txt', sourceType: 'text' }],
      sourceContents: { s: raw },
      codes: [
        { guid: 'pai', name: 'Pai', isCodable: true, description: 'Pai.' },
        { guid: 'a', name: 'A', isCodable: true, parentGuid: 'pai', description: 'A.' },
        { guid: 'irmao', name: 'Irmão', isCodable: true, parentGuid: 'pai' },
        { guid: 'neto', name: 'Neto', isCodable: true, parentGuid: 'a' },
        { guid: 'tio', name: 'Tio', isCodable: true }
      ],
      sourceSelections: {
        s: [
          ...[0, 1, 2, 3, 4, 5, 6].map((i) => sel(`a${i}`, ...span(i), 'a')),
          sel('i7', ...span(7), 'irmao'),
          // The same span coded by a sibling is no counter-example.
          sel('i0', ...span(0), 'irmao'),
          sel('t8', ...span(8), 'tio'),
          sel('n9', ...span(9), 'neto')
        ]
      }
    })
    const [cat] = codebookFromProject(d, ['a']).categories
    // The five shortest above 40 code points: the too-short one and the longest are left out.
    expect(cat.examplesPos).toEqual([texts[0], texts[4], texts[5], texts[6], texts[2]])
    // Only siblings under the same parent; the child and the uncle are not.
    expect(cat.examplesNeg).toEqual([texts[7]])
    // Top-level codes are each other's siblings.
    const [pai] = codebookFromProject(d, ['pai']).categories
    expect(pai.examplesNeg).toEqual([texts[8]])
  })

  it('an example longer than 600 code points is cut', () => {
    const text = '😀'.repeat(700)
    const d = data({
      sources: [{ guid: 's', name: 'S.txt', sourceType: 'text' }],
      sourceContents: { s: text },
      codes: [{ guid: 'a', name: 'A', isCodable: true, description: 'A.' }],
      sourceSelections: { s: [sel('x', 0, 700, 'a')] }
    })
    const [cat] = codebookFromProject(d, ['a']).categories
    expect([...cat.examplesPos[0]].length).toBe(600)
  })

  it('system prompt has the acR sentences for single and multiple categories and asks for refs', () => {
    const categories: AcCategory[] = [
      { ref: 'K1', codeGuid: 'a', name: 'Saúde', definition: 'Falas sobre saúde.', examplesPos: ['O posto fechou cedo.'], examplesNeg: ['A escola abriu.'] },
      { ref: 'K2', name: 'Escola', definition: 'Falas sobre escola.', examplesPos: [], examplesNeg: [] }
    ]
    const single = acSystem(categories, false, 'Como $& falam?')
    expect(single).toContain('Você é assistente de análise de conteúdo qualitativa.')
    expect(single).toContain('Cada texto deve ser classificado em EXATAMENTE UMA categoria.')
    expect(single).not.toContain('MAIS DE UMA')
    for (const l of ['pt', 'es', 'en'] as const) for (const multi of [true, false]) expect(acSystem(categories, multi, 'Q', l)).toContain('([])')
    expect(single).toContain('Como $& falam?')
    expect(single).toContain('CATEGORIAS:\n- K1, Saúde: Falas sobre saúde.\n  Exemplos positivos:\n    - "O posto fechou cedo."\n  Exemplos negativos:\n    - "A escola abriu."\n- K2, Escola: Falas sobre escola.')
    expect(single).toContain('Responda SEMPRE em JSON válido')
    expect(single).toContain('[{"unidade": "U12", "categorias": ["K2"], "raciocinio": "1 frase curta"}]')
    expect(single).not.toMatch(/<!--|\{\{/)
    const multiple = acSystem(categories, true, 'Q')
    expect(multiple).toContain('Um texto pode pertencer a MAIS DE UMA categoria.')
    expect(multiple).not.toContain('EXATAMENTE UMA')
    // The AI mode has no categories yet: the helper fills the slot.
    expect(acSystem([], false, 'Q')).toContain(`CATEGORIAS:\n${AC_CATEGORIES_SLOT}`)
    // A question that names a slot fills none: the real slot stays for the helper.
    const sneaky = acSystem([], true, 'Quais {{CATEGORIAS}} e {{REGRA}}?')
    expect(sneaky.split(AC_CATEGORIES_SLOT)).toHaveLength(2)
    expect(sneaky).toContain('CATEGORIAS:\n{{CATEGORIAS}}')
    expect(sneaky).toContain('Quais { {CATEGORIAS} } e { {REGRA} }?')
    expect(sneaky.indexOf(AC_CATEGORIES_SLOT)).toBeGreaterThan(sneaky.indexOf('Quais'))
    expect(acSystem(categories, false, '{{PERGUNTA}}')).toContain('- K1, Saúde: Falas sobre saúde.')
    // The prompt file credits acR in its header.
    expect(systemText).toMatch(/acR 0\.6\.1[\s\S]*Anderson Henrique[\s\S]*MIT[\s\S]*46f6bf9bfc1cfd28a828b9a4279160cfa0e26576/)
  })
})

describe('AC run files', () => {
  const spec: AcSpec = {
    question: ' Como falam da saúde? ',
    mode: 'project',
    source: 'documents',
    documents: ['s'],
    codes: [],
    includeSubcodes: true,
    categoryCodes: ['a'],
    multilabel: false,
    main: { service: 'chatgpt', model: 'gpt-x', effort: 'xhigh' },
    anonymize: true
  }
  const units: Paragraph[] = [
    { unitId: 'U1', sourceGuid: 's', start: 0, end: 5, text: 'Linha\r\num' },
    { unitId: 'U2', sourceGuid: 's', start: 6, end: 7000, text: 'é'.repeat(7000) },
    { unitId: 'U3', sourceGuid: 'p', start: 0, end: 7000, text: 'b'.repeat(7000), whole: true }
  ]
  const categories: AcCategory[] = [{ ref: 'K1', codeGuid: 'a', name: 'A', definition: 'A.', examplesPos: [], examplesNeg: [] }]

  it('units file, codebook and the corpus file with unit marks; long units are cut for sending only', () => {
    const { files, manifest } = acRunFiles(spec, units, categories, { s: 'S.txt', p: 'P.pdf' })
    expect(files.map((f) => f.path)).toEqual(['programa/unidades.jsonl', 'programa/livro-de-categorias.json', 'corpus/U.txt'])
    // The place and the fingerprint of the text, never the text itself.
    const place = ({ text, ...rest }: Paragraph) => ({ ...rest, hash: unitHash(text) })
    const lines = files[0].text.trimEnd().split('\n').map((l) => JSON.parse(l))
    expect(lines[0]).toEqual(place(units[0]))
    expect(lines[1]).toEqual({ ...place(units[1]), cut: true })
    // The whole document is cut only past 60,000.
    expect(lines[2]).toEqual(place(units[2]))
    // The program's files go to the area the model can only read.
    expect(runFiles(files).map((f) => [f.area, f.path])).toEqual([
      ['programa', 'unidades.jsonl'],
      ['programa', 'livro-de-categorias.json'],
      [undefined, 'U.txt']
    ])
    expect(JSON.parse(files[1].text)).toEqual(categories)
    const corpus = files[2].text
    expect(corpus.startsWith('[U1]\nLinha\num\n\n[U2]\n')).toBe(true)
    expect(corpus).toContain(`[U2]\n${'é'.repeat(AC_UNIT_CUT)}\n\n[U3]`)
    expect(manifest).toMatchObject({ question: 'Como falam da saúde?', service: 'chatgpt', model: 'gpt-x', mode: 'project', units: 3, wholeSources: ['p'], cutUnits: ['U2'] })
    expect(manifest.sources).toEqual([{ sourceGuid: 's', name: 'S.txt' }, { sourceGuid: 'p', name: 'P.pdf' }])
  })

  it('no line of the units file holds a unit text: the text is only in corpus/U.txt, which is anonymised', () => {
    const named: Paragraph[] = [
      { unitId: 'U1', sourceGuid: 's', start: 0, end: 22, text: 'Maria Silva mora aqui.' },
      { unitId: 'U2', sourceGuid: 's', start: 23, end: 41, text: 'Fala do João 😀 ok', surveyCell: { respondentId: 'r1', questionId: 'q1' } }
    ]
    const { files } = acRunFiles(spec, named, categories)
    const lines = files[0].text.trimEnd().split('\n')
    expect(lines).toHaveLength(2)
    for (const [i, line] of lines.entries()) {
      expect(line).not.toContain(named[i].text)
      expect(JSON.parse(line)).not.toHaveProperty('text')
    }
    expect(JSON.parse(lines[1]).surveyCell).toEqual({ respondentId: 'r1', questionId: 'q1' })
    expect(files[2].text).toContain('Maria Silva mora aqui.')
  })

  it('a unit line that looks like a marker is escaped, so a reader splitting only on marker lines gets every text back', () => {
    const texts = ['Primeira parte\n\nsegunda parte\n[U7]\nfim', '  [U3]', 'Normal [U9] no meio']
    const file = unitCorpus(texts.map((text, i) => ({ unitId: `U${i + 1}`, text })))
    expect(file).toBe('[U1]\nPrimeira parte\n\nsegunda parte\n [U7]\nfim\n\n[U2]\n   [U3]\n\n[U3]\nNormal [U9] no meio\n')
    // The reader the file format describes.
    const read = (text: string): Record<string, string> => {
      const out: Record<string, string> = {}
      let id: string | null = null
      let lines: string[] = []
      const flush = (): void => {
        if (id === null) return
        if (lines[lines.length - 1] === '') lines.pop()
        out[id] = lines.map((l) => (/^ +\[U\d+\]$/.test(l) ? l.slice(1) : l)).join('\n')
      }
      for (const line of text.replace(/\n$/, '').split('\n')) {
        const m = /^\[(U\d+)\]$/.exec(line)
        if (m) { flush(); id = m[1]; lines = [] } else lines.push(line)
      }
      flush()
      return out
    }
    expect(read(file)).toEqual({ U1: texts[0], U2: texts[1], U3: texts[2] })
  })

  it('the AI mode writes no codebook and its run spec keeps the categories slot', () => {
    const ai = { ...spec, mode: 'ai' as const }
    expect(acRunFiles(ai, units, []).files.map((f) => f.path)).toEqual(['programa/unidades.jsonl', 'corpus/U.txt'])
    const run = acRunSpec(ai, 'r1', [])
    expect(run).toMatchObject({ id: 'r1', kind: 'ac', anonymize: true, ac: { mode: 'ai', multilabel: false, k: 3, batch: 20 } })
    expect(run.system).toContain(AC_CATEGORIES_SLOT)
    expect(acRunSpec({ ...spec, anonymize: false }, 'r2', categories).system).toContain('- K1, A: A.')
  })

  it('an anonymised run keeps the examples apart from the prompt and the codebook, in a file that is anonymised', () => {
    const withExamples: AcCategory[] = [{ ...categories[0], examplesPos: ['Maria Silva mora aqui.'], examplesNeg: ['João saiu.'] }]
    const { files } = acRunFiles(spec, units, withExamples)
    expect(files.map((f) => f.path)).toEqual(['programa/unidades.jsonl', 'programa/livro-de-categorias.json', 'corpus/U.txt', 'programa/exemplos.json', 'corpus/E.txt'])
    expect(files.filter((f) => /Maria|João/.test(f.text)).map((f) => f.path)).toEqual(['corpus/E.txt'])
    expect(JSON.parse(files[3].text)).toEqual([{ unitId: 'U1', ref: 'K1', kind: 'pos' }, { unitId: 'U2', ref: 'K1', kind: 'neg' }])
    const run = acRunSpec(spec, 'r3', withExamples)
    expect(run.system).toContain(AC_CATEGORIES_SLOT)
    expect(JSON.stringify(run)).not.toMatch(/Maria|João/)
  })
})
