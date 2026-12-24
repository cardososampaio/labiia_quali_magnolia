/**
 * What leaves the program for people to read, with the sensitive passages
 * and the terms of the list hidden: exports, reports and figures. One
 * OutputMask serves one export; it is made from a snapshot of what is marked,
 * so it works the same in the windows that don't hold the project.
 *
 * - A passage of a document is cut where it is (by its positions), before it
 *   goes into a page, a table or an analysis.
 * - Whatever else is text (names, descriptions, memos, headings) has the
 *   terms replaced, and the copies of sensitive passages quoted in it.
 * - The finished page, drawing or table passes over once more (markup, csv),
 *   so that a name in a corner nobody thought of doesn't leave.
 *
 * Line breaks are kept, so that lines and timestamps stay where they were.
 */
import type {
  AnalysisInitData, PlainTextSelection, QueryResult, SurveyData, SurveyFormatData, TextSource
} from '../../models/types'
import { buildCellText } from '../../utils/survey/cell-text'
import { codePoints } from '../text-match/positions'
import { copyFinder } from './ai'
import { MASK, Masker, type HiddenSpan, type MaskPlace } from './mask'
import type { MaskSnapshot } from './snapshot'

/** A text with what is hidden taken out, and where its positions went. */
export interface Mapped {
  text: string
  /** A position of the original (code points) in the masked text. One that
   *  falls inside a hidden stretch goes to its start or its end. */
  at(position: number, edge: 'start' | 'end'): number
}

interface Cut { start: number; end: number; outStart: number; outEnd: number }

/** Tags that don't part the words around them. */
const INLINE_TAG = /^<\/?(?:a|abbr|b|bdi|bdo|code|del|em|font|i|ins|kbd|mark|q|s|small|span|strong|sub|sup|tspan|u)\b/i

const same = (text: string): Mapped => ({ text, at: (p) => p })

function applySpans(text: string, spans: readonly HiddenSpan[]): Mapped {
  if (spans.length === 0) return same(text)
  const points = codePoints(text)
  const out: string[] = []
  const cuts: Cut[] = []
  let from = 0
  let length = 0
  for (const s of spans) {
    out.push(points.slice(from, s.start))
    length += s.start - from
    const hidden = points.slice(s.start, s.end)
    const breaks = hidden.split('\n').length - 1
    const shown = s.text + '\n'.repeat(breaks)
    const size = Array.from(shown).length
    cuts.push({ start: s.start, end: s.end, outStart: length, outEnd: length + size })
    out.push(shown)
    length += size
    from = s.end
  }
  out.push(points.slice(from, points.length))
  return {
    text: out.join(''),
    at(position, edge) {
      let lo = 0
      let hi = cuts.length
      while (lo < hi) {
        const mid = (lo + hi) >> 1
        if (cuts[mid].start < position) lo = mid + 1
        else hi = mid
      }
      if (lo === 0) return position
      const cut = cuts[lo - 1]
      if (position >= cut.end) return cut.outEnd + (position - cut.end)
      return edge === 'start' ? cut.outStart : cut.outEnd
    }
  }
}

/** Overlapping stretches become one; a term inside a longer one adds nothing. */
function merged(spans: HiddenSpan[]): HiddenSpan[] {
  const out: HiddenSpan[] = []
  for (const s of spans.sort((a, b) => a.start - b.start || b.end - a.end)) {
    const last = out[out.length - 1]
    if (last && s.start < last.end) {
      if (s.end > last.end) {
        last.end = s.end
        last.text = MASK
      }
    } else out.push({ ...s })
  }
  return out
}

/** The stretches emptied character by character: every position stays, and
 *  what counts words finds none there. */
function emptied(text: string, spans: readonly HiddenSpan[]): string {
  if (spans.length === 0) return text
  const points = codePoints(text)
  const out: string[] = []
  let from = 0
  for (const s of spans) {
    out.push(points.slice(from, s.start), points.slice(s.start, s.end).replace(/[^\r\n]/gu, ' '))
    from = s.end
  }
  out.push(points.slice(from, points.length))
  return out.join('')
}

/** How an analysis' data is masked: `cut` puts the mark in place of what is
 *  hidden and moves the positions with it; `empty` leaves a gap of the same
 *  length, for what counts words. */
