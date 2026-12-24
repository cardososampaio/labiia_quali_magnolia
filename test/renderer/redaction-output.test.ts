// @vitest-environment jsdom
import { describe, it, expect, beforeEach, vi } from 'vitest'

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn().mockResolvedValue(undefined) }))

// A PDF of one page and one line, drawn on a canvas that only takes notes.
const PDF_LINE = 'Laudo: Ana Souza disse que fiz um aborto clandestino naquele ano.'
vi.mock('../../src/renderer/utils/pdfjs', () => ({
  pdfParams: (data: Uint8Array) => ({ data }),
  loadPdfjs: async () => ({
    Util: { transform: (m: number[], t: number[]) => [m[0] * t[0], 0, 0, m[3] * t[3], m[0] * t[4] + m[4], m[3] * t[5] + m[5]] },
    getDocument: () => ({
      promise: Promise.resolve({
        numPages: 1,
        getAttachments: async () => null,
        destroy: async () => {},
        getPage: async () => ({
          pageNumber: 1,
          cleanup: () => {},
          getViewport: ({ scale }: { scale: number }) => ({ width: 600 * scale, height: 800 * scale, transform: [scale, 0, 0, -scale, 0, 800 * scale] }),
          render: () => ({ promise: Promise.resolve() }),
          getTextContent: async () => ({ items: [{ str: PDF_LINE, transform: [12, 0, 0, 12, 50, 700], width: 400, dir: 'ltr', hasEOL: true }], styles: {} })
        })
      })
    })
  })
}))

import { i18n } from '../../src/renderer/i18n'
import type { Code, PlainTextSelection, SurveyData, TextSource } from '../../src/renderer/models/types'
import { assignMany } from '../../src/renderer/labiia/attributes/subjects'
import { gated, gatedFile, localSnapshot, askMask, setAskDialog, withDecision } from '../../src/renderer/labiia/redaction/ask'
import { MASK } from '../../src/renderer/labiia/redaction/mask'
import { OutputMask } from '../../src/renderer/labiia/redaction/output'
import { maskTable } from '../../src/renderer/labiia/redaction/table'
import { coverBoxes, type DrawnItem } from '../../src/renderer/labiia/redaction/tarja'
import { pageGlyphs, type Glyph } from '../../src/renderer/labiia/redaction/pdf-glyphs'
import { EMPTY_DATA } from '../../src/renderer/labiia/state/model'
import { useLabiiaState } from '../../src/renderer/labiia/state/store'
import { exportTable, type TableExportRequest } from '../../src/renderer/labiia/tables/export'
import { rowsFromQueryResults, type TableContext } from '../../src/renderer/labiia/tables/segment-rows'
import { toIramuteq } from '../../src/renderer/labiia/tabular-import/iramuteq-export'
import { buildUnits } from '../../src/renderer/labiia/units'
import { lexicalUnitOptions } from '../../src/renderer/components/Lexical/lexical-units'
import { exportReportPdf, type ReportItem } from '../../src/renderer/components/Analysis/report-export'
import { buildDocumentPdfHtml, exportDocumentPdf, exportNotebookPdf } from '../../src/renderer/utils/coded-pdf/export-coded-pdf'
import { buildAnalysisInitData } from '../../src/renderer/utils/build-analysis-init-data'
import { useCodeStore } from '../../src/renderer/stores/code-store'
import { useDocumentStore } from '../../src/renderer/stores/document-store'
import { useMemoStore } from '../../src/renderer/stores/memo-store'
import { useProjectStore } from '../../src/renderer/stores/project-store'
import { useQuoteStore } from '../../src/renderer/stores/quote-store'
import { useTagStore } from '../../src/renderer/stores/tag-store'

// Each way out of the program is made from one project with a sensitive code and
// two terms, and read back: neither the passage nor the names may be in it.

