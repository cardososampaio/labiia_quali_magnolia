// @vitest-environment jsdom
// The transparency report leaves the project. These tests open the page it
// writes and check what a recipient could find in it: links and highlights
// that hold, nothing hidden left anywhere, no way to run what was typed into
// a document, and nothing fetched from outside.

import { createHash } from 'node:crypto'
import { writeFileSync } from 'node:fs'
import { beforeAll, describe, expect, it } from 'vitest'
import type { Code, Memo, PlainTextSelection, TextSource } from '../../src/renderer/models/types'
import { i18n } from '../../src/renderer/i18n'
import { toAnnotations } from '../../src/renderer/labiia/transparency/annotations'
import { renderHtml } from '../../src/renderer/labiia/transparency/html'
import { buildReport, type ReportData, type ReportModel, type ReportOptions } from '../../src/renderer/labiia/transparency/model'
import { publish } from '../../src/renderer/labiia/transparency/publish'
import { Masker } from '../../src/renderer/labiia/redaction/mask'
import { SYSTEM_ROOT_GUID } from '../../src/renderer/labiia/system-codes'

const code = (guid: string, name: string, children: Code[] = [], more: Partial<Code> = {}): Code =>
  ({ guid, name, isCodable: true, color: '#1f6feb', children, ...more })
const sel = (guid: string, start: number, end: number, codeGuids: string[], more: Partial<PlainTextSelection> = {}): PlainTextSelection => ({
  guid, startPosition: start, endPosition: end, creatingUser: 'u1', creationDateTime: '2026-03-02T12:00:00Z',
  codings: codeGuids.map((c) => ({ guid: `${guid}-${c}`, codeGuid: c, creatingUser: 'u1', creationDateTime: '2026-03-02T12:00:00Z' })),
  ...more
})

/** Code points, as positions are. */
const at = (text: string, piece: string): [number, number] => {
  const i = text.indexOf(piece)
  const start = Array.from(text.slice(0, i)).length
  return [start, start + Array.from(piece).length]
}

// The text has what breaks a page, a character outside the first plane, a
// name to hide (longer than its mark) and a short one (shorter than its).
const TEXT = 'Entrevista 😀 com Maximiliano Albuquerque.\r\nEle disse: </script><script>window.hacked = 1</script> e Bo saiu.\r\nO diagnóstico é sigiloso & grave. Fim <b>da</b> conversa.'
const SECRET = 'diagnóstico é sigiloso'
const TERM = 'Maximiliano Albuquerque'

const codes: Code[] = [
  code('escola', 'Escola', [code('aula', 'Aula', [], { color: '#b42318' })], { description: `Sobre a escola de ${TERM}` }),
  code('saude', 'Saúde <img src=x onerror=alert(1)>'),
  code('fora', 'Código omitido'),
  code(SYSTEM_ROOT_GUID.cases, 'Casos', [code('caso', TERM)], { isCodable: false })
]

const source = (guid: string, name: string, selections: PlainTextSelection[], more: Partial<TextSource> = {}): TextSource =>
  ({ guid, name, sourceType: 'text', selections, ...more })

const sources: TextSource[] = [
  source('doc-1', `Conversa com ${TERM}`, [
    sel('s-name', ...at(TEXT, `com ${TERM}.`), ['escola']),
    sel('s-overlap', ...at(TEXT, `${TERM}.\r\nEle disse`), ['aula', 'saude']),
    sel('s-script', ...at(TEXT, '<script>window.hacked = 1</script> e Bo'), ['escola']),
    sel('s-secret', ...at(TEXT, `O ${SECRET} & grave`), ['escola', 'saude']),
    sel('s-end', ...at(TEXT, '<b>da</b> conversa.'), ['aula']),
    sel('s-omitted', ...at(TEXT, 'Fim'), ['fora']),
    sel('s-mark', ...at(TEXT, SECRET), ['sigilo']),
    sel('s-case', 0, 10, ['caso'])
  ]),
  source('doc-2', 'Foto.png', [sel('s-img', 0, 0, ['escola'], { pdfRegion: { page: 1, x: 0, y: 0, width: 0.5, height: 0.5 } })], { sourceType: 'image' }),
  source('doc-3', 'Sem escolha', [])
]
codes.push(code('sigilo', 'Sigilo'))

