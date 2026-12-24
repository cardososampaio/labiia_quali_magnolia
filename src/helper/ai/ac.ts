/**
 * The content analysis engine: classifies every unit of the run with the
 * codebook, by majority over independent runs, and writes the results.
 *
 * Steps (each one saved in the run state, so a stopped run resumes where it
 * was):
 * 1. With anonymisation on, the program anonymises `corpus/U.txt` in
 *    chunks of whole units (`anonymize.ts`, shared with the thematic
 *    analysis). From then on the units sent come from
 *    `corpus-anonimizado/U.txt`. The examples of the project's codebook are
 *    passages of the documents too: they go through the same replacement
 *    (`corpus/E.txt`), and the prompt takes them from the anonymised copy.
 * 2. In the AI mode the model writes the codebook (`ac-induce.ts`) and the
 *    system prompt's categories slot is filled with it.
 * 3. Classification in batches of up to `batch` units; a unit taken as a
 *    whole document goes alone in its call. Each batch gets `k` independent
 *    calls, each one a new conversation without tools. Units without a valid
 *    answer are asked again twice, without the ones already answered; still
 *    invalid, they are asked one per call. A unit's categories come from
 *    `vote`. No category is an answer too: a text the codebook does not cover
 *    is neither forced into it nor asked again.
 * 4. Each finished batch adds its lines to `classificacoes.jsonl` and the
 *    state records the next batch: a resumed run never repeats a batch.
 * 5. At the end the program, not the model, writes `classificacoes.csv`,
 *    `livro-de-categorias.md` and `relatorio.md`.
 *
 * The results and the table are written in parts of at most
 * `AC_PART_BYTES` (`classificacoes.jsonl`, `classificacoes-002.jsonl`, ...;
 * each table part with its header row): no part reaches the analysis
 * folder's or the project file's limit per file, so a large corpus never
 * stops the run at the write and every part is saved with the project. A
 * batch rewrites only the parts it changed.
 *
 * What differs from acR is stated in the report (`acDifferences()`). No
 * request carries temperature or other sampling settings: the runs vary
 * because they are independent calls. Nothing here writes to the console,
 * and errors carry codes only.
 */
import { createHash } from 'node:crypto'
import { tx } from './idioma'
import { callRust } from '../protocol'
import {
  agentDeps,
  runAgent,
  type AgentHooks,
  type AgentResult,
  type AgentSpec,
  type AgentState
} from './agent'
import {
  AC_CATEGORIES_SLOT,
  AC_INDUCED_CODEBOOK_FILE,
  categoryList,
  induce,
  parseCodebook,
  type AcCategory
} from './ac-induce'
import { anonymizeCorpus, ANON_INVALID_RETRIES, RunStop, type AnonProgress } from './anonymize'
import { jsonOf, packChunks } from './anonymize-text'
import { ANON_CONTEXT_SHARE, anonymizeBudget } from './budget'
import { APP_NAMES, CONNECTED_APP, isHosted, isStarted } from './providers/hosted'
import { AuthError, ContextError, LimitError, ProviderError, safeCode } from './providers/errors'
import type { Turn } from './providers/types'
import type { RunSpec } from './run'
import { normalizePath } from './tools'
import { partName, splitParts } from './parts'
import type { Count, ProgressNote } from './progress-detail'

export { parseNames, type AnonName } from './anonymize-text'
export { partName, splitParts } from './parts'

export interface AcRunSpec {
  mode: 'project' | 'ai'
  multilabel: boolean
  k: 3
  batch: 20
  system: string
  question: string
}

export type UnitStatus = 'ok' | 'sem_categoria' | 'sem_maioria' | 'resposta_invalida' | 'estouro_contexto' | 'limite_taxa' | 'timeout' | 'erro_servidor'

export interface UnitResult {
  unitId: string
  categories: string[]
  confidence: number
  reasoning: string
  status: UnitStatus
  votes: string[][]
}

/** One unit of `programa/unidades.jsonl` with its text from the unit corpus. */
export interface AcUnit {
  unitId: string
  sourceGuid: string
  start: number
  end: number
  surveyCell?: { respondentId: string; questionId: string }
  cut?: true
  whole?: true
  text: string
}

/** A pilot unit's single answer (AI mode). */
export interface PilotLine {
  unitId: string
  categories: string[]
  reasoning: string
  status: 'ok' | 'resposta_invalida'
}

export type AcPhase = 'anonymize' | 'induce' | 'pilot' | 'review' | 'classify' | 'write'

/** Where a content analysis run is, kept in the run state; the
 *  anonymisation's own fields come from `AnonProgress`. */
export interface AcProgress extends AnonProgress {
  phase: AcPhase
  /** The conversation of the agent step in progress (the codebook). */
  agent?: AgentState
  /** Times the codebook went back to the model to be fixed. */
  fixes?: number
  pilotUnits?: number
  /** The first batch not yet in `classificacoes.jsonl`. */
  nextBatch?: number
  /** Who classified, when an AI app did it: its name and, for each round,
   *  the conversations that answered it. */
  app?: AcApp
}

export interface AcApp {
  clients: string[]
  rounds: Record<string, string[]>
}

/** Whether no conversation answered more than one round. */
export function roundsApart(app: AcApp): boolean {
  const all = Object.values(app.rounds).flat()
  return new Set(all).size === all.length
}

/** The run state of a content analysis: the agent state fields the run
 *  loop reads, and the progress of the steps. */
export type AcState = AgentState & { ac?: AcProgress }