const PASSAGE = 'fiz um aborto clandestino naquele ano'
const TEXT = `Conversa com Ana Souza. Eu ${PASSAGE}. Moro na Lapa desde então.`
const ANSWER = `Na Lapa ${PASSAGE}, contei só à família.`
const LEAK = /aborto|clandestino|Souza|Lapa/i

const at = (text: string, part: string): [number, number] => {
  const start = [...text.slice(0, text.indexOf(part))].length
  return [start, start + [...part].length]
}
const coded = (guid: string, text: string, part: string, codeGuid: string, more: Partial<PlainTextSelection> = {}): PlainTextSelection => {
  const [startPosition, endPosition] = at(text, part)
  return { guid, name: part.slice(0, 30), startPosition, endPosition, codings: [{ guid: `${guid}-c`, codeGuid }], ...more }
}
const code = (guid: string, name: string, description?: string): Code =>
  ({ guid, name, description, color: '#888888', isCodable: true, children: [] }) as unknown as Code

const survey: SurveyData = {
  name: 'Questionário da Lapa',
  columns: [],
  questions: [{ id: 'q1', text: 'O que Ana Souza não perguntou?', rawText: 'q1', type: 'open-ended', columns: [] }],
  respondents: [{ id: 'r1', displayName: 'Ana Souza', metadata: { bairro: 'Lapa' }, answers: { q1: ANSWER } }]
} as unknown as SurveyData

const documents = (): TextSource[] => [
  {
    guid: 'D0', name: 'Entrevista Ana Souza.txt', sourceType: 'text',
    selections: [coded('S1', TEXT, PASSAGE, 'SIGILO'), coded('S2', TEXT, 'Moro na Lapa', 'LIVRE')]
  },
  {
    guid: 'D1', name: 'Nota sobre Ana Souza', sourceType: 'text', selections: [],
    formatData: { title: 'Diário sobre Ana Souza', noteDateTime: '2026-01-01T12:00:00Z' }
  },
  {
    guid: 'D2', name: 'Questionário Lapa.csv', sourceType: 'survey', formatData: { survey },
    selections: [coded('S3', ANSWER, PASSAGE, 'SIGILO', { surveyCell: { respondentId: 'r1', questionId: 'q1' } })]
  }
] as unknown as TextSource[]

const NOTE = `Ela disse: "${PASSAGE}". Voltar à Lapa.`

let exportPdf: ReturnType<typeof vi.fn>
let tableRequest: ReturnType<typeof vi.fn>
let showMessage: ReturnType<typeof vi.fn>
let dialog: ReturnType<typeof vi.fn>

function project(marked = true): void {
  useProjectStore.getState().loadProject({ name: 'P', origin: '', users: [], filePath: 'C:/p.qdpx' })
  useProjectStore.setState({ checkoutMarker: null })
  useCodeStore.getState().setCodes([
    code('SIGILO', 'Saúde'),
    code('LIVRE', 'Moradia de Ana Souza', `Exemplo: "${PASSAGE}".`)
  ])
  useDocumentStore.setState({
    sources: documents(), sourceContents: { D0: TEXT, D1: NOTE, D2: ANSWER }, folders: [], sourceFolder: {}
  })
  useTagStore.setState({ tags: [], categories: [{ guid: 'B', name: 'Bairro', type: 'text' }] })
  useMemoStore.setState({ memos: [{ guid: 'M1', type: 'project', title: 'Sobre Ana Souza', content: `Lembrar: ${PASSAGE}.`, createdDateTime: '2026-01-01T00:00:00Z' }] })
  useQuoteStore.setState({
    quotes: [{ guid: 'Q1', sourceGuid: 'D0', sourceName: 'Entrevista Ana Souza.txt', startPosition: 0, endPosition: [...TEXT].length, text: TEXT, createdDateTime: '2026-01-01T00:00:00Z' }]
  })
  useLabiiaState.setState({
    data: {
      ...EMPTY_DATA,
      redaction: marked
        ? { sensitiveCodeGuids: ['SIGILO'], terms: [{ text: 'Ana Souza', replacement: '[P1]' }, { text: 'Lapa', replacement: '' }] }
        : EMPTY_DATA.redaction
    },
    events: [], inEffect: []
  })
  assignMany([{ ref: { kind: 'document', sourceGuid: 'D0' }, categoryGuid: 'B', value: 'Lapa' }])
}