const memo = (guid: string, type: Memo['type'], content: string, more: Partial<Memo> = {}): Memo =>
  ({ guid, type, title: '', content, createdDateTime: '2026-03-01T00:00:00Z', ...more })

const data: ReportData = {
  projectName: 'Pesquisa <teste>',
  codes,
  sources,
  contents: { 'doc-1': TEXT, 'doc-3': 'Nada aqui.' },
  memos: [
    memo('m1', 'project', `Falar com ${TERM} de novo`),
    memo('m2', 'content', 'O memo do sigilo', { sourceGuid: 'doc-1', startPosition: at(TEXT, SECRET)[0], endPosition: at(TEXT, SECRET)[1] }),
    memo('m3', 'code', 'Rever com Joana Prado', { codeGuid: 'escola' }),
    memo('m4', 'document', 'Gravado em março', { sourceGuids: ['doc-1'] })
  ],
  users: [{ guid: 'u1', name: 'Joana Prado' }],
  aiCoders: [],
  cases: { caso: { role: 'participant', aliases: [], wholeSourceGuids: [] } },
  events: [
    { id: 'e1', at: '2026-03-03T10:00:00Z', user: 'Joana Prado', scope: 'case', action: 'rename', origin: 'edit', target: { guid: 'caso', name: TERM }, before: 'Max', after: TERM, justification: `pedido de ${TERM}` }
  ],
  codeHistory: [],
  analyses: [{ id: 'a1', kind: 'atr', createdAt: '2026-03-04T10:00:00Z', service: 'OpenAI', model: 'gpt', question: `O que diz ${TERM}?`, status: 'done', anonymize: true, proposalsDelivered: false, language: 'pt', mask: 'abc' }],
  proposals: []
}

const options = (more: Partial<ReportOptions> = {}): ReportOptions => ({
  documents: new Set(['doc-1', 'doc-2']),
  codes: new Set(['escola', 'aula', 'saude', 'sigilo']),
  excerptsOnly: false,
  blocks: { memos: true, cases: true, ai: true, history: true },
  hideAuthors: true,
  ...more
})

const masker = (): Masker => new Masker({
  codes, sources,
  redaction: { sensitiveCodeGuids: ['sigilo'], terms: [{ text: TERM, replacement: 'P1' }, { text: 'Bo', replacement: 'uma outra pessoa' }] }
})

const build = (more: Partial<ReportOptions> = {}, mask: Masker | null = masker()): ReportModel => buildReport(data, options(more), mask)
const parse = (html: string): Document => new DOMParser().parseFromString(html, 'text/html')
const publishedText = (model: ReportModel): string => model.documents.flatMap((d) => d.blocks.map((b) => b.text)).join('')

beforeAll(async () => {
  await i18n.changeLanguage('pt-BR')
})

describe('the published text', () => {
  it('keeps every passage on its words when marks are shorter or longer than what they hide', () => {
    const text = 'abc 😀 NOMELONGO def XY ghi'
    const spans = [{ ...span(text, 'NOMELONGO'), text: '█' }, { ...span(text, 'XY'), text: '[pessoa]' }]
    const out = publish(text, spans, [
      { id: 'a', start: at(text, 'def')[0], end: at(text, 'ghi')[1] },
      // Partly hidden: it covers the whole mark and the free words after it.
      { id: 'b', start: at(text, 'LONGO def')[0], end: at(text, 'LONGO def')[1] }
    ])
    const published = out.segments.map((s) => s.text).join('')
    expect(published).toBe('abc 😀 █ def [pessoa] ghi')
    const read = (id: string): string => Array.from(published).slice(out.ranges.get(id)!.start, out.ranges.get(id)!.end).join('')
    expect(read('a')).toBe('def [pessoa] ghi')
    expect(read('b')).toBe('█ def')
  })
})

const span = (text: string, piece: string): { start: number; end: number } => {
  const [start, end] = at(text, piece)
  return { start, end }
}