export type DataMode = 'cut' | 'empty'

type Cell = { respondentId: string; questionId: string }
const placeKey = (p: MaskPlace): string => (p.cell ? `${p.sourceGuid}\n${p.cell.respondentId}\n${p.cell.questionId}` : p.sourceGuid)

const decode = (s: string): string =>
  s.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos|nbsp);/gi, (whole, name: string) => {
    const n = name.toLowerCase()
    if (n[0] === '#') {
      const code = n[1] === 'x' ? parseInt(n.slice(2), 16) : parseInt(n.slice(1), 10)
      return code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole
    }
    return n === 'amp' ? '&' : n === 'lt' ? '<' : n === 'gt' ? '>' : n === 'quot' ? '"' : n === 'apos' ? "'" : '\u00a0'
  })
const encode = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

export class OutputMask {
  private readonly masker: Masker
  private readonly copies: (text: string) => [number, number][]
  private readonly freed = new Map<string, string>()
  private readonly places = new Map<string, Mapped>()
  private readonly wholes = new Map<string, HiddenSpan[]>()
  private readonly datas = new WeakMap<AnalysisInitData, Map<DataMode, AnalysisInitData>>()

  constructor(readonly snapshot: MaskSnapshot) {
    this.masker = new Masker(snapshot)
    this.copies = copyFinder(snapshot.copies)
  }

  /** False when there is nothing to hide. */
  get active(): boolean {
    return this.masker.active
  }

  /** The codes whose passages are hidden. */
  get sensitive(): ReadonlySet<string> {
    return this.masker.sensitive
  }

  // ── Loose texts ──

  /** A text that isn't at a place of a document: a name, a note, a heading. */
  free = (text: string): string => {
    if (!text) return text
    let out = this.freed.get(text)
    if (out === undefined) {
      // No document has this name, so only the terms and the quoted copies apply.
      out = applySpans(text, this.spans({ sourceGuid: '' }, text)).text
      if (this.freed.size < 50_000) this.freed.set(text, out)
    }
    return out
  }

  /** A suggested file name. */
  fileName = (name: string): string => this.free(name)

  // ── Texts at a place ──

  /** What is hidden in `text`, which starts at `start` in its document (or answer). */
  spans(place: MaskPlace, text: string, start = 0): HiddenSpan[] {
    const excerpt = this.ofWhole(place, text, start)
    if (excerpt) return excerpt
    const marked = this.masker.spans(place, text, start)
    const copied = this.copies(text).map(([from, to]) => ({ start: from, end: to, text: MASK }))
    return copied.length ? merged([...marked, ...copied]) : marked
  }

  /** What is hidden in an excerpt of a place's text, found in the whole of
   *  it: a name cut in two by the excerpt is still hidden. Null when `text`
   *  is not an excerpt of a known text. */
  private ofWhole(place: MaskPlace, text: string, start: number): HiddenSpan[] | null {
    const key = placeKey(place)
    const full = this.snapshot.texts?.[key]
    if (full === undefined || full === text) return null
    const points = codePoints(full)
    const length = codePoints(text).length
    if (points.slice(start, start + length) !== text) return null
    let whole = this.wholes.get(key)
    if (!whole) this.wholes.set(key, (whole = this.spans(place, full, 0)))
    return whole
      .filter((s) => s.start < start + length && s.end > start)
      .map((s) => ({ start: Math.max(0, s.start - start), end: Math.min(length, s.end - start), text: s.text }))
  }

  mapped(place: MaskPlace, text: string, start = 0): Mapped {
    return applySpans(text, this.spans(place, text, start))
  }

  text(place: MaskPlace, text: string, start = 0): string {
    return this.mapped(place, text, start).text
  }

  /** Consecutive pieces of one text (before, the passage, after), the first
   *  one starting at `start`: a name cut in two by the pieces is still found. */
  pieces(place: MaskPlace, pieces: readonly string[], start: number): string[] {
    const whole = this.mapped(place, pieces.join(''), start)
    const points = codePoints(whole.text)
    let at = 0
    let from = 0
    return pieces.map((piece, i) => {
      at += Array.from(piece).length
      const to = i === pieces.length - 1 ? points.length : whole.at(at, 'end')
      const out = points.slice(from, to)
      from = Math.max(from, to)
      return out
    })
  }