export const AC_UNITS_FILE = 'programa/unidades.jsonl'
export const AC_CODEBOOK_FILE = 'programa/livro-de-categorias.json'
export const AC_CORPUS_FILE = 'corpus/U.txt'
export const AC_ANONYMIZED_CORPUS_FILE = 'corpus-anonimizado/U.txt'
/** The project codebook's examples of an anonymised run, and whose they are. */
export const AC_EXAMPLES_FILE = 'corpus/E.txt'
export const AC_ANONYMIZED_EXAMPLES_FILE = 'corpus-anonimizado/E.txt'
export const AC_EXAMPLES_INDEX = 'programa/exemplos.json'
export const AC_RESULTS_FILE = 'classificacoes.jsonl'
export const AC_TABLE_FILE = 'classificacoes.csv'
export const AC_CODEBOOK_MD = 'livro-de-categorias.md'
export const AC_REPORT_FILE = 'relatorio.md'
const MANIFEST_FILE = 'labiia-manifesto.json'
/** Largest part of the results or the table, in bytes: under the 5 MB the
 *  analysis folder takes per file and the project file packs per file. */
export const AC_PART_BYTES = 4 * 1024 * 1024

/** New tries of a call whose answer is invalid (the same as the anonymisation's). */
export const AC_INVALID_RETRIES = ANON_INVALID_RETRIES
/** Share of the model's context one anonymisation chunk may fill. */
export const AC_ANON_CONTEXT_SHARE = ANON_CONTEXT_SHARE

export const ACR_VERSION = '0.6.1'
export const ACR_COMMIT = '46f6bf9bfc1cfd28a828b9a4279160cfa0e26576'

/** What this program does differently from acR, stated in every report. */
export const acDifferences = (independent = true): string[] => [
  independent
    ? tx('categoria final por maioria de 3 rodadas independentes; sem maioria (1-1-1), a unidade fica `sem_maioria` e não vira proposta;')
    : tx('categoria final por maioria de 3 rodadas; sem maioria (1-1-1), a unidade fica `sem_maioria` e não vira proposta;'),
  tx('texto que não cabe em nenhuma categoria não é forçado a uma: com essa resposta em pelo menos 2 das 3 rodadas, a unidade fica `sem_categoria` e não vira proposta;'),
  tx('categorias múltiplas: fica a categoria que aparece em pelo menos 2 das 3 rodadas (regra nossa);'),
  tx('lotes de até 20 parágrafos por chamada;'),
  independent ? tx('sem temperatura; a variação vem de chamadas independentes;') : tx('sem temperatura; uma mesma conversa pode ter repetido as próprias respostas;'),
  tx('categoria devolvida fora do livro conta como `resposta_invalida`;'),
  tx('o peso não é usado (todas as categorias com peso 1).')
]

const STATUSES: UnitStatus[] = ['ok', 'sem_categoria', 'sem_maioria', 'resposta_invalida', 'estouro_contexto', 'limite_taxa', 'timeout', 'erro_servidor']

// ---------------------------------------------------------------- the spec

/** The `ac` block of a run spec, rebuilt from its known fields. */
export function parseAcSpec(raw: unknown): AcRunSpec {
  const a = (raw ?? {}) as Record<string, unknown>
  const bad = (field: string): never => {
    throw new Error(`invalid-run-spec: ac.${field}`)
  }
  if (a.mode !== 'project' && a.mode !== 'ai') bad('mode')
  if (typeof a.multilabel !== 'boolean') bad('multilabel')
  if (a.k !== 3) bad('k')
  if (a.batch !== 20) bad('batch')
  if (typeof a.system !== 'string' || !a.system.trim()) bad('system')
  if (typeof a.question !== 'string') bad('question')
  return {
    mode: a.mode as AcRunSpec['mode'],
    multilabel: a.multilabel as boolean,
    k: 3,
    batch: 20,
    system: a.system as string,
    question: a.question as string
  }
}

// ---------------------------------------------------------------- the vote

const round2 = (x: number): number => Math.round(x * 100) / 100

/**
 * The categories of one unit from its runs (`null`: a run with no valid
 * answer, which does not vote).
 * - Fewer than 2 valid runs: `resposta_invalida`.
 * - No category in at least 2 runs: `sem_categoria`, with confidence votes ÷
 *   runs.
 * - One category: 2 or 3 equal votes win, with confidence votes ÷ runs;
 *   all different is `sem_maioria`, without a category.
 * - Several categories: every category in at least 2 runs stays; the
 *   confidence is the mean of votes ÷ runs over those; none stays is
 *   `sem_maioria`.
 */
export function vote(
  runs: (string[] | null)[],
  multilabel: boolean
): { categories: string[]; confidence: number; status: 'ok' | 'sem_categoria' | 'sem_maioria' | 'resposta_invalida' } {
  const valid = runs.filter((r): r is string[] => r !== null)
  if (valid.length < 2) return { categories: [], confidence: 0, status: 'resposta_invalida' }
  const total = runs.length
  const none = valid.filter((r) => !r.length).length
  if (none >= 2) return { categories: [], confidence: round2(none / total), status: 'sem_categoria' }
  const counts = new Map<string, number>()
  for (const run of valid) {
    const cats = multilabel ? [...new Set(run)] : run.slice(0, 1)
    for (const c of cats) counts.set(c, (counts.get(c) ?? 0) + 1)
  }
  const top = Math.max(0, ...counts.values())
  if (!multilabel) {
    const winner = [...counts].find(([, n]) => n === top && n >= 2)
    if (!winner) return { categories: [], confidence: round2(top / total), status: 'sem_maioria' }
    return { categories: [winner[0]], confidence: round2(winner[1] / total), status: 'ok' }
  }
  const kept = [...counts].filter(([, n]) => n >= 2)
  if (!kept.length) return { categories: [], confidence: round2(top / total), status: 'sem_maioria' }
  const mean = kept.reduce((sum, [, n]) => sum + n / total, 0) / kept.length
  return { categories: kept.map(([c]) => c), confidence: round2(mean), status: 'ok' }
}