const mask = async (): Promise<OutputMask> => new OutputMask((await localSnapshot())!)
const clean = (text: string): void => {
  expect(text.length).toBeGreaterThan(0)
  expect(text).not.toMatch(LEAK)
}

beforeEach(async () => {
  await i18n.changeLanguage('pt-BR')
  exportPdf = vi.fn().mockResolvedValue('C:/x.pdf')
  tableRequest = vi.fn().mockResolvedValue(null)
  showMessage = vi.fn().mockResolvedValue(undefined)
  dialog = vi.fn().mockResolvedValue(true)
  setAskDialog(dialog as never)
  window.api = new Proxy({ exportPdf, showMessage, labiiaExportTable: tableRequest } as Record<string, unknown>, {
    get: (target, name: string) => target[name] ?? vi.fn().mockResolvedValue(null)
  }) as never
  project()
})

describe('with nothing marked', () => {
  it('nothing is asked and a file goes out as it was made', async () => {
    project(false)
    const save = vi.fn().mockResolvedValue(true)
    await gated('Ana Souza;Lapa\r\n', 'csv', save)
    await gatedFile({ name: 'Ana Souza.png', mime: 'image/png', data: 'QUJD' }, save)
    expect(save.mock.calls).toEqual([['Ana Souza;Lapa\r\n'], [{ name: 'Ana Souza.png', mime: 'image/png', data: 'QUJD' }]])
    expect(await askMask(true)).toBeNull()
    await exportDocumentPdf(documents()[0], TEXT, true)
    expect(exportPdf.mock.calls[0][0]).toContain('clandestino')
    expect(dialog).not.toHaveBeenCalled()
  })
})

describe('the choice', () => {
  it('starts off for a working file and on for what is made to be read', async () => {
    await gated('a', 'csv', vi.fn())
    await exportDocumentPdf(documents()[0], TEXT, true)
    expect(dialog.mock.calls.map((c) => c[0].defaultOn)).toEqual([false, true])
  })
  it('turned off leaves the file whole, and giving up writes nothing', async () => {
    const save = vi.fn()
    dialog.mockResolvedValueOnce(false)
    await gated(TEXT, 'csv', save)
    expect(save).toHaveBeenCalledWith(TEXT)
    dialog.mockResolvedValue(undefined)
    await gated(TEXT, 'csv', save)
    await exportDocumentPdf(documents()[0], TEXT, true)
    await exportReportPdf('R', [])
    expect(save).toHaveBeenCalledTimes(1)
    expect(exportPdf).not.toHaveBeenCalled()
  })
  it('already made is not asked again', async () => {
    const save = vi.fn()
    await withDecision(await mask(), () => gated('Ana Souza', 'csv', save))
    expect(save).toHaveBeenCalledWith('[P1]')
    expect(dialog).not.toHaveBeenCalled()
  })
})