  /** Whether any of a stretch is sensitive. */
  hides(place: MaskPlace, start: number, end: number): boolean {
    return this.masker.hides(place, start, end)
  }

  /** Every sensitive mark of a document: of its text, of an area, of a stretch of time. */
  marks(sourceGuid: string): readonly PlainTextSelection[] {
    return this.masker.hiddenSelections(sourceGuid)
  }

  /** The sensitive stretches of a document's (or an answer's) text. */
  ranges(place: MaskPlace): HiddenSpan[] {
    return this.masker.ranges(place)
  }

  private placed(place: MaskPlace, text: string): Mapped {
    const key = placeKey(place)
    let out = this.places.get(key)
    if (!out) this.places.set(key, (out = this.mapped(place, text)))
    return out
  }

  /** Codings of a document (or of its answers) at their places in the masked
   *  texts. A passage's name is the beginning of its text, so it is masked too. */
  private selections(sourceGuid: string, list: readonly PlainTextSelection[], textOf: (cell?: Cell) => string): PlainTextSelection[] {
    return list.map((s) => {
      const out = { ...s, name: this.label(sourceGuid, s) }
      if (s.endPosition > s.startPosition) {
        const map = this.placed({ sourceGuid, cell: s.surveyCell }, textOf(s.surveyCell))
        out.startPosition = map.at(s.startPosition, 'start')
        out.endPosition = map.at(s.endPosition, 'end')
      }
      return out
    })
  }

  /** A passage's name, which is the beginning of its text (often cut short, so
   *  that no search for the whole passage would find it). */
  label(sourceGuid: string, selection: PlainTextSelection): string | undefined {
    if (!selection.name) return selection.name
    const marked = this.marks(sourceGuid).some((m) => m.guid === selection.guid)
      || (selection.endPosition > selection.startPosition
        && this.hides({ sourceGuid, cell: selection.surveyCell }, selection.startPosition, selection.endPosition))
    return marked ? MASK : this.free(selection.name)
  }

  /** Whether a clipping of a document's page or picture must be left out: its
   *  words can't be cut from it. A picture's words can't be told apart, so
   *  only a sensitive mark leaves it out; a PDF's page is also left out when
   *  there are terms to hide. */
  hidesPicture(sourceGuid: string, pdf: boolean): boolean {
    return this.marks(sourceGuid).length > 0 || (pdf && this.snapshot.redaction.terms.length > 0)
  }

  // ── Project pieces ──

  codes = <T extends { name: string; description?: string; children?: T[] }>(codes: readonly T[]): T[] =>
    codes.map((c) => ({
      ...c,
      name: this.free(c.name),
      ...(c.description === undefined ? {} : { description: this.free(c.description) }),
      ...(c.children ? { children: this.codes(c.children) } : {})
    }))

  /** A survey with its answers, names and questions masked. */
  survey(sourceGuid: string, survey: SurveyData): SurveyData {
    const open = new Set(survey.questions.filter((q) => q.type === 'open-ended').map((q) => q.id))
    const values = (record: Record<string, string>) => Object.fromEntries(Object.entries(record ?? {}).map(([k, v]) => [k, this.free(v)]))
    return {
      ...survey,
      name: this.free(survey.name),
      columns: (survey.columns ?? []).map((c) => ({
        ...c, rawHeader: this.free(c.rawHeader), rawSubhead: this.free(c.rawSubhead),
        cleanHeader: this.free(c.cleanHeader), cleanSubhead: this.free(c.cleanSubhead)
      })),
      questions: survey.questions.map((q) => ({
        ...q, text: this.free(q.text), rawText: this.free(q.rawText),
        columns: (q.columns ?? []).map((c) => ({ ...c, optionLabel: this.free(c.optionLabel) }))
      })),
      respondents: survey.respondents.map((r) => ({
        ...r,
        displayName: this.free(r.displayName),
        ...(r.rawRespondentId === undefined ? {} : { rawRespondentId: this.free(r.rawRespondentId) }),
        metadata: values(r.metadata),
        answers: Object.fromEntries(Object.entries(r.answers).map(([questionId, answer]) => {
          if (!open.has(questionId)) return [questionId, Array.isArray(answer) ? answer.map(this.free) : this.free(answer)]
          // Positions of a coding are in the text shown: the cleaned one.
          const masked = this.text({ sourceGuid, cell: { respondentId: r.id, questionId } }, buildCellText(answer))
          return [questionId, Array.isArray(answer) ? masked.split('\n') : masked]
        }))
      }))
    }
  }