// ---------------------------------------------------------------- the files

const MARKER = /^\[U\d+\]$/
const ESCAPED_MARKER = /^ +\[U\d+\]$/

/**
 * The units' texts from `corpus/U.txt` (or its anonymised copy), as the
 * window writes it: a unit starts at a line that is exactly `[U<n>]`; the
 * blank line before each marker and the file's final line break are
 * separators; a text line that would read as a marker carries one extra
 * leading space.
 */
export function parseUnitCorpus(text: string): Map<string, string> {
  const lines = text.replace(/\r\n?/g, '\n').split('\n')
  if (lines.length && lines[lines.length - 1] === '') lines.pop()
  const out = new Map<string, string>()
  let id: string | null = null
  let body: string[] = []
  const close = (separated: boolean): void => {
    if (id === null) return
    if (separated && body.length && body[body.length - 1] === '') body.pop()
    out.set(id, body.map((l) => (ESCAPED_MARKER.test(l) ? l.slice(1) : l)).join('\n'))
  }
  for (const line of lines) {
    if (MARKER.test(line)) {
      close(true)
      id = line.slice(1, -1)
      body = []
    } else if (id !== null) {
      body.push(line)
    }
  }
  close(false)
  return out
}

const EXAMPLE_HEAD = /^ {2}(?:Exemplos (?:positivos|negativos)|Ejemplos (?:positivos|negativos)|(?:Positive|Negative) examples):$/
const EXAMPLE_LINE = /^ {4}- ".*"$/

/** A system prompt without the examples of its categories: those of a run
 *  started before the examples were anonymised are original passages. */
export function withoutExamples(system: string): string {
  return system
    .split('\n')
    .filter((l) => !EXAMPLE_HEAD.test(l) && !EXAMPLE_LINE.test(l))
    .join('\n')
}

/** The codebook with its examples read from their anonymised copy. */
export function withAnonymizedExamples(categories: AcCategory[], index: string, corpus: string): AcCategory[] {
  const texts = parseUnitCorpus(corpus)
  const entries = JSON.parse(index) as { unitId?: unknown; ref?: unknown; kind?: unknown }[]
  if (!Array.isArray(entries)) throw new Error('invalid-examples')
  const of = (ref: string, kind: string): string[] =>
    entries.filter((e) => e.ref === ref && e.kind === kind).map((e) => texts.get(String(e.unitId))).filter((t): t is string => !!t)
  return categories.map((c) => ({ ...c, examplesPos: of(c.ref, 'pos'), examplesNeg: of(c.ref, 'neg') }))
}

function parseUnits(text: string, texts: Map<string, string>): AcUnit[] {
  const units: AcUnit[] = []
  for (const raw of text.split('\n')) {
    if (!raw.trim()) continue
    const u = JSON.parse(raw) as Record<string, unknown>
    if (typeof u.unitId !== 'string' || typeof u.sourceGuid !== 'string') throw new Error('invalid-units')
    if (typeof u.start !== 'number' || typeof u.end !== 'number') throw new Error('invalid-units')
    const unitText = texts.get(u.unitId)
    if (unitText === undefined) throw new Error('unit-text-missing')
    const unit: AcUnit = { unitId: u.unitId, sourceGuid: u.sourceGuid, start: u.start, end: u.end, text: unitText }
    const cell = u.surveyCell as AcUnit['surveyCell'] | undefined
    if (cell && typeof cell.respondentId === 'string' && typeof cell.questionId === 'string') {
      unit.surveyCell = { respondentId: cell.respondentId, questionId: cell.questionId }
    }
    if (u.cut === true) unit.cut = true
    if (u.whole === true) unit.whole = true
    units.push(unit)
  }
  return units
}

/** Batches of up to `size` units in order; a whole-document unit is a batch
 *  of its own, as the estimate counts it. */
export function planBatches(units: AcUnit[], size: number): AcUnit[][] {
  const batches: AcUnit[][] = []
  let current: AcUnit[] = []
  for (const u of units) {
    if (u.whole) {
      batches.push([u])
      continue
    }
    current.push(u)
    if (current.length === size) {
      batches.push(current)
      current = []
    }
  }
  if (current.length) batches.push(current)
  return batches
}

// ---------------------------------------------------------------- the answers

interface Answer {
  categories: string[]
  reasoning: string
}

function batchMessage(units: AcUnit[]): string {
  const head = units.length === 1 ? tx('Classifique o seguinte texto:') : tx`Classifique cada um dos ${units.length} textos a seguir:`
  return [head, ...units.map((u) => tx`Texto ${u.unitId}:\n---\n${u.text}\n---`)].join('\n\n')
}

/**
 * The valid answers of a reply, by unit. An entry is valid when it names a
 * unit of the call and its categories are all refs of the codebook: one
 * exactly, or at least one with several allowed. An empty list is valid too:
 * no category fits the text. A category outside the codebook makes that entry
 * invalid.
 */
export function parseAnswers(content: string, unitIds: string[], refs: Set<string>, multilabel: boolean): Map<string, Answer> {
  const out = new Map<string, Answer>()
  let data = jsonOf(content)
  if (data && typeof data === 'object' && !Array.isArray(data)) data = [data]
  if (!Array.isArray(data)) return out
  const wanted = new Set(unitIds)
  for (const item of data) {
    if (!item || typeof item !== 'object') continue
    const e = item as Record<string, unknown>
    let unit = typeof e.unidade === 'string' ? e.unidade.trim().replace(/^\[|\]$/g, '').toUpperCase() : ''
    // A call of one unit answered with one entry: the entry is that unit's.
    if (!wanted.has(unit) && unitIds.length === 1 && data.length === 1) unit = unitIds[0]!
    if (!wanted.has(unit) || out.has(unit)) continue
    const raw = Array.isArray(e.categorias) ? e.categorias : typeof e.categorias === 'string' ? [e.categorias] : null
    if (!raw || raw.some((c) => typeof c !== 'string')) continue
    const categories = [...new Set((raw as string[]).map((c) => c.trim().toUpperCase()))]
    if (categories.some((c) => !refs.has(c))) continue
    if (!multilabel && categories.length > 1) continue
    out.set(unit, { categories, reasoning: typeof e.raciocinio === 'string' ? e.raciocinio.trim() : '' })
  }
  return out
}