describe('files of text', () => {
  const save = vi.fn()
  const written = async (name: string, content: string): Promise<{ name: string; text: string }> => {
    save.mockClear()
    await gatedFile({ name, mime: 'text/plain', data: Buffer.from(content, 'utf8').toString('base64') }, save)
    const file = save.mock.calls[0][0]
    return { name: file.name, text: Buffer.from(file.data, 'base64').toString('utf8') }
  }

  it('CSV, SVG, HTML, GEXF, text and Markdown carry neither, nor does the suggested name', async () => {
    for (const [extension, content] of [
      ['csv', `\uFEFFdocumento;trecho\r\n"Ana Souza";"Eu ${PASSAGE}; na Lapa"\r\n`],
      ['svg', `<svg xmlns="http://www.w3.org/2000/svg"><title>Ana Souza</title><text aria-label="Lapa">${PASSAGE}</text></svg>`],
      ['html', `<html><body><p title="Ana Souza">Eu ${PASSAGE} na Lapa</p></body></html>`],
      ['gexf', '<gexf><nodes><node id="Lapa" label="Lapa"/><node id="Souza" label="Souza"/><node id="Ana Souza" label="Ana Souza"/></nodes><edges><edge source="Lapa" target="Ana Souza"/></edges></gexf>'],
      ['txt', `Ana Souza: ${PASSAGE}, na Lapa.`],
      ['md', `# Ana Souza\n\n> ${PASSAGE}\n\nLapa`]
    ] as const) {
      const file = await written(`Ana Souza.${extension}`, content)
      expect(file.name).toBe(`[P1].${extension}`)
      // "Souza" alone is not in the list of terms: only the full name is.
      expect(file.text.replace(/"Souza"/g, '')).not.toMatch(LEAK)
    }
  })

  it('a finished picture is not written when masking is chosen, and the person is told', async () => {
    const out = vi.fn()
    expect(await gatedFile({ name: 'nuvem.png', mime: 'image/png', data: 'QUJD' }, out)).toBeNull()
    expect(out).not.toHaveBeenCalled()
    expect(showMessage).toHaveBeenCalledWith(expect.any(String), 'info')
  })

  it('the SVG and CSV the analyses write themselves are read over too', async () => {
    dialog.mockResolvedValue(true)
    const out = vi.fn()
    await gated(`codigo,trecho\r\nSaúde,${PASSAGE}\r\n`, 'csv', out)
    await gated(`<svg><text>Ana Souza</text></svg>`, 'markup', out)
    for (const [content] of out.mock.calls) clean(content)
  })
})

describe('an excerpt of a text', () => {
  it('that starts in the middle of a name hides what is left of it', async () => {
    project()
    const m = (await mask())!
    const from = TEXT.indexOf('Souza')
    const hit = TEXT.indexOf('Eu ')
    const cut = m.result({
      sourceGuid: 'D0', sourceName: 'x', selectionGuid: 's', startPosition: hit, endPosition: hit + 2,
      contextBefore: TEXT.slice(from, hit), matchedText: 'Eu', contextAfter: ' ', matchedCodes: []
    })
    expect(cut.contextBefore).not.toMatch(/Souza/)
    expect(cut.contextBefore.endsWith('. ')).toBe(true)
    expect(cut.matchedText).toBe('Eu')
  })
})

describe('a page read as a whole', () => {
  const masked = async (html: string): Promise<string> => (await mask()).markup(html)

  it('hides a name with part of it in bold, and a passage quoted over paragraphs or lines', async () => {
    const cut = PASSAGE.indexOf('clandestino')
    const [first, last] = [PASSAGE.slice(0, cut).trim(), PASSAGE.slice(cut)]
    for (const html of [
      `<p><strong>Ana</strong> Souza falou.</p>`,
      `<blockquote><p>${first}</p>\n<p>${last}</p></blockquote>`,
      `<p>${first}<br>${last}</p>`,
      `<ul><li>${first}</li><li>${last}</li></ul>`,
      `<p>Eu ${first} <em>${last}</em></p>`
    ]) {
      const out = await masked(html)
      expect(out, html).not.toMatch(LEAK)
      expect(out, html).toMatch(/\[P1\]|█████/)
      // The page keeps its shape.
      expect(out.match(/<[^>]*>/g), html).toEqual(html.match(/<[^>]*>/g))
    }
  })

  it('hides a passage quoted in a memo written in Markdown and shown as written', async () => {
    const quoted = PASSAGE.replace('clandestino', '**clandestino**').replace(' naquele', '\n>\n> naquele')
    expect((await mask()).free(`Citei:\n\n> ${quoted}`)).not.toMatch(LEAK)
  })

  it('leaves alone what only touches in the tags', async () => {
    const html = `<table><tr><td>Ana</td><td class="n">3</td></tr></table><p>nada a esconder</p>`
    expect(await masked(html)).toBe(html)
    expect(await masked(`<span class="a">Ana Souza</span><span>x</span>`)).toBe(`<span class="a">[P1]</span><span>x</span>`)
  })

  it('masks the suggested name of a table or figure too', async () => {
    dialog.mockResolvedValue(true)
    const out = vi.fn()
    await gated('a,b', 'csv', out, 'word-tree-Ana Souza.csv')
    expect(out.mock.calls[0][1]).toBe('word-tree-[P1].csv')
  })
})