  /** A document as it may be shown: its text, its codings at their places in
   *  it, and a survey's answers. Pages, images and recordings are not here:
   *  whoever draws them paints over them. */
  source(source: TextSource, content: string): { source: TextSource; content: string } {
    const survey = (source.formatData as SurveyFormatData | undefined)?.survey
    const textOf = (cell?: Cell): string => {
      if (!cell) return content
      const answer = survey?.respondents.find((r) => r.id === cell.respondentId)?.answers[cell.questionId]
      return answer === undefined ? '' : buildCellText(answer)
    }
    const note = source.formatData as { title?: string } | undefined
    const formatData = survey
      ? { ...source.formatData, rawCsv: '', survey: this.survey(source.guid, survey) }
      : typeof note?.title === 'string' ? { ...source.formatData, title: this.free(note.title) } : source.formatData
    return {
      source: {
        ...source,
        name: this.free(source.name),
        selections: this.selections(source.guid, source.selections, textOf),
        ...(formatData ? { formatData: formatData as TextSource['formatData'] } : {})
      },
      content: survey ? '' : this.placed({ sourceGuid: source.guid }, content).text
    }
  }

  /** A query's result: the passage and what surrounds it, cut where hidden. */
  result = (r: QueryResult): QueryResult => {
    const place = { sourceGuid: r.sourceGuid, cell: r.surveyCell }
    let { contextBefore: before, matchedText: text, contextAfter: after } = r
    if (r.endPosition > r.startPosition) {
      ;[before, text, after] = this.pieces(place, [before, text, after], r.startPosition - Array.from(before).length)
      // A passage wholly inside a longer hidden stretch still says it is hidden.
      if (!text && r.matchedText) text = MASK
    } else {
      // Found by time alone, with no place in the text: hidden if anything
      // sensitive of the recording overlaps it.
      const time = r.timeRange
      const marked = !!time && this.marks(r.sourceGuid).some((s) => s.timeRange && s.timeRange.startTime < time.endTime && s.timeRange.endTime > time.startTime)
      text = marked && text ? MASK : this.free(text)
      before = this.free(before)
      after = this.free(after)
    }
    const hidden = text !== r.matchedText
    return {
      ...r,
      sourceName: this.free(r.sourceName),
      contextBefore: before,
      matchedText: text,
      contextAfter: after,
      matchedCodes: r.matchedCodes.map((c) => ({ ...c, name: this.free(c.name) })),
      ...(r.matchedPattern === undefined ? {} : { matchedPattern: this.free(r.matchedPattern) }),
      ...(r.matchedForm === undefined ? {} : { matchedForm: hidden ? MASK : this.free(r.matchedForm) })
    }
  }

  /** The analyses' data with the documents' texts and every name masked. */
  data<T extends Partial<AnalysisInitData>>(data: T, mode: DataMode): T {
    const key = data as unknown as AnalysisInitData
    let by = this.datas.get(key)
    if (!by) this.datas.set(key, (by = new Map()))
    let out = by.get(mode)
    if (!out) by.set(mode, (out = this.maskData(key, mode)))
    return out as unknown as T
  }