// ---------------------------------------------------------------- outputs

const csvCell = (value: string): string => {
  // A text cell starting like a formula is kept as text by spreadsheets.
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe
}

/** Text from the model or a document, made safe for one Markdown line. */
function mdText(text: string): string {
  return text.replace(/\s+/g, ' ').trim().replace(/</g, '&lt;').replace(/\|/g, '\\|')
}

const CSV_HEADER = 'documento,inicio,fim,categoria,confianca,justificativa,status\n'

/** The table's rows, each with its line break, without the header. */
function tableRows(results: UnitResult[], units: Map<string, AcUnit>, categories: Map<string, AcCategory>, names: Map<string, string>): string[] {
  const rows: string[] = []
  for (const r of results) {
    const u = units.get(r.unitId)
    if (!u) continue
    const doc = names.get(u.sourceGuid) || u.sourceGuid
    const cats = r.categories.length ? r.categories : ['']
    for (const c of cats) {
      const name = c ? (categories.get(c)?.name ?? c) : ''
      rows.push([csvCell(doc), String(u.start), String(u.end), csvCell(name), r.confidence.toFixed(2), csvCell(r.reasoning), r.status].join(',') + '\n')
    }
  }
  return rows
}

/**
 * The codebook as Markdown, a result the researcher reads and exports. In
 * the project mode the examples are passages of the project's documents as
 * they are: an anonymised run leaves them out, so no original text ends up
 * among its results. The AI mode's examples come from the sample the model
 * read, which is already anonymised, and stay.
 */
export function codebookMd(categories: AcCategory[], mode: AcRunSpec['mode'], anonymized: boolean): string {
  const withExamples = !(anonymized && mode === 'project')
  const lines = [
    tx('# Livro de categorias'),
    '',
    mode === 'project' ? tx('Categorias tiradas dos códigos do projeto.') : tx('Categorias construídas pela IA a partir de uma amostra do corpus e revistas depois de um piloto.'),
    ''
  ]
  if (!withExamples) lines.push(tx('Os exemplos de cada código ficam de fora deste arquivo: a análise foi anonimizada, e eles são trechos originais dos documentos.'), '')
  for (const c of categories) {
    lines.push(`## ${c.ref}. ${mdText(c.name)}`, '', mdText(c.definition), '')
    if (!withExamples) continue
    if (c.examplesPos.length) lines.push(tx('Exemplos positivos:'), '', ...c.examplesPos.map((e) => `- "${mdText(e)}"`), '')
    if (c.examplesNeg.length) lines.push(tx('Exemplos negativos:'), '', ...c.examplesNeg.map((e) => `- "${mdText(e)}"`), '')
  }
  return lines.join('\n')
}

interface ReportInput {
  spec: RunSpec
  ac: AcRunSpec
  results: UnitResult[]
  units: AcUnit[]
  categories: AcCategory[]
  names: Map<string, string>
  batches: number
  calls: number
  pilotUnits?: number
  app?: AcApp
}

/** What the report says about the app that did the steps. The rounds are only
 *  independent when no conversation did two of them, and that is known. */
function appLines(app: AcApp, service: string): string[] {
  return [
    // The apps the program starts are already named as the service.
    ...(service === CONNECTED_APP ? [tx`- Feita por aplicativo de IA conectado: ${app.clients.map(mdText).join(', ')}`] : []),
    roundsApart(app)
      ? tx('- Independência das rodadas: cada rodada foi feita em conversas próprias, que não viram as respostas das outras')
      : tx('- Independência das rodadas: não garantida. Uma mesma conversa respondeu a mais de uma rodada e pode ter repetido as próprias respostas; leia a confiança com essa reserva')
  ]
}