describe('tables (Excel, Word and CSV)', () => {
  const context = (): TableContext => ({
    codes: useCodeStore.getState().codes, sources: useDocumentStore.getState().sources,
    sourceContents: useDocumentStore.getState().sourceContents, folders: [], sourceFolder: {}, memos: [],
    tags: useTagStore.getState().tags, categories: useTagStore.getState().categories, cases: {}, users: []
  }) as unknown as TableContext

  it('send neither to be written: cells, title and file name, even when the passage is cut in two by its surroundings', async () => {
    const [start, end] = at(TEXT, 'aborto clandestino')
    const rows = rowsFromQueryResults([{
      sourceGuid: 'D0', sourceName: 'Entrevista Ana Souza.txt', selectionGuid: 'S1', startPosition: start, endPosition: end,
      matchedText: 'aborto clandestino', contextBefore: 'com Ana Souza. Eu fiz um ', contextAfter: ' naquele ano. Moro na Lapa',
      matchedCodes: [{ guid: 'SIGILO', name: 'Saúde', color: '#888888' }]
    }] as never, context())
    const columns = [
      { id: 'd', header: () => 'Documento', get: (r: (typeof rows)[number]) => r.sourceName, kind: 'text' as const, defaultVisible: true },
      { id: 'b', header: () => 'Antes', get: (r: (typeof rows)[number]) => r.contextBefore, kind: 'text' as const, defaultVisible: true },
      { id: 't', header: () => 'Trecho de Ana Souza', get: (r: (typeof rows)[number]) => r.text, kind: 'text' as const, defaultVisible: true },
      { id: 'a', header: () => 'Depois', get: (r: (typeof rows)[number]) => r.contextAfter, kind: 'text' as const, defaultVisible: true }
    ]
    const table = maskTable(await mask(), { rows, columns, title: 'Trechos de Ana Souza', fileName: 'Lapa' })
    for (const format of ['xlsx', 'docx', 'csv'] as const) {
      await exportTable(table.rows, table.columns, format, { title: table.title, fileName: table.fileName })
    }
    expect(tableRequest).toHaveBeenCalledTimes(3)
    for (const [request] of tableRequest.mock.calls as [TableExportRequest][]) clean(JSON.stringify(request))
    expect(tableRequest.mock.calls[0][0].table.rows[0][2]).toBe(MASK)
  })
})

describe('the IRaMuTeQ corpus', () => {
  it('carries neither in its texts nor in its variables', async () => {
    const data = (await mask()).data(buildAnalysisInitData('word-frequencies'), 'cut')
    const built = buildUnits(data, lexicalUnitOptions('document', data.sources.map((s) => s.guid)))
    const corpus = toIramuteq(data, built.units)
    clean(corpus)
    expect(corpus).toContain('*bairro_')
  })

  it('counts words over texts that keep their positions when an analysis is masked', async () => {
    const plain = buildAnalysisInitData('word-frequencies')
    const data = (await mask()).data(plain, 'empty')
    clean(JSON.stringify([data.sourceContents, data.surveyCodableCells, data.sources.map((s) => s.name)]))
    expect([...data.sourceContents.D0]).toHaveLength([...TEXT].length)
  })
})