  private maskData(data: AnalysisInitData, mode: DataMode): AnalysisInitData {
    const free = this.free
    const named = <T extends { name: string }>(list: T[]): T[] => list.map((x) => ({ ...x, name: free(x.name) }))
    const out: AnalysisInitData = { ...data }

    const cells = new Map<string, string>()
    for (const [guid, list] of Object.entries(data.surveyCodableCells ?? {})) {
      for (const c of list) cells.set(`${guid}\n${c.respondentId}\n${c.questionId}`, c.text)
    }
    const contents = data.sourceContents ?? {}
    const textOf = (guid: string) => (cell?: Cell): string =>
      (cell ? cells.get(`${guid}\n${cell.respondentId}\n${cell.questionId}`) : contents[guid]) ?? ''
    const codings = (by: Record<string, PlainTextSelection[]>): Record<string, PlainTextSelection[]> =>
      Object.fromEntries(Object.entries(by).map(([guid, list]) => [guid, mode === 'cut'
        ? this.selections(guid, list, textOf(guid))
        : list.map((s) => (s.name ? { ...s, name: this.label(guid, s) } : s))]))
    const masked = (place: MaskPlace, text: string): string =>
      mode === 'cut' ? this.placed(place, text).text : emptied(text, this.spans(place, text))

    if (data.sources) {
      // Two names that had to be masked may read alike: the number tells them apart.
      out.sources = data.sources.map((s, i) => {
        const name = free(s.name)
        return {
          ...s,
          name: name === s.name ? name : `${name} (${i + 1})`,
          ...(s.location ? { location: { ...s.location, name: free(s.location.name) } } : {})
        }
      })
    }
    if (data.folders) out.folders = named(data.folders)
    if (data.codes) out.codes = data.codes.map((c) => ({ ...c, name: free(c.name), ...(c.description === undefined ? {} : { description: free(c.description) }) }))
    if (data.tags) out.tags = data.tags.map((t) => ({ ...t, name: free(t.name), ...(t.value === undefined ? {} : { value: free(t.value) }) }))
    if (data.categories) out.categories = data.categories.map((c) => ({ ...c, name: free(c.name), ...(c.listOptions ? { listOptions: c.listOptions.map(free) } : {}) }))
    if (data.sourceContents) {
      const surveys = new Set((data.sources ?? []).filter((s) => s.sourceType === 'survey').map((s) => s.guid))
      // A survey's raw table is never what is read: its answers are.
      out.sourceContents = Object.fromEntries(Object.entries(data.sourceContents).map(([guid, text]) =>
        [guid, surveys.has(guid) ? '' : masked({ sourceGuid: guid }, text)]))
    }
    if (data.sourceSelections) out.sourceSelections = codings(data.sourceSelections)
    if (data.surveyCodableCells) {
      out.surveyCodableCells = Object.fromEntries(Object.entries(data.surveyCodableCells).map(([guid, list]) =>
        [guid, list.map((c) => ({ ...c, text: masked({ sourceGuid: guid, cell: c }, c.text) }))]))
    }
    if (data.surveyEntityLabels) {
      const all = (map: Record<string, string>) => Object.fromEntries(Object.entries(map).map(([id, text]) => [id, free(text)]))
      out.surveyEntityLabels = Object.fromEntries(Object.entries(data.surveyEntityLabels).map(([guid, l]) =>
        [guid, { respondents: all(l.respondents), questions: all(l.questions) }]))
    }
    if (data.labiia) {
      out.labiia = {
        ...data.labiia,
        cases: data.labiia.cases.map((c) => ({ ...c, name: free(c.name), aliases: c.aliases.map(free) })),
        caseSelections: codings(data.labiia.caseSelections)
      }
    }
    if (data.savedQueries) out.savedQueries = named(data.savedQueries)
    if (data.savedAnalyses) out.savedAnalyses = named(data.savedAnalyses)
    return out
  }

  // ── Finished files ──