function reportMd(r: ReportInput): string {
  const docName = (guid: string): string => mdText(r.names.get(guid) || guid)
  const byCategory = new Map<string, number>()
  const byStatus = new Map<UnitStatus, number>()
  for (const res of r.results) {
    byStatus.set(res.status, (byStatus.get(res.status) ?? 0) + 1)
    for (const c of res.categories) byCategory.set(c, (byCategory.get(c) ?? 0) + 1)
  }
  const lines = [
    tx('# Relatório da análise de conteúdo'),
    '',
    tx`- Pergunta de pesquisa: ${mdText(r.ac.question) || tx('(não informada)')}`,
    // The model of an app the researcher works in is chosen there.
    ...(r.spec.main.service === CONNECTED_APP ? [] : [tx`- Serviço e modelo: ${isStarted(r.spec.main.service) ? APP_NAMES[r.spec.main.service] : r.spec.main.service} / ${mdText(r.spec.main.model)}`]),
    tx`- Livro de categorias: ${
      r.ac.mode === 'project'
        ? tx('códigos do projeto')
        : tx`construído pela IA a partir de uma amostra do corpus${r.pilotUnits ? tx` e revisto depois de um piloto de ${r.pilotUnits} unidades` : ''}`
    } (${r.categories.length} categorias)`,
    tx`- Categorias por unidade: ${r.ac.multilabel ? tx('uma ou mais') : tx('exatamente uma')}`,
    r.app && !roundsApart(r.app)
      ? tx`- Unidades: ${r.units.length}, em ${r.batches} lotes de até ${r.ac.batch}; ${r.ac.k} rodadas por lote; ${r.calls} chamadas ao modelo`
      : tx`- Unidades: ${r.units.length}, em ${r.batches} lotes de até ${r.ac.batch}; ${r.ac.k} rodadas independentes por lote; ${r.calls} chamadas ao modelo`,
    ...(r.app ? appLines(r.app, r.spec.main.service) : []),
    tx`- Anonimização: ${
      r.spec.anonymize
        ? tx('o modelo listou os identificadores pessoais a partir do texto original, e as unidades foram enviadas já anonimizadas')
        : tx('não pedida')
    }`,
    '',
    tx('## Unidades por categoria'),
    '',
    tx('| Categoria | Unidades |'),
    '|---|---|',
    ...r.categories.map((c) => `| ${c.ref}. ${mdText(c.name)} | ${byCategory.get(c.ref) ?? 0} |`),
    '',
    tx('## Unidades por situação'),
    '',
    tx('| Situação | Unidades |'),
    '|---|---|',
    ...STATUSES.filter((s) => s === 'ok' || byStatus.has(s)).map((s) => `| ${s} | ${byStatus.get(s) ?? 0} |`),
    ''
  ]
  const cut = r.units.filter((u) => u.cut)
  if (cut.length) {
    lines.push(tx('## Unidades cortadas para o envio'), '')
    lines.push(tx('Estas unidades passavam do tamanho de envio e foram classificadas pelo início do texto; a proposta cobre a unidade inteira.'), '')
    for (const u of cut) lines.push(tx`- ${u.unitId} (${docName(u.sourceGuid)}): classificada pelo início do texto`)
    lines.push('')
  }
  const whole = [...new Set(r.units.filter((u) => u.whole).map((u) => u.sourceGuid))]
  if (whole.length) {
    lines.push(tx('## Documentos analisados inteiros'), '')
    lines.push(tx('Estes PDFs não têm linhas em branco entre parágrafos: cada um foi uma unidade só, enviada sozinha, e a proposta cobre o texto todo.'), '')
    for (const g of whole) lines.push(`- ${docName(g)}`)
    lines.push('')
  }
  lines.push(
    tx('## Método'),
    '',
    tx`Classificação baseada no acR ${ACR_VERSION} (commit \`${ACR_COMMIT}\`), de Anderson Henrique, licença MIT: o pedido de sistema e as situações de cada unidade vêm dele.`,
    '',
    tx('### O que este programa faz diferente do acR'),
    '',
    ...acDifferences(!r.app || roundsApart(r.app)).map((d) => `- ${d}`),
    '',
    tx('## Créditos'),
    '',
    tx`- acR ${ACR_VERSION}, de Anderson Henrique (licença MIT).`,
    tx('- labiia_quali (licença EUPL-1.2), derivado do Magnolia, de Cale Davis.'),
    ''
  )
  return lines.join('\n')
}

// ---------------------------------------------------------------- the run

/** Ends the run from inside a step, with the result the run loop reads. */
const AcStop = RunStop

function isAbort(err: unknown, signal?: AbortSignal): boolean {
  return !!signal?.aborted || (err instanceof Error && err.name === 'AbortError')
}

/** The unit status of a failed call that does not stop the run. */
function failureStatus(err: unknown): UnitStatus {
  if (err instanceof ContextError) return 'estouro_contexto'
  if (err instanceof ProviderError && (err.status === 408 || err.status === 504 || /timeout|timed_out/i.test(err.code ?? ''))) return 'timeout'
  return 'erro_servidor'
}

type RunAnswer = Answer | UnitStatus

const isAnswer = (v: RunAnswer | undefined): v is Answer => typeof v === 'object' && v !== null