describe('the codebook', () => {
  it('loses the names and the passages quoted as examples', async () => {
    const out = (await mask()).codes(useCodeStore.getState().codes)
    clean(JSON.stringify(out))
    expect(out[1].name).toBe('Moradia de [P1]')
  })
})

describe('pages for people', () => {
  const written = (): string => {
    expect(exportPdf).toHaveBeenCalledTimes(1)
    return exportPdf.mock.calls[0][0] + ' ' + exportPdf.mock.calls[0][1]
  }

  it('the coded document carries neither', async () => {
    await exportDocumentPdf(documents()[0], TEXT, true)
    clean(written())
    expect(written()).toContain(MASK)
  })

  it('the coded answers of a survey carry neither', async () => {
    const html = await buildDocumentPdfHtml(documents()[2], ANSWER, true, await mask())
    clean(html)
  })

  it('a notebook carries neither, also where a note quotes the passage', async () => {
    await exportNotebookPdf('Caderno da Lapa', [documents()[1]], { D1: NOTE }, true)
    clean(written())
  })

  it('a report carries neither, whatever it is made of', async () => {
    const items = [
      { id: '0', kind: 'section', title: 'Sobre Ana Souza' },
      { id: '1', kind: 'text', content: `Como disse Ana Souza: ${PASSAGE}.` },
      { id: '2', kind: 'document', refGuid: 'D0' },
      { id: '3', kind: 'quote', refGuid: 'Q1' },
      { id: '4', kind: 'memo', refGuid: 'M1' },
      { id: '5', kind: 'survey-question', surveyGuid: 'D2', questionId: 'q1' },
      { id: '6', kind: 'survey-respondent', surveyGuid: 'D2', respondentId: 'r1' },
      { id: '7', kind: 'survey-cell', surveyGuid: 'D2', respondentId: 'r1', questionId: 'q1' },
      { id: '8', kind: 'document', refGuid: 'D2' }
    ] as ReportItem[]
    await exportReportPdf('Relatório de Ana Souza', items)
    clean(written())
    expect(written()).toContain('[P1]')
  })
})

describe('a coded PDF', () => {
  const pdf = (): TextSource => ({
    guid: 'P0', name: 'Laudo de Ana Souza.pdf', sourceType: 'pdf', formatData: { pdfBase64: 'QUJD' },
    selections: [coded('S9', PDF_LINE, PASSAGE, 'SIGILO')]
  }) as unknown as TextSource

  it('goes out as pictures of its pages, painted black over what is hidden before the picture is taken', async () => {
    const black: { x: number; w: number }[] = []
    let paintedWhenTaken = -1
    let scale = 0
    const ctx = new Proxy({ fillStyle: '' } as Record<string, unknown>, {
      get: (target, name: string) => {
        if (name in target) return target[name]
        if (name === 'measureText') return (s: string) => ({ width: [...s].length })
        if (name === 'fillRect') return (x: number, _y: number, w: number) => { if (target.fillStyle === '#000') black.push({ x, w }) }
        return () => {}
      }
    })
    const context = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
      scale = this.width / 600
      return ctx as never
    } as never)
    const picture = vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockImplementation(() => {
      paintedWhenTaken = black.length
      return 'data:image/jpeg;base64,AAAA'
    })
    useDocumentStore.setState({ sources: [pdf()], sourceContents: { P0: PDF_LINE } })

    await exportDocumentPdf(pdf(), PDF_LINE, true)
    context.mockRestore()
    picture.mockRestore()

    const html: string = exportPdf.mock.calls[0][0]
    clean(html + exportPdf.mock.calls[0][1])
    expect(html).toContain('data:image/jpeg;base64,AAAA')
    expect(paintedWhenTaken).toBe(black.length)
    // Where each hidden stretch is drawn, by its share of the line's width.
    for (const part of ['Ana Souza', PASSAGE]) {
      const [start, end] = at(PDF_LINE, part)
      const x = (n: number): number => (50 + (400 * n) / [...PDF_LINE].length) * scale
      expect(black.some((b) => b.x <= x(start) && b.x + b.w >= x(end))).toBe(true)
    }
  })
})