describe('the page', () => {
  it('shows exactly the published text, with every link and highlight resolving', async () => {
    const model = build()
    const page = parse(await renderHtml(model))
    for (const doc of model.documents) {
      for (const block of doc.blocks) {
        expect(page.querySelector(`#${block.id} .t`)!.textContent).toBe(block.text)
      }
      for (const passage of doc.passages) {
        const entry = page.getElementById(passage.id)!
        expect(entry, passage.id).not.toBeNull()
        if (!passage.block) continue
        const marked = [...page.querySelectorAll(`#${passage.block} .h`)].filter((h) => h.getAttribute('data-p')!.split(' ').includes(passage.id))
        const highlighted = marked.map((h) => h.textContent).join('')
        const block = doc.blocks.find((b) => b.id === passage.block)!
        expect(highlighted).toBe(Array.from(block.text).slice(passage.start, passage.end).join(''))
        expect(page.getElementById(`s-${passage.id}`)).not.toBeNull()
      }
    }
    for (const a of page.querySelectorAll('a[href^="#"]')) {
      expect(page.getElementById(a.getAttribute('href')!.slice(1)), a.getAttribute('href')!).not.toBeNull()
    }
    for (const h of page.querySelectorAll('[data-p]')) {
      for (const id of h.getAttribute('data-p')!.split(' ')) expect(page.getElementById(id)).not.toBeNull()
    }
    const ids = [...page.querySelectorAll('[id]')].map((e) => e.id)
    expect(new Set(ids).size).toBe(ids.length)
    // Two codings over the same words are said to overlap.
    expect(page.querySelector('.h.d2, .h.d3')).not.toBeNull()
  })

  it('leaves nothing hidden anywhere in the file, nor the original positions or lengths', async () => {
    const model = build()
    const html = await renderHtml(model)
    const annotations = toAnnotations(model)
    for (const file of [html, annotations, JSON.stringify(model)]) {
      expect(file).not.toContain('Maximiliano')
      expect(file).not.toContain('Albuquerque')
      expect(file).not.toContain('sigiloso')
      expect(file).not.toContain('O memo do sigilo')
      expect(file).not.toMatch(/\bBo\b/)
      expect(file).not.toContain('Joana')
      // Code left out: neither its name nor its passage is listed.
      expect(file).not.toContain('Código omitido')
    }
    expect(publishedText(model)).toContain('P1.')
    expect(publishedText(model)).toContain('uma outra pessoa')
    expect(publishedText(model)).toContain('█████')
    // A code that is sensitive stays in the tree, with its count; its text does not.
    const page = parse(html)
    expect([...page.querySelectorAll('.tree strong')].map((s) => s.textContent)).toContain('Sigilo')
    // The sensitive passage says it has a memo it does not show.
    expect(page.body.textContent).toContain('Um memo deste trecho não é exibido')
    const positions = JSON.parse(annotations).first.items.flatMap((i: { target: { selector?: unknown } }) => i.target.selector ?? [])
      .filter((s: { type: string }) => s.type === 'TextPositionSelector')
    const length = Array.from(model.documents.find((d) => d.guid === 'doc-1')!.blocks[0].text).length
    for (const p of positions) expect(p.end).toBeLessThanOrEqual(length)
  })

  it('publishes the text as it is when masking is off, and says so', async () => {
    const model = build({ hideAuthors: false }, null)
    expect(publishedText(model)).toContain(TERM)
    const html = await renderHtml(model)
    expect(html).toContain('Nada foi ocultado neste arquivo.')
    expect(html).toContain('Joana Prado')
    // Masking on with nothing marked hides nothing, and the file says so.
    expect(build({}, new Masker({ codes, sources, redaction: { sensitiveCodeGuids: [], terms: [] } })).masked).toBe(false)
  })

  it('never runs or renders what was typed into the project, and can reach no network', async () => {
    const html = await renderHtml(build())
    const page = parse(html)
    expect(page.querySelectorAll('script')).toHaveLength(1)
    expect(page.querySelectorAll('img, b, iframe, object, embed, link, base, form, video, audio, svg')).toHaveLength(0)
    expect([...page.querySelectorAll('*')].flatMap((e) => [...e.attributes].map((a) => a.name)).filter((n) => n.startsWith('on'))).toEqual([])
    // Nothing the page could load: no address outside it, in markup or styles.
    for (const e of page.querySelectorAll('[href], [src]')) expect(e.getAttribute('href') ?? e.getAttribute('src')).toMatch(/^#/)
    const styles = page.querySelector('style')!.textContent!
    expect(styles).not.toMatch(/url\s*\(|@import|@font-face|https?:/i)
    const policy = page.querySelector('meta[http-equiv="Content-Security-Policy"]')!.getAttribute('content')!
    expect(policy).toContain("default-src 'none'")
    const script = page.querySelector('script')!.textContent!
    expect(policy).toContain(`script-src 'sha256-${createHash('sha256').update(script).digest('base64')}'`)
    // The script is one a browser accepts.
    expect(() => new Function(script)).not.toThrow()
  })

  it('gives only the coded passages when asked for excerpts', async () => {
    const model = build({ excerptsOnly: true })
    const text = publishedText(model)
    expect(text).not.toContain('Entrevista')
    expect(text).toContain('conversa.')
    const page = parse(await renderHtml(model))
    for (const doc of model.documents) {
      for (const passage of doc.passages.filter((p) => p.block)) {
        const block = doc.blocks.find((b) => b.id === passage.block)!
        expect(page.querySelector(`#${block.id} .t`)!.textContent).toBe(block.text)
        expect(passage.end!).toBeLessThanOrEqual(Array.from(block.text).length)
      }
    }
    expect(model.documents.map((d) => d.kind).sort()).toEqual(['image', 'text'])
    expect(page.body.textContent).toContain('a imagem não está neste arquivo')
  })

  it.each([['pt-BR', 'Relatório de transparência'], ['es', 'Informe de transparencia'], ['en', 'Transparency report']])(
    'is written in the interface language (%s)', async (language, title) => {
      await i18n.changeLanguage(language)
      document.documentElement.lang = language
      const html = await renderHtml(build())
      await i18n.changeLanguage('pt-BR')
      document.documentElement.lang = ''
      const page = parse(html)
      expect(page.documentElement.lang).toBe(language)
      expect(page.title).toContain(title)
      expect(html).not.toContain('labiia.')
      expect(html).not.toContain('{{')
    })

  it('says what the report was made with: AI use, cases and the history', async () => {
    const model = build()
    expect(model.ai!.analyses[0]).toMatchObject({ kind: 'atr', language: 'pt', anonymized: true, masked: true })
    expect(model.cases).toEqual([{ name: 'P1', role: 'participant', passages: 1, documents: ['Conversa com P1'] }])
    expect(model.history![0].text).toContain('Caso renomeado')
    expect(model.history![0].text).toContain('P1')
    expect(model.history![0].who).toBe('Codificador(a) 1')
  })
})

describe('the kinds of AI analysis', () => {
  it('each analysis is named by its method', async () => {
    const analyses = (['atr', 'ac', 'tf', 'ad'] as const).map((kind) => ({ ...data.analyses[0], id: kind, kind }))
    const model = buildReport({ ...data, analyses }, options(), masker())
    const page = await renderHtml(model)
    for (const name of ['thematic', 'content', 'grounded', 'discourse']) expect(page).toContain(i18n.t(`labiia.transparency.page.${name}`))
  })
})

describe('a survey and a PDF', () => {
  const survey = source('doc-q', 'Questionário', [
    sel('q1', 0, 13, ['escola'], { surveyCell: { respondentId: 'r2', questionId: 'q' } }),
    sel('q2', 0, 5, ['fora'], { surveyCell: { respondentId: 'r1', questionId: 'q' } })
  ], {
    sourceType: 'survey',
    formatData: { rawCsv: '', survey: {
      name: 'Q', columns: [], metadataColumnIds: [],
      questions: [{ id: 'q', text: 'O que falta?', columns: [] }],
      respondents: [
        { id: 'r1', displayName: 'Carla Dias', metadata: {}, answers: { q: 'Nada a dizer' } },
        { id: 'r2', displayName: 'Davi Rocha', metadata: {}, answers: { q: 'Faltam livros </div>' } }
      ]
    } } as unknown as TextSource['formatData']
  })
  const pdf = source('doc-p', 'Ata.pdf', [
    sel('r1', 0, 0, ['escola'], { pdfRegion: { page: 3, x: 0, y: 0, width: 1, height: 1 } }),
    sel('r2', 4, 9, ['escola'])
  ], { sourceType: 'pdf', formatData: { pdfPageOffsets: [0, 4] } as unknown as TextSource['formatData'] })
  const withBoth: ReportData = { ...data, sources: [survey, pdf], contents: { 'doc-p': 'um. dois. três.' }, memos: [], events: [], analyses: [] }

  it('takes the answers as text, under numbered respondents, and only mentions what is drawn on a page', async () => {
    const model = buildReport(withBoth, options({ documents: new Set(['doc-q', 'doc-p']) }), masker())
    const html = await renderHtml(model)
    const page = parse(html)
    expect(html).not.toMatch(/Carla|Davi|r1\b.*displayName/)
    expect([...page.querySelectorAll('h4')].map((h) => h.textContent)).toEqual(['Respondente 1', 'Respondente 2'])
    const answers = model.documents.find((d) => d.kind === 'survey')!
    for (const block of answers.blocks) expect(page.querySelector(`#${block.id} .t`)!.textContent).toBe(block.text)
    expect(answers.passages).toHaveLength(1)
    expect(page.body.textContent).toContain('Região da página 3')
    expect(page.body.textContent).toContain('Página 2')
    const items = JSON.parse(toAnnotations(model)).first.items
    const region = items.find((i: { target: { selector: { type?: string } } }) => i.target.selector.type === 'FragmentSelector')
    expect(region.target.selector.value).toBe('page=3')
    const answer = items.find((i: { target: { source: { id: string } } }) => i.target.source.id.startsWith('urn:uuid:doc-q#'))
    expect(answer.target.selector[0].exact).toBe('Faltam livros')
  })
})

describe('the annotations', () => {
  it('select in the published text what the page highlights', () => {
    const model = build()
    const file = JSON.parse(toAnnotations(model))
    expect(file['@context']).toBe('http://www.w3.org/ns/anno.jsonld')
    expect(file.type).toBe('AnnotationCollection')
    expect(file.total).toBe(model.stats.passages)
    expect(file.first.items).toHaveLength(model.stats.passages)
    const blocks = new Map(model.documents.flatMap((d) => d.blocks.map((b) => [b.source, Array.from(b.text)] as const)))
    let checked = 0
    for (const item of file.first.items) {
      expect(item.id).toMatch(/^urn:uuid:/)
      expect(item.type).toBe('Annotation')
      expect(item.body.length).toBeGreaterThan(0)
      if (!Array.isArray(item.target.selector)) continue
      const [quote, position] = item.target.selector
      const points = blocks.get(item.target.source.id)!
      expect(points.slice(position.start, position.end).join('')).toBe(quote.exact)
      expect(points.slice(0, position.start).join('').endsWith(quote.prefix)).toBe(true)
      expect(points.slice(position.end).join('').startsWith(quote.suffix)).toBe(true)
      checked++
    }
    expect(checked).toBeGreaterThan(3)
  })

  it('has no page when there is nothing to annotate', () => {
    const file = JSON.parse(toAnnotations(build({ codes: new Set() })))
    expect(file.total).toBe(0)
    expect(file.first).toBeUndefined()
  })
})

// An example to open and look at, and the measure of a large report; only
// written when asked for.
describe.runIf(process.env.LABIIA_REPORT_SAMPLE)('samples', () => {
  it('writes an example with invented data', async () => {
    writeFileSync(`${process.env.LABIIA_REPORT_SAMPLE}/transparencia-exemplo.html`, await renderHtml(sample(3, 8)), 'utf-8')
  })

  it('builds 100 documents with 5000 passages', async () => {
    const started = performance.now()
    const model = sample(100, 50)
    const built = performance.now()
    const html = await renderHtml(model)
    const rendered = performance.now()
    const annotations = toAnnotations(model)
    writeFileSync(`${process.env.LABIIA_REPORT_SAMPLE}/transparencia-grande.html`, html, 'utf-8')
    console.log(`${model.stats.documents} documents, ${model.stats.passages} passages: model ${Math.round(built - started)} ms, ` +
      `page ${Math.round(rendered - built)} ms, ${(Buffer.byteLength(html) / 1e6).toFixed(1)} MB; annotations ${(Buffer.byteLength(annotations) / 1e6).toFixed(1)} MB`)
  }, 120_000)
})

function sample(documents: number, passages: number): ReportModel {
  const lines = [
    'Entrevistadora: Como foi o começo do ano na escola para você?',
    'Marina Souza: Foi corrido. A gente recebeu muitos alunos novos e a sala ficou pequena.',
    'Entrevistadora: E o que mudou no seu jeito de dar aula?',
    'Marina Souza: Passei a trabalhar em grupos. Funciona melhor, mas cansa mais.',
    'Entrevistadora: A direção ajudou?',
    'Marina Souza: Ajudou com material. Com o barulho ninguém ajuda.',
    'Entrevistadora: Você pensa em continuar?',
    'Marina Souza: Penso, sim. Gosto dos meninos. Só queria dormir melhor, ando com insônia.'
  ]
  const tree = [
    code('estrutura', 'Estrutura da escola', [code('sala', 'Salas e turmas', [], { color: '#9a6700' })], { description: 'Espaço, material e tamanho das turmas.' }),
    code('pratica', 'Prática docente', [], { color: '#1a7f37', description: 'O que muda no modo de ensinar.' }),
    code('apoio', 'Apoio da direção', [], { color: '#8250df' }),
    code('saude', 'Saúde', [], { color: '#b42318', description: 'Marcado como sensível.' })
  ]
  const marks: [string, string[]][] = [
    ['muitos alunos novos e a sala ficou pequena', ['sala']],
    ['a sala ficou pequena', ['estrutura']],
    ['Passei a trabalhar em grupos. Funciona melhor', ['pratica']],
    ['Funciona melhor, mas cansa mais', ['pratica', 'saude']],
    ['Ajudou com material', ['apoio', 'estrutura']],
    ['Com o barulho ninguém ajuda', ['apoio']],
    ['Gosto dos meninos', ['pratica']],
    ['ando com insônia', ['saude']]
  ]
  const contents: Record<string, string> = {}
  const list: TextSource[] = []
  for (let d = 0; d < documents; d++) {
    // Long enough for the passages asked for: the interview over again.
    const rounds = Math.ceil(passages / marks.length)
    const text = Array.from({ length: rounds }, () => lines.join('\n')).join('\n')
    const step = Array.from(lines.join('\n')).length + 1
    const selections = Array.from({ length: passages }, (_, i) => {
      const [piece, codeGuids] = marks[i % marks.length]
      const [start, end] = at(lines.join('\n'), piece)
      const offset = Math.floor(i / marks.length) * step
      return sel(`00000000-0000-4000-8000-${String(d * 1000 + i).padStart(12, '0')}`, start + offset, end + offset, codeGuids)
    })
    const guid = `10000000-0000-4000-8000-${String(d).padStart(12, '0')}`
    contents[guid] = text
    list.push(source(guid, `Entrevista ${String(d + 1).padStart(3, '0')}`, selections))
  }
  const invented: ReportData = {
    projectName: 'Trabalho docente (dados inventados)', codes: tree, sources: list, contents,
    memos: [
      memo('p', 'project', 'Entrevistas feitas no primeiro semestre. Todos os nomes são inventados.', { title: 'Sobre o material' }),
      memo('c', 'code', 'Separar o que é barulho do que é falta de espaço.', { codeGuid: 'sala' })
    ],
    users: [{ guid: 'u1', name: 'Joana Prado' }], aiCoders: [], cases: {}, events: data.events.map((e) => ({ ...e, target: { name: 'Marina Souza' }, before: 'Marina', after: 'Marina Souza', justification: '' })),
    codeHistory: [], analyses: [{ ...data.analyses[0], question: 'Como professoras descrevem o começo do ano?', model: 'modelo-de-exemplo' }], proposals: []
  }
  const mask = new Masker({ codes: tree, sources: list, redaction: { sensitiveCodeGuids: ['saude'], terms: [{ text: 'Marina Souza', replacement: 'Professora 1' }] } })
  return buildReport(invented, {
    documents: new Set(list.map((s) => s.guid)), codes: new Set(['estrutura', 'sala', 'pratica', 'apoio', 'saude']),
    excerptsOnly: false, blocks: { memos: true, cases: false, ai: true, history: true }, hideAuthors: true
  }, mask)
}