  /** A finished page or drawing (HTML, SVG): its text and what reads in its
   *  place. Tags, styles and the pictures inside are left as they are. */
  markup(source: string): string {
    const parts = source.split(/(<!--[\s\S]*?-->|<(?:style|script)\b[^>]*>[\s\S]*?<\/(?:style|script)\s*>|<[^>]*>)/i)
    const replaced = (raw: string): string => {
      const text = decode(raw)
      const out = this.free(text)
      return out === text ? raw : encode(out)
    }
    const across = this.acrossTags(parts)
    return parts.map((part, i) => {
      if (i % 2 === 0) {
        if (!part.trim()) return part
        const spans = across.get(i)
        if (!spans) return replaced(part)
        const text = decode(part)
        const own = this.spans({ sourceGuid: '' }, text)
        return encode(applySpans(text, merged([...own.map((s) => ({ ...s })), ...spans])).text)
      }
      if (/^<(?:!--|style|script)/i.test(part)) return part
      return part.replace(/(\s(?:alt|title|aria-label)=")([^"]*)"/gi, (_, lead: string, value: string) => `${lead}${replaced(value)}"`)
    }).join('')
  }

  /**
   * What is hidden in the page read as a whole: a name with part of it in bold,
   * or a passage quoted over several paragraphs, is in no single piece of text.
   * The stretches of each piece (by its index in `parts`), where they cross
   * from one piece into another; the first piece gets the mark, the others
   * lose their share of it.
   */
  private acrossTags(parts: readonly string[]): Map<number, HiddenSpan[]> {
    const nodes: { index: number; start: number; end: number }[] = []
    let whole = ''
    let length = 0
    let apart = false
    for (let i = 0; i < parts.length; i++) {
      if (i % 2) {
        // Words on either side of anything but an inline tag don't run together.
        if (!INLINE_TAG.test(parts[i])) apart = true
        continue
      }
      if (!parts[i]) continue
      const text = decode(parts[i])
      if (apart && whole) {
        whole += '\n'
        length++
      }
      apart = false
      const size = codePoints(text).length
      nodes.push({ index: i, start: length, end: length + size })
      whole += text
      length += size
    }
    const out = new Map<number, HiddenSpan[]>()
    let node = 0
    for (const span of this.spans({ sourceGuid: '' }, whole)) {
      while (node < nodes.length && nodes[node].end <= span.start) node++
      // Wholly inside one piece: that piece finds it by itself.
      if (node < nodes.length && span.end <= nodes[node].end) continue
      let first = true
      for (let i = node; i < nodes.length && nodes[i].start < span.end; i++) {
        const { index, start, end } = nodes[i]
        const from = Math.max(span.start, start)
        const to = Math.min(span.end, end)
        if (to <= from) continue
        const list = out.get(index) ?? []
        list.push({ start: from - start, end: to - start, text: first ? span.text : '' })
        out.set(index, list)
        first = false
      }
    }
    return out
  }

  /** A finished GEXF network, whose words are also its nodes' identifiers:
   *  two that are masked alike stay two nodes. */
  gexf(source: string): string {
    const names = new Map<string, string>()
    const taken = new Set<string>()
    for (const m of source.matchAll(/<node\b[^>]*?\sid="([^"]*)"/g)) {
      const word = decode(m[1])
      const base = this.free(word)
      let name = base
      for (let n = 2; taken.has(name); n++) name = `${base} (${n})`
      taken.add(name)
      names.set(m[1], encode(name))
    }
    return source.replace(/\s(id|label|source|target)="([^"]*)"/g, (whole, attribute: string, value: string) => {
      const name = names.get(value)
      return name === undefined ? whole : ` ${attribute}="${name}"`
    })
  }

  /** A finished CSV: every cell, keeping the file's own separator and quoting. */
  csv(source: string): string {
    const first = source.slice(0, source.indexOf('\n') + 1 || source.length).replace(/"(?:[^"]|"")*"/g, '')
    const count = (c: string) => first.split(c).length - 1
    const delimiter = count(';') > count(',') ? ';' : count('\t') > count(',') ? '\t' : ','
    const bom = source.startsWith('\uFEFF') ? '\uFEFF' : ''
    const text = source.slice(bom.length)
    const field = new RegExp(`("(?:[^"]|"")*"?|[^${delimiter}\\r\\n]*)(${delimiter}|\\r\\n|\\n|\\r|$)`, 'g')
    const out: string[] = [bom]
    for (let m = field.exec(text); m; m = field.exec(text)) {
      const [whole, raw, end] = m
      const quoted = raw.startsWith('"')
      const value = quoted ? raw.slice(1, -1).replace(/""/g, '"') : raw
      const masked = this.free(value)
      if (masked === value) out.push(whole)
      else {
        const quote = quoted || masked.includes(delimiter) || /["\r\n]/.test(masked)
        out.push(quote ? `"${masked.replace(/"/g, '""')}"` : masked, end)
      }
      if (!end) break
    }
    return out.join('')
  }
}