/** The content analysis engine (`kind: 'ac'`) the run loop starts and resumes. */
export async function classifyRun(spec: RunSpec, hooks: AgentHooks, resume?: AgentState): Promise<AgentResult> {
  const ac = parseAcSpec(spec.ac)
  const saved = resume as AcState | undefined
  const state: AcState = saved?.ac
    ? structuredClone(saved)
    : {
        turns: [],
        segment: 1,
        idle: 0,
        calls: saved?.calls ?? 0,
        filesWritten: [...(saved?.filesWritten ?? [])],
        ac: { phase: spec.anonymize ? 'anonymize' : ac.mode === 'ai' ? 'induce' : 'classify' }
      }
  const progress = state.ac!
  const files = new Set(state.filesWritten)
  // Every note carries the step in progress, and the units classified once
  // the classification has its list, so the window shows where the run is.
  let unitCount: Count | undefined
  let anonCount: Count | undefined
  const note = (p: ProgressNote): void =>
    hooks.progress({
      ...p,
      phase: progress.phase,
      ...(unitCount ? { units: unitCount } : {}),
      ...(anonCount && progress.phase === 'anonymize' ? { anon: anonCount } : {})
    })

  const finish = (status: AgentResult['status'], error?: string, cause?: Error): AgentResult => ({
    status,
    text: '',
    filesWritten: [...state.filesWritten],
    ...(error !== undefined ? { error } : {}),
    ...(cause ? { cause } : {}),
    calls: state.calls
  })
  const save = async (): Promise<void> => {
    try {
      await hooks.save(structuredClone(state))
    } catch {
      throw new AcStop('error', 'state-save-failed')
    }
  }
  const addFile = (path: string): void => {
    const p = normalizePath(path)
    if (!files.has(p)) {
      files.add(p)
      state.filesWritten.push(p)
    }
  }
  const readText = async (path: string): Promise<string> =>
    (await callRust<{ text: string }>('ai.workspace.readAll', { id: spec.id, path })).text
  /** A file that may not be there; any other failure is one. */
  const readOptional = async (path: string): Promise<string | null> => {
    try {
      return await readText(path)
    } catch (err) {
      if (err instanceof Error && err.message === 'not-found') return null
      throw err
    }
  }
  const writeText = async (path: string, text: string): Promise<void> => {
    await callRust('ai.workspace.write', { id: spec.id, path, text })
    addFile(path)
    note({ calls: state.calls, lastFile: normalizePath(path), activity: { kind: 'write', file: normalizePath(path) } })
  }
  const stopIfAsked = (): void => {
    const stop = hooks.shouldStop()
    if (stop === 'pause') throw new AcStop('paused')
    if (stop === 'cancel') throw new AcStop('cancelled')
  }
  /** The parts of `file` in the folder now, by index (from 0). */
  const existingParts = async (file: string): Promise<Set<number>> => {
    const entries = (await callRust<{ path: string }[]>('ai.workspace.list', { id: spec.id })) ?? []
    const names = new Set(entries.map((e) => normalizePath(e.path)))
    const out = new Set<number>()
    if (names.has(file)) out.add(0)
    for (const name of names) {
      const m = /-(\d{3})(\.[^./]+)?$/.exec(name)
      if (m && partName(file, Number(m[1]) - 1) === name) out.add(Number(m[1]) - 1)
    }
    return out
  }
  /** Writes the parts of `file` that differ from `before`, and empties any
   *  higher part left in the folder, so a reader never takes it for a result. */
  const writeParts = async (file: string, parts: string[], before: string[] = []): Promise<void> => {
    for (const [i, text] of parts.entries()) if (before[i] !== text) await writeText(partName(file, i), text)
    for (const i of await existingParts(file)) if (i >= parts.length) await writeText(partName(file, i), '')
  }
  /** All the parts of `file`, in order, as one text. */
  const readParts = async (file: string): Promise<string> => {
    let text = ''
    for (let i = 0; ; i++) {
      try {
        text += await readText(partName(file, i))
      } catch (err) {
        // The first missing part ends the list; any other failure is one.
        if (i === 0 || !(err instanceof Error && err.message === 'not-found')) throw err
        return text
      }
    }
  }

  /** Runs or resumes one agent conversation as a step of this run. */
  const agentStep = async (agentSpec: AgentSpec, from?: AgentState): Promise<AgentState> => {
    if (!from) delete progress.agent
    // The calls already counted for this conversation are in `state.calls`;
    // anything the program asked in between (the pilot) stays counted.
    const base = state.calls - (from?.calls ?? 0)
    const result = await runAgent(
      agentSpec,
      {
        save: async (s) => {
          progress.agent = s
          state.calls = base + s.calls
          for (const f of s.filesWritten) addFile(f)
          await hooks.save(structuredClone(state))
        },
        shouldStop: () => hooks.shouldStop(),
        progress: (p) => note({ ...p, calls: base + p.calls }),
        ...(hooks.warn ? { warn: hooks.warn } : {}),
        ...(hooks.signal ? { signal: hooks.signal } : {})
      },
      from
    )
    state.calls = base + result.calls
    for (const f of result.filesWritten) addFile(f)
    if (result.status !== 'done') throw new AcStop(result.status, result.error, result.cause)
    return progress.agent ?? from!
  }

  /** The step's agent is over: its conversation is not kept. */
  const nextPhase = async (phase: AcPhase): Promise<void> => {
    progress.phase = phase
    delete progress.agent
    await save()
    note({ calls: state.calls })
  }

  try {
    // 1. Anonymisation, driven by the program.
    if (progress.phase === 'anonymize') {
      const budget = anonymizeBudget(spec.main)
      const examples = await readOptional(AC_EXAMPLES_FILE)
      const chunks = [...anonymizeChunks(await readText(AC_CORPUS_FILE), budget), ...(examples ? anonymizeChunks(examples, budget) : [])]
      anonCount = { done: progress.anonChunk ?? 0, total: chunks.length }
      note({ calls: state.calls, activity: { kind: 'anonymize' } })
      await anonymizeCorpus({
        runId: spec.id,
        kind: 'ac',
        model: spec.main,
        chunks,
        hooks,
        progress,
        counted: () => {
          state.calls += 1
          note({ calls: state.calls })
        },
        chunkDone: (done) => {
          anonCount = { done, total: chunks.length }
          note({ calls: state.calls, activity: { kind: 'anonymize' } })
        },
        save
      })
      await nextPhase(ac.mode === 'ai' ? 'induce' : 'classify')
    }

    const corpus = await readText(spec.anonymize ? AC_ANONYMIZED_CORPUS_FILE : AC_CORPUS_FILE)
    const units = parseUnits(await readText(AC_UNITS_FILE), parseUnitCorpus(corpus))
    const unitById = new Map(units.map((u) => [u.unitId, u]))

    const noteApp = (role: string, by: { client: string; conversation: string }): void => {
      const app = (progress.app ??= { clients: [], rounds: {} })
      if (!app.clients.includes(by.client)) app.clients.push(by.client)
      const round = (app.rounds[role] ??= [])
      const conversation = createHash('sha256').update(by.conversation).digest('hex').slice(0, 8)
      if (role.startsWith('rodada-') && !round.includes(conversation)) round.push(conversation)
    }

    /** One call; the valid answers, or why the call failed. */
    const callOnce = async (
      system: string,
      refs: Set<string>,
      multilabel: boolean,
      batch: AcUnit[],
      sessionId: string,
      role: string
    ): Promise<Map<string, Answer> | UnitStatus> => {
      stopIfAsked()
      note({ calls: state.calls, activity: { kind: 'classify' } })
      const turns: Turn[] = [{ role: 'user', content: batchMessage(batch) }]
      let content: string
      try {
        const reply = await agentDeps.complete(spec.main, system, turns, [], {
          sessionId,
          role,
          ...(hooks.signal ? { signal: hooks.signal } : {})
        })
        content = reply.turn.content
        if (reply.by) noteApp(role, reply.by)
      } catch (err) {
        if (isAbort(err, hooks.signal)) throw new AcStop(hooks.shouldStop() === 'cancel' ? 'cancelled' : 'paused')
        // A limit or a credential stops the run: it resumes at this batch.
        if (err instanceof LimitError || err instanceof AuthError) throw new AcStop('error', err.message, err)
        return failureStatus(err)
      }
      state.calls += 1
      note({ calls: state.calls })
      return parseAnswers(
        content,
        batch.map((u) => u.unitId),
        refs,
        multilabel
      )
    }

    /** One run over `batch`: what is still invalid is asked again, then one unit per call. */
    const runOver = async (
      system: string,
      refs: Set<string>,
      multilabel: boolean,
      batch: AcUnit[],
      session: string,
      role: string
    ): Promise<Map<string, RunAnswer>> => {
      const out = new Map<string, RunAnswer>()
      let pending = batch
      let asked = batch
      let failure: UnitStatus = 'resposta_invalida'
      for (let attempt = 1; attempt <= 1 + AC_INVALID_RETRIES; attempt++) {
        asked = pending
        const got = await callOnce(system, refs, multilabel, asked, `${session}-t${attempt}`, role)
        if (typeof got === 'string') {
          // The service failed after its own retries: asking again here
          // would only repeat the failure. A context overflow is split below.
          failure = got
          break
        }
        for (const [id, answer] of got) out.set(id, answer)
        pending = asked.filter((u) => !got.has(u.unitId))
        if (!pending.length) return out
        failure = 'resposta_invalida'
      }
      // A unit already asked alone is not asked alone again.
      if (asked.length > 1 && (failure === 'resposta_invalida' || failure === 'estouro_contexto')) {
        for (const u of pending) {
          const one = await runOver(system, refs, multilabel, [u], `${session}-${u.unitId}`, role)
          out.set(u.unitId, one.get(u.unitId) ?? 'resposta_invalida')
        }
        return out
      }
      for (const u of pending) out.set(u.unitId, failure)
      return out
    }

    /** One question to the app that writes the codebook. */
    const askApp = async (system: string, turns: Turn[], sessionId: string): Promise<string> => {
      stopIfAsked()
      note({ calls: state.calls, activity: { kind: 'model' } })
      try {
        const reply = await agentDeps.complete(spec.main, system, turns, [], { sessionId, role: 'preparo', ...(hooks.signal ? { signal: hooks.signal } : {}) })
        state.calls += 1
        note({ calls: state.calls })
        return reply.turn.content
      } catch (err) {
        if (isAbort(err, hooks.signal)) throw new AcStop(hooks.shouldStop() === 'cancel' ? 'cancelled' : 'paused')
        throw new AcStop('error', err instanceof Error ? err.message : undefined, err instanceof Error ? err : undefined)
      }
    }

    // 2. The codebook.
    let categories: AcCategory[]
    if (ac.mode === 'ai' && (progress.phase === 'induce' || progress.phase === 'pilot' || progress.phase === 'review')) {
      categories = await induce({
        runId: spec.id,
        model: spec.main,
        question: ac.question,
        multilabel: ac.multilabel,
        units,
        progress,
        save,
        agentStep,
        ...(isHosted(spec.main.service) ? { ask: (system, turns, sessionId) => askApp(system, turns, sessionId) } : {}),
        readText,
        writeText,
        pilot: async (pilotUnits, draft) => {
          const system = ac.system.split(AC_CATEGORIES_SLOT).join(categoryList(draft))
          const refs = new Set(draft.map((c) => c.ref))
          const lines: PilotLine[] = []
          for (const [b, batch] of planBatches(pilotUnits, ac.batch).entries()) {
            const answers = await runOver(system, refs, ac.multilabel, batch, `${spec.id}-piloto${b + 1}`, 'preparo')
            for (const u of batch) {
              const a = answers.get(u.unitId)
              lines.push(
                isAnswer(a)
                  ? { unitId: u.unitId, categories: a.categories, reasoning: a.reasoning, status: 'ok' }
                  : { unitId: u.unitId, categories: [], reasoning: '', status: 'resposta_invalida' }
              )
            }
          }
          return lines
        }
      })
      await nextPhase('classify')
    } else {
      const text = await readText(ac.mode === 'ai' ? AC_INDUCED_CODEBOOK_FILE : AC_CODEBOOK_FILE)
      try {
        categories = parseCodebook(text, { renumber: false })
      } catch {
        throw new AcStop('error', 'invalid-codebook')
      }
    }
    let system = ac.system
    if (ac.mode === 'ai') system = system.split(AC_CATEGORIES_SLOT).join(categoryList(categories))
    else if (spec.anonymize) {
      // Names never go out in the examples: they come from the anonymised
      // copy, or stay out.
      const index = await readOptional(AC_EXAMPLES_INDEX)
      const copy = index === null ? null : await readOptional(AC_ANONYMIZED_EXAMPLES_FILE)
      const listed = index !== null && copy !== null ? withAnonymizedExamples(categories, index, copy) : categories.map((c) => ({ ...c, examplesPos: [], examplesNeg: [] }))
      system = withoutExamples(system).split(AC_CATEGORIES_SLOT).join(categoryList(listed))
    }
    const refs = new Set(categories.map((c) => c.ref))
    const batches = planBatches(units, ac.batch)

    // 3 and 4. Classification, batch by batch.
    let lines: UnitResult[] = []
    if (progress.phase === 'classify') {
      if (progress.nextBatch === undefined) {
        // Anything the model may have left under these names is not a result.
        await writeParts(AC_RESULTS_FILE, [''])
        progress.nextBatch = 0
        await save()
      }
    }
    lines = parseResults(await readParts(AC_RESULTS_FILE))
    const resultParts = (): string[] => splitParts(lines.map((l) => JSON.stringify(l) + '\n'), AC_PART_BYTES)
    let written = resultParts()
    const done = new Set(lines.map((l) => l.unitId))
    unitCount = { done: done.size, total: units.length }
    if (progress.phase === 'classify') {
      for (let b = progress.nextBatch ?? 0; b < batches.length; b++) {
        const batch = batches[b]!
        // Written but not yet recorded in the state (the run stopped in between).
        if (!batch.every((u) => done.has(u.unitId))) {
          const round = (r: number): Promise<Map<string, RunAnswer>> =>
            runOver(system, refs, ac.multilabel, batch, `${spec.id}-lote${b + 1}-rodada${r}`, `rodada-${r}`)
          const runs: Map<string, RunAnswer>[] = []
          // An AI app does the rounds in different conversations, at once.
          if (isHosted(spec.main.service)) runs.push(...(await Promise.all(Array.from({ length: ac.k }, (_, i) => round(i + 1)))))
          else for (let r = 1; r <= ac.k; r++) runs.push(await round(r))
          for (const u of batch) {
            const line = unitResult(u.unitId, runs.map((m) => m.get(u.unitId)), ac.multilabel)
            lines.push(line)
            done.add(u.unitId)
          }
          unitCount = { done: done.size, total: units.length }
          const parts = resultParts()
          await writeParts(AC_RESULTS_FILE, parts, written)
          written = parts
        }
        progress.nextBatch = b + 1
        await save()
      }
      await nextPhase('write')
    }

    // 5. The program's own outputs.
    const names = await sourceNames(readText)
    const byRef = new Map(categories.map((c) => [c.ref, c]))
    await writeParts(AC_TABLE_FILE, splitParts(tableRows(lines, unitById, byRef, names), AC_PART_BYTES, CSV_HEADER))
    await writeText(AC_CODEBOOK_MD, codebookMd(categories, ac.mode, spec.anonymize))
    await writeText(
      AC_REPORT_FILE,
      reportMd({
        spec,
        ac,
        results: lines,
        units,
        categories,
        names,
        batches: batches.length,
        calls: state.calls,
        ...(progress.app ? { app: progress.app } : {}),
        ...(progress.pilotUnits ? { pilotUnits: progress.pilotUnits } : {})
      })
    )
    await save()
    return finish('done')
  } catch (err) {
    if (err instanceof AcStop) {
      try {
        await hooks.save(structuredClone(state))
      } catch {
        // The stop's own cause is the one to report.
      }
      return finish(err.status, err.status === 'error' ? err.code : undefined, err.failure)
    }
    const code = err instanceof Error ? (safeCode(err.message) ?? safeCode(err.name) ?? 'unexpected') : 'unexpected'
    return finish('error', code)
  }
}