describe('the black boxes over a page', () => {
  // Each character 10 wide, on one line at y = 100 of a canvas, where y grows downwards.
  const item = (str: string, start: number, x: number): DrawnItem =>
    ({ str, start, end: start + str.length, rtl: false, tx: [10, 0, 0, -10, x, 100], width: str.length * 10 })
  // The letters drawn: `text` from x, each 10 wide, "W" twice as wide.
  const drawn = (text: string, x: number): Glyph[] => {
    const out: Glyph[] = []
    for (const letter of text) {
      const width = letter === 'W' ? 20 : 10
      if (letter !== ' ') out.push({ text: letter, x, y: 100, endX: x + width, endY: 100, invisible: false })
      x += width
    }
    return out
  }

  it('cover every letter of a hidden stretch, where it is drawn, across the pieces of a line', () => {
    // "W" letters push the rest of the line further than their count says.
    const items = [{ ...item('WWW def ', 0, 0), width: 110 }, item('ghi jkl', 8, 110)]
    const boxes = coverBoxes(items, [{ start: 4, end: 11 }], [...drawn('WWW def ', 0), ...drawn('ghi jkl', 110)])
    expect(boxes).toHaveLength(2)
    expect(boxes[0].x).toBeLessThanOrEqual(70)
    expect(boxes[0].x).toBeGreaterThan(50)
    expect(boxes[0].x + boxes[0].w).toBeGreaterThanOrEqual(100)
    expect(boxes[1].x).toBeLessThanOrEqual(110)
    expect(boxes[1].x + boxes[1].w).toBeGreaterThanOrEqual(140)
    expect(boxes[1].x + boxes[1].w).toBeLessThan(160)
    for (const b of boxes) {
      expect(b.y).toBeLessThan(92)
      expect(b.y + b.h).toBeGreaterThan(101)
    }
  })

  it('cover the whole piece when its letters can\'t be told apart', () => {
    const boxes = coverBoxes([item('abc def', 0, 0)], [{ start: 4, end: 7 }], drawn('abc', 0))
    expect(boxes).toEqual([{ x: 0, y: 88.5, w: 70, h: 14.5 }])
  })

  it('leave the rest of the page alone', () => {
    expect(coverBoxes([item('abc', 0, 0)], [{ start: 10, end: 20 }], drawn('abc', 0))).toEqual([])
  })
})

describe('the letters of a PDF page', () => {
  const OPS = { beginText: 1, setFont: 2, setTextMatrix: 3, showText: 4, setCharSpacing: 5, endText: 6 }
  const glyph = (unicode: string, width: number) => ({ unicode, width, isSpace: unicode === ' ' })

  it('are placed by their widths, spacing and adjustments, as drawn', () => {
    const list = {
      fnArray: [OPS.beginText, OPS.setFont, OPS.setTextMatrix, OPS.setCharSpacing, OPS.showText],
      argsArray: [null, ['f1', 10], [1, 0, 0, 1, 100, 500], [1], [[glyph('a', 500), -200, glyph('b', 1000)]]]
    }
    // A page of 600×800 points drawn at twice the size.
    const out = pageGlyphs(list, OPS, () => ({ fontMatrix: [0.001, 0, 0, 0.001, 0, 0] }), [2, 0, 0, -2, 0, 1600])
    expect(out.map((g) => [g.text, g.x, g.endX, g.y])).toEqual([['a', 200, 210, 600], ['b', 216, 236, 600]])
  })
})