/** A unit's result from its runs' answers. */
function unitResult(unitId: string, answers: (RunAnswer | undefined)[], multilabel: boolean): UnitResult {
  const runs = answers.map((a) => (isAnswer(a) ? a.categories : null))
  const v = vote(runs, multilabel)
  let status: UnitStatus = v.status
  if (v.status === 'resposta_invalida') {
    // Runs that failed for one reason of the service report it.
    const failures = answers.filter((a): a is UnitStatus => typeof a === 'string')
    if (failures.length && failures.every((f) => f !== 'resposta_invalida')) status = failures[0]!
  }
  // The reasoning of a run that voted for the final categories, or for none.
  const voter =
    (v.status === 'sem_categoria' ? answers.find((a): a is Answer => isAnswer(a) && !a.categories.length) : undefined) ??
    answers.find((a): a is Answer => isAnswer(a) && v.categories.length > 0 && v.categories.every((c) => a.categories.includes(c))) ??
    answers.find((a): a is Answer => isAnswer(a) && a.categories.some((c) => v.categories.includes(c)))
  return {
    unitId,
    categories: v.categories,
    confidence: v.confidence,
    reasoning: v.status === 'ok' || v.status === 'sem_categoria' ? (voter?.reasoning ?? '') : '',
    status,
    votes: runs.map((r) => r ?? [])
  }
}

function parseResults(text: string): UnitResult[] {
  const out: UnitResult[] = []
  const seen = new Set<string>()
  for (const raw of text.split('\n')) {
    if (!raw.trim()) continue
    try {
      const line = JSON.parse(raw) as UnitResult
      if (typeof line.unitId === 'string' && !seen.has(line.unitId)) {
        seen.add(line.unitId)
        out.push(line)
      }
    } catch {
      // A line cut by a crash is asked again with its batch.
    }
  }
  return out
}

/** Document names by guid, from the manifest the window wrote. */
async function sourceNames(readText: (path: string) => Promise<string>): Promise<Map<string, string>> {
  const names = new Map<string, string>()
  try {
    const manifest = JSON.parse(await readText(MANIFEST_FILE)) as { sources?: { sourceGuid?: unknown; name?: unknown }[] }
    for (const s of manifest.sources ?? []) {
      if (typeof s.sourceGuid === 'string' && typeof s.name === 'string') names.set(s.sourceGuid, s.name)
    }
  } catch {
    // Without names the table shows the documents' guids.
  }
  return names
}

/**
 * `corpus/U.txt` in chunks of whole units, each up to `budget` characters
 * (a unit longer than that is a chunk of its own: its names must all be
 * seen).
 */
export function anonymizeChunks(corpus: string, budget: number): string[] {
  return packChunks(
    [...parseUnitCorpus(corpus)].map(([id, text]) => `[${id}]\n${text}`),
    budget
  )
}
