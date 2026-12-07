/**
 * The agent loop: drives one conversation with a model, turn by turn, with
 * the analysis tools, until the files the analysis must produce exist.
 *
 * - The list of turns only grows; an earlier turn is never edited, with one
 *   exception in the guided flow: a corpus block's text leaves the
 *   conversation once the block is closed (it stays in the corpus file).
 *   Every tool call of a reply runs, and the results go back together in one turn.
 * - The state is handed to `hooks.save` after every model reply and every
 *   tool round, so a run killed at any moment resumes from disk: a saved
 *   reply whose tool calls have no results yet runs those calls again.
 * - `hooks.shouldStop` is asked before every model call.
 * - When the conversation passes 60% of the model's context, the model is
 *   asked to write continuity notes, and a new segment starts with the same
 *   instructions, the same first message and a pointer to the notes.
 * - A subagent is a separate conversation that gets instructions and a list
 *   of files, never the main conversation, and may read only those files and
 *   the skill.
 *
 * Errors carry codes only: never a key, a request or reply body, or corpus text.
 */
import { createHash } from 'node:crypto'
import { callRust } from '../protocol'
import { CHARS_PER_TOKEN, contextTokensOf } from './budget'
import { complete } from './providers/complete'
import { ContextError, isProviderFailure, safeCode } from './providers/errors'
import type { ModelConfig, ModelReply, ToolCall, ToolResult, ToolSpec, Turn } from './providers/types'
import { FASES, FUNCOES, RIVAL_FOLDER, RIVAL_QUOTES, RIVAL_QUOTE_CHECK, fixedText, openedKey, refusal, type Opened } from './atr-funcoes'
import { BLOCKS_FILE, BlockKeeper, blockList } from './blocks'
import { GuidedFlow, RIVAL_RETURN_NOTE, advanceRead, pathsOf, phaseFileNumber, type FlowState } from './flow'
import { readWhole } from './program-files'
import { activityOf, corpusDocument, quotesOf, type ProgressNote } from './progress-detail'
import {
  ANONYMIZE,
  APPEND_FILE,
  AUDIT,
  CHECK_QUOTES,
  CLOSE_BLOCK,
  EDIT_FILE,
  WRITE_FILE,
  MAIN_ONLY_TOOLS,
  OPEN_SUBAGENT,
  PARALLEL_FUNCOES,
  READ_BLOCK,
  READ_FILE,
  ToolRunStop,
  WAIT_SUBAGENTS,
  mayWriteIn,
  normalizePath,
  runTool,
  type SubagentArgs,
  type ToolContext,
  type ToolOutcome
} from './tools'

const BLOCK_TOOL_NAMES = new Set([READ_BLOCK, CLOSE_BLOCK])

/** The corpus file of a `ler_bloco` answer, or null. */
function blockFileOf(content: string): string | null {
  try {
    const file = (JSON.parse(content) as { arquivo?: unknown }).arquivo
    return typeof file === 'string' ? file : null
  } catch {
    return null
  }
}

/** The model call; tests replace it with the scripted provider. */
export const agentDeps: { complete: typeof complete } = { complete }

/** The only answer the model gets to a question during a run. */
export const FIXED_ANSWER =
  'siga com a melhor escolha documentada; o pesquisador não está disponível durante a execução'
export const CONTINUE_MESSAGE = 'continue de onde parou'
export const NOTES_FILE = 'notas-de-continuidade.md'
/** What a subagent never sees, as the skill's delegation table records it. */
export const SUBAGENT_HIDDEN = 'conversa do analista principal e demais arquivos da análise'

/** Share of the context past which the conversation moves to a new segment. */
export const CONTEXT_SHARE = 0.6
export { CHARS_PER_TOKEN, DEFAULT_CONTEXT_TOKENS } from './budget'
/** Replies in a row without a tool call and without the done files. */
const MAX_IDLE = 3
/** Replies the model gets to write its notes before the segment changes anyway. */
const MAX_NOTES_REPLIES = 5
/** Replies in a row cut by the output limit without a tool call. */
const MAX_LENGTH_CONTINUES = 5
/** Segments in a row that end without any file written (notes aside). */
const MAX_DRY_SEGMENTS = 3

const SUBAGENT_SYSTEM = [
  'Você é um subagente de uma análise qualitativa feita pelo labiia_quali.',
  'Você recebe instruções do analista principal e uma lista de arquivos; não vê a conversa dele.',
  'Use as ferramentas para ler skill/ e os arquivos listados e para gravar o que as instruções pedirem.',
  'O pesquisador não está disponível durante a execução: siga com a melhor escolha documentada.',
  'Quando terminar, responda sem chamar ferramentas, com um resumo do que fez e dos arquivos que gravou.'
].join('\n')

export interface AgentSpec {
  runId: string
  role: 'main' | 'sub'
  model: ModelConfig
  system: string
  firstMessage: string
  tools: ToolSpec[]
  doneFiles: string[]
  /** A subagent's readable files besides `skill/`. */
  readable?: string[]
  sessionId: string
  /** The model every subagent uses (the independent evaluators'); the
   *  conversation's own model when not given. */
  secondaryModel?: ModelConfig
  /** Where this conversation keeps its continuity notes. */
  notesFile?: string
  /** The corpus was anonymised by the program: the original `corpus/` is
   *  refused to this conversation and its subagents. */
  corpusHidden?: boolean
  /** Files this conversation must read to the end before it may finish
   *  (the rival's corpus). */
  mustRead?: string[]
  /** What the analysis adds to the restart message of a new segment (what
   *  to read first, and what not to read again). */
  restartGuide?: string
  /** What the analysis adds to the request for continuity notes (the
   *  first line the notes must have). */
  notesGuide?: string
  /** Names this conversation in `chamadas.jsonl`; without it its calls are
   *  not logged. Its subagents are logged too, each under its own number. */
  callLog?: CallLog
  /** `2` in a thematic analysis created with the guided flow: the program
   *  enforces the steps it can check (blocks read and closed, a gate before
   *  each phase, the rival kept apart until F4). Its subagents inherit it. */
  flow?: 2
  /** Where this conversation may write (`ToolContext.writeRoot`). */
  writeRoot?: string[]
  /** In the guided flow, the name under which this conversation reads and
   *  closes the corpus blocks; a conversation without it has no blocks. */
  blocksAs?: 'principal' | 'rival'
  /** In the guided flow, the program opens the rival in parallel itself when
   *  the main analyst writes its first F1 file, so the rival's reading runs
   *  while the main analyst codes instead of after it. */
  autoRival?: true
}

/** How a conversation is named in the call log. */
export interface CallLog {
  conversa: string
  funcao?: string
  fase?: string
}

export interface AgentState {
  turns: Turn[]
  segment: number
  idle: number
  calls: number
  filesWritten: string[]
  /** Replies since the model was asked for its continuity notes. */
  notesAsked?: number
  /** The conversation passed its share of the context; notes are asked next. */
  notesPending?: boolean
  /** The segment changed because the service said the context overflowed. */
  forcedSwitch?: boolean
  /** The continuity notes were written in this segment. */
  notesWritten?: boolean
  /** A file other than the notes was written in this segment. */
  segmentWrote?: boolean
  /** Segments in a row that ended without any file written. */
  drySegments?: number
  /** Replies in a row cut by the output limit without a tool call. */
  lengthStops?: number
  /** Results of the last reply's tool calls that already ran, saved after
   *  each call so a resumed run does not run them again. */
  pendingResults?: ToolResult[]
  /** The last reply was a refusal. */
  refused?: boolean
  /** Codes of side failures that did not stop the run (a subagent line not written). */
  warnings?: string[]
  /** Subagents opened so far. The next one gets the following number: a
   *  dossier line missing after a crash must not make two subagents share a
   *  number, a session id and a notes file. */
  subagents?: number
  /** The number of the subagent in progress. A resumed run opens it again
   *  with the same number, and goes on from its saved conversation. */
  subOpen?: number
  /** Model calls of the subagent in progress already added to `calls`
   *  (a pause saves them), so a resumed subagent does not count them twice. */
  subCalls?: number
  /** A subagent whose result is saved but whose dossier line and end step
   *  may not have run yet; a resumed run finishes them first. */
  afterPending?: { index: number; line: Record<string, unknown> }
  /** Evaluators opened, by function and phase (`atr-funcoes.ts`), so the
   *  limit of each function holds across pauses and new segments. */
  opened?: Record<string, Opened>
  /** The key the subagent in progress is counted under, to mark it failed
   *  if it ends with an error. */
  subKey?: string
  /** How far each file this conversation must read was read, in characters. */
  readTo?: Record<string, { upTo: number; total: number }>
  /** Quote checks in a row, by input file, that still had failures. */
  quoteChecks?: Record<string, number>
  /** What the guided flow keeps (`flow.ts`); only with `AgentSpec.flow`. */
  flow?: FlowState
  /** Evaluators opened in parallel whose result is not delivered yet. */
  parallel?: ParallelEntry[]
  /** A fingerprint of each read of this segment, by path and offset, so a
   *  read of a file that has not changed is not sent again. */
  seen?: Record<string, string>
  /** Tool calls of this conversation that changed a file (audits and quote
   *  checks aside), so an audit asked again with nothing changed is not run again. */
  changes?: number
  /** The last audit or quote check run with each set of arguments, and the
   *  number of changes when it ran (guided flow). */
  scripts?: Record<string, { at: number; content: string }>
  /** Times the guided rival was sent back to its broken quotations. */
  quoteAsks?: number
}

export interface SubagentSnapshot {
  index: number
  args: SubagentArgs
  state: AgentState
  /** When the subagent first started, for its dossier line. */
  inicio?: string
  /** An evaluator working in parallel (`ParallelEntry`), not the one the main analyst waits on. */
  parallel?: true
}

/** An evaluator working in parallel with the main analyst, from its opening
 *  until `aguardar_subagentes` delivers its result. */
export interface ParallelEntry {
  index: number
  args: SubagentArgs
  /** The only folder it writes in; the main analyst neither reads nor writes there meanwhile. */
  pasta: string
  inicio: string
  /** The key it is counted under, to mark it failed if it ends with an error. */
  key?: string
  /** Its model calls already added to `calls`, and those of earlier starts
   *  of it whose conversation could not be resumed. */
  counted: number
  base?: number
  /** Its result, once it finished, until it is delivered. */
  done?: Record<string, unknown>
}

/** At most this many evaluators work in parallel. */
export const MAX_PARALLEL = 2
/** First parts of a path no evaluator's folder may take. */
const RESERVED_FOLDERS = new Set(['saida', 'corpus', 'corpus-anonimizado', 'skill', 'programa', 'subagentes', 'rival'])
export const PARALLEL_FULL = `espere os abertos terminarem (no máximo ${MAX_PARALLEL} avaliadores em paralelo); chame aguardar_subagentes`
export const WAIT_RIVAL_FIRST = 'grave primeiro os seus temas candidatos; o mapa rival só é comparado em F4'
export const PARALLEL_DELIVERED =
  'Antes de terminar, o programa esperou os avaliadores em paralelo. Considere os resultados abaixo e termine quando estiver pronto:'
export const ANONYMIZE_WHILE_OPEN = 'chame aguardar_subagentes antes: anonimizar regrava o corpus que um avaliador em paralelo está lendo'
/** What stays in the conversation of a block's text once the block is closed:
 *  the text is in the corpus file, and keeping every block read would fill the
 *  conversation until it has to start over. */
export const BLOCK_TEXT_DROPPED = 'texto omitido da conversa depois que o bloco foi fechado; releia com ler_bloco se precisar'
/** What an audit or quote check asked again gets when no file changed since
 *  the same call ran: its result would be the same. */
export const NO_CHANGE = 'nenhum arquivo mudou desde a última execução com estes mesmos argumentos; o resultado anterior continua valendo'
/** Times the guided rival is sent back to its broken quotations before it may
 *  end anyway, as the skill allows two rounds of correction per file. */
export const RIVAL_QUOTE_ROUNDS = 2
/** What the rival is told when it tries to end with broken quotations. */
export const RIVAL_QUOTES_LEFT =
  'Antes de terminar, resolva as citações que a conferência não achou no corpus. invalid_record: complete no registro de evidências os campos do excerto ' +
  '(fonte, texto literal e localizador). substituir: aceite o candidato só se ele sustentar o mesmo código. O que não puder ser corrigido passa a ' +
  '"forma": "parafrase" no registro, sem apagar a linha. O programa confere de novo a cada mudança no registro. Citações:'
/** What the main analyst is told when the program opens the rival for it. */
export const RIVAL_AUTO_NOTE =
  'O programa abriu o analista rival em paralelo, com o corpus e saida/00. Siga com F2 e F3; no começo de F4, chame aguardar_subagentes.'
/** The rival's instructions when the program opens it. */
export const RIVAL_AUTO_INSTRUCTIONS =
  'Analista rival independente da Análise Temática Reflexiva.\n' +
  'A pergunta de pesquisa e as decisões do projeto estão no arquivo saida/00-… que você recebeu (o único arquivo do analista principal que você lê). ' +
  'Adote uma lente analítica diferente da que esse arquivo declara e diga qual no início de rival/03-temas-candidatos.md.'

/** The folder an evaluator in parallel asked for, as `x/`, or null when it
 *  is not a folder of its own. */
function evaluatorFolder(pasta: string | undefined): string | null {
  if (!pasta) return null
  const p = normalizePath(pasta).replace(/\/+$/, '')
  const parts = p.split('/')
  if (!p || p.startsWith('/') || /^[a-z]:/i.test(p) || parts.some((x) => x === '' || x === '.' || x === '..')) return null
  if (RESERVED_FOLDERS.has(parts[0]!.toLowerCase())) return null
  return `${p}/`
}

const inFolder = (path: string, folder: string): boolean => normalizePath(path).toLowerCase().startsWith(folder.toLowerCase())

export interface AgentHooks {
  save(state: AgentState): Promise<void>
  shouldStop(): 'pause' | 'cancel' | null
  /** The run's numbers and what it is doing now (`progress-detail.ts`). */
  progress(p: ProgressNote): void
  /** Aborts a model call in flight. */
  signal?: AbortSignal
  /** The state of a subagent in progress, after each of its steps. */
  saveSub?(snapshot: SubagentSnapshot): Promise<void>
  /** The saved subagent of the run being resumed, if one was in progress. */
  resumeSub?: SubagentSnapshot
  /** The saved evaluators in parallel of the run being resumed. */
  resumeSubs?: SubagentSnapshot[]
  /** The subagent finished and its line is written; with a number, the
   *  evaluator in parallel with that number. */
  endSub?(index?: number): Promise<void>
  /** A side failure that did not stop the run, as a code. */
  warn?(code: string): void
}

export interface AgentResult {
  status: 'done' | 'paused' | 'cancelled' | 'error'
  text: string
  filesWritten: string[]
  error?: string
  /** The provider failure that ended the run (limit, credential, other). */
  cause?: Error
  /** Model calls made, subagents included. */
  calls: number
  /** Codes of side failures that did not stop the run. */
  warnings?: string[]
}

class SaveFailed extends Error {}

function clone<T>(value: T): T {
  return structuredClone(value)
}

/** Rough size of a request, in tokens, from its characters. */
export function estimateTokens(system: string, turns: Turn[], tools: ToolSpec[]): number {
  return JSON.stringify({ system, turns, tools }).length / CHARS_PER_TOKEN
}

function notesRequest(notesFile: string, guide?: string): string {
  return (
    'A conversa está perto do limite de contexto do modelo. Antes de seguir, grave ' +
    `\`${notesFile}\` com gravar_arquivo, contendo: o que já fez, onde parou, o que falta e os arquivos que importam. ` +
    (guide ? `${guide} ` : '') +
    'Depois disso a conversa recomeça, com as mesmas instruções e essas notas.'
  )
}

function resumeLine(notesFile: string, forced: boolean, guide?: string): string {
  // A forced switch comes without asking for notes: they may not exist.
  const line = forced
    ? `retome a partir de \`${notesFile}\`, se existir, e dos arquivos da pasta`
    : `retome a partir de \`${notesFile}\` e dos arquivos da pasta`
  return guide ? `${line}. ${guide}` : line
}

/** What a repeated read of an unchanged file gets instead of its text. */
export const ALREADY_READ = 'já lido neste trecho da conversa, sem alteração; o texto está acima'

/** A short code for an error that is not a provider's: the app's code or the error's kind. */
function codeOf(err: unknown): string {
  if (!(err instanceof Error)) return 'unexpected'
  return safeCode(err.message) ?? safeCode(err.name) ?? 'unexpected'
}

function isAbort(err: unknown, signal?: AbortSignal): boolean {
  return !!signal?.aborted || (err instanceof Error && err.name === 'AbortError')
}

async function existingFiles(runId: string): Promise<Set<string>> {
  const entries = (await callRust<{ path: string }[]>('ai.workspace.list', { id: runId })) ?? []
  return new Set(entries.map((e) => normalizePath(e.path)))
}

/** Whether the dossier already has the line of subagent `index`. */
async function hasSubagentLine(runId: string, index: number): Promise<boolean> {
  let text: string
  try {
    text = (await callRust<{ text: string }>('ai.workspace.readAll', { id: runId, path: 'subagentes.jsonl' })).text
  } catch {
    return false
  }
  return text.split('\n').some((raw) => {
    if (!raw.trim()) return false
    try {
      return (JSON.parse(raw) as { indice?: unknown }).indice === index
    } catch {
      return false
    }
  })
}

function subagentOpening(args: SubagentArgs, readable: string[], entrega: string[], flow?: 2): string {
  const list = readable.length ? readable.map((p) => `- ${p}`).join('\n') : '- (nenhum)'
  const fixed = fixedText(args.funcao, entrega, flow)
  return `${args.instrucoes}\n\n${fixed}\n\nArquivos que você pode ler, além de skill/:\n${list}`
}

/** Quote checks of one input with failures, after which the model is told
 *  to stop correcting: the first check and two rounds of correction. */
const MAX_QUOTE_CHECKS = 3
export const QUOTE_LIMIT_NOTE =
  'Estas citações falharam depois de duas correções. Não tente de novo: retire cada uma como literal ' +
  '(mude o estado do excerto no registro, sem apagar), reveja o código ou a afirmação que dependia dela e anote a retirada. Depois siga.'

/** A pause, a cancel or a provider failure: it stops the whole run, not just
 *  the conversation that met it. */
const stopsRun = (result: AgentResult): boolean =>
  result.status === 'paused' ||
  result.status === 'cancelled' ||
  (result.status === 'error' && !!result.cause && !(result.cause instanceof ContextError))

/** The main analyst's candidate themes, before which the rival's map is not delivered. */
const OWN_MAP = 'saida/03-temas-candidatos.md'

/** What an evaluator in parallel is told of its situation. */
const parallelNote = (pasta: string): string =>
  `Você trabalha ao mesmo tempo que o analista principal, sem ver o que ele faz. Grave só em ${pasta}.`

/** What a subagent is told when it tries to end before its work is done. */
function notDoneYet(missing: string[], unread: string[]): string {
  const parts: string[] = []
  if (missing.length) parts.push(`faltam: ${missing.join(', ')}`)
  if (unread.length) parts.push(`falta ler: ${unread.join('; ')}`)
  return `Ainda não terminou. ${parts.join('. ')}. Continue e termine quando estiverem prontos.`
}

/** The reasoning effort as the dossier names it, in the skill's language. */
const EFFORT_NAMES: Record<ModelConfig['effort'], string> = {
  max: 'máximo',
  xhigh: 'extra alto',
  high: 'alto',
  medium: 'médio',
  low: 'baixo'
}

/** The model of a dossier line with its effort, e.g. `openai/gpt (alto)`:
 *  the effort changes what an evaluator can do, so the dossier records it. */
const modelName = (model: ModelConfig): string => {
  const effort = EFFORT_NAMES[model.effort]
  return effort ? `${model.service}/${model.model} (${effort})` : `${model.service}/${model.model}`
}

const sameList = (a: readonly string[], b: readonly string[]): boolean =>
  a.length === b.length && a.every((item, i) => item === b[i])

/**
 * The saved conversation a reopened subagent goes on from: only the one
 * with this number and the same instructions and files, and only when the
 * saved state is whole. Otherwise the subagent starts over.
 */
function resumableSub(snapshot: SubagentSnapshot | undefined, index: number, args: SubagentArgs): SubagentSnapshot | undefined {
  if (!snapshot || snapshot.index !== index) return undefined
  const saved = snapshot.args
  if (!saved || saved.instrucoes !== args.instrucoes) return undefined
  if (!Array.isArray(saved.arquivos) || !sameList(saved.arquivos, args.arquivos)) return undefined
  if (!!saved.usar_modelo_secundario !== !!args.usar_modelo_secundario) return undefined
  const st = snapshot.state
  if (!st || !Array.isArray(st.turns) || st.turns.length === 0 || !Array.isArray(st.filesWritten)) return undefined
  if (typeof st.segment !== 'number' || typeof st.calls !== 'number') return undefined
  return snapshot
}

export async function runAgent(spec: AgentSpec, hooks: AgentHooks, resume?: AgentState): Promise<AgentResult> {
  const notesFile = normalizePath(spec.notesFile ?? NOTES_FILE)
  const state: AgentState = resume
    ? clone(resume)
    : { turns: [{ role: 'user', content: spec.firstMessage }], segment: 1, idle: 0, calls: 0, filesWritten: [] }

  const finish = (status: AgentResult['status'], text: string, error?: string, cause?: Error): AgentResult => ({
    status,
    text,
    filesWritten: [...state.filesWritten],
    ...(error !== undefined ? { error } : {}),
    ...(cause ? { cause } : {}),
    calls: state.calls,
    ...(state.warnings?.length ? { warnings: [...state.warnings] } : {})
  })

  const save = async (): Promise<void> => {
    try {
      await hooks.save(clone(state))
    } catch {
      throw new SaveFailed()
    }
  }

  const warn = (code: string): void => {
    state.warnings = [...(state.warnings ?? []), code]
    hooks.warn?.(code)
  }

  const addWritten = (path: string): void => {
    const p = normalizePath(path)
    if (!state.filesWritten.includes(p)) state.filesWritten.push(p)
  }

  /** Starts a new segment, or gives the reason the run cannot go on. */
  const newSegment = (forced = false): string | null => {
    // Segments that write nothing but notes make no progress: a model that
    // only ever writes notes, or never calls a tool, must not cycle forever.
    state.drySegments = state.segmentWrote ? 0 : (state.drySegments ?? 0) + 1
    if (state.drySegments >= MAX_DRY_SEGMENTS) return 'segments-without-files'
    // The old turns are left behind, never edited: the new segment is a new list.
    // The idle count goes on: a new segment is no reason to forgive it.
    state.turns = [{ role: 'user', content: `${spec.firstMessage}\n\n${resumeLine(notesFile, forced, spec.restartGuide)}` }]
    state.segment += 1
    // The old turns are gone from the new segment: every file may be read again.
    delete state.seen
    delete state.notesAsked
    delete state.notesPending
    delete state.notesWritten
    delete state.segmentWrote
    delete state.lengthStops
    return null
  }

  /** A user message, with the notes request joined when it is due. */
  const pushUser = (content?: string): void => {
    const parts = content ? [content] : []
    if (state.notesPending) {
      delete state.notesPending
      state.notesAsked = 0
      parts.push(notesRequest(notesFile, spec.notesGuide))
    }
    state.turns.push({ role: 'user', content: parts.join('\n\n') })
  }

  const missingDoneFiles = async (): Promise<string[]> => {
    if (spec.doneFiles.length === 0) return []
    const existing = await existingFiles(spec.runId)
    return spec.doneFiles.filter((f) => !existing.has(normalizePath(f)))
  }

  /** The files this conversation must read that it has not read to the
   *  end, with where to go on from. In the guided flow the rival's reading
   *  is its blocks, each read and closed in F2. */
  const unread = async (): Promise<string[]> => {
    if (spec.blocksAs === 'rival' && blocks && (await blocks.list()).length) {
      const left = await blocks.open('F2')
      return left.length ? [`os blocos ${blockList(left)} (leia cada um com ler_bloco e feche-o em F2 com fechar_bloco)`] : []
    }
    return (spec.mustRead ?? []).flatMap((p) => {
      const r = state.readTo?.[p]
      return r && r.upTo >= r.total ? [] : [`${p} a partir do caractere ${r?.upTo ?? 0}`]
    })
  }

  /** A reply without tool calls: done, or the fixed answer, or idle too long.
   *  A subagent is told what it still has to write or read, and goes on in
   *  the same conversation. */
  const endReply = async (content: string): Promise<AgentResult | null> => {
    // The analysis does not end with an evaluator still working or a result
    // not delivered: the program waits and hands the results over first.
    if (state.parallel?.length) {
      const got = await collect()
      if ('stop' in got) return fromParallel()
      for (const file of got.written) addWritten(file)
      pushUser(`${PARALLEL_DELIVERED} ${JSON.stringify({ resultados: got.results })}`)
      return null
    }
    const missing = await missingDoneFiles()
    const left = await unread()
    // The guided rival does not end with quotations the check did not find:
    // it is asked, at most twice, to fix them or withdraw them as literals.
    if (missing.length === 0 && left.length === 0 && spec.flow === 2 && spec.blocksAs === 'rival' && (state.quoteAsks ?? 0) < RIVAL_QUOTE_ROUNDS) {
      const broken = await brokenQuotes()
      if (broken.length) {
        state.quoteAsks = (state.quoteAsks ?? 0) + 1
        pushUser(`${RIVAL_QUOTES_LEFT} ${broken.slice(0, 30).join(', ')}${broken.length > 30 ? ` e mais ${broken.length - 30}` : ''}.`)
        return null
      }
    }
    if (missing.length === 0 && left.length === 0) return finish('done', content)
    state.idle += 1
    if (state.idle >= MAX_IDLE) {
      return finish('error', content, missing.length ? `missing-done-files: ${missing.join(', ')}` : 'corpus-not-read')
    }
    pushUser(spec.role === 'sub' ? notDoneYet(missing, left) : FIXED_ANSWER)
    return null
  }

  /**
   * Counts the checks of one citation file that still have failures. The
   * third one in a row gets a note to stop: what is left is withdrawn as a
   * literal, so nothing unverified stays in the report and the correction
   * does not go on forever. A check without failures starts the count over.
   * Returns the reply with the note, or null to leave it as it is.
   */
  const quoteRound = (args: Record<string, unknown>, content: string): string | null => {
    if (args.modo !== 'verificar' || typeof args.input !== 'string') return null
    let reply: Record<string, unknown>
    try {
      reply = JSON.parse(content) as Record<string, unknown>
    } catch {
      return null
    }
    if (!reply || !Array.isArray(reply.falhas)) return null
    const input = normalizePath(args.input)
    const checks = { ...(state.quoteChecks ?? {}) }
    if (reply.falhas.length === 0) {
      delete checks[input]
      state.quoteChecks = checks
      return null
    }
    checks[input] = (checks[input] ?? 0) + 1
    state.quoteChecks = checks
    if (checks[input] < MAX_QUOTE_CHECKS) return null
    return JSON.stringify({ ...reply, orientacao: QUOTE_LIMIT_NOTE })
  }

  /**
   * A read of the same file from the same offset, in the same segment, whose
   * text has not changed since: its text is already in the conversation, so
   * the reply says so instead of sending it again. The file is read anyway
   * (it is local and quick), so a file changed since is always sent whole.
   * Returns the short reply, or null to keep the read as it is.
   */
  const repeatedRead = (args: Record<string, unknown>, content: string): string | null => {
    if (typeof args.caminho !== 'string') return null
    const offset = typeof args.offset === 'number' ? args.offset : 0
    const key = `${normalizePath(args.caminho)}@${offset}`
    const print = createHash('sha256').update(content).digest('hex')
    if (state.seen?.[key] === print) {
      let next: unknown = null
      try {
        next = (JSON.parse(content) as { proximo_offset?: unknown }).proximo_offset ?? null
      } catch {
        // The fingerprint matched a reply that is not JSON; it says nothing of the next part.
      }
      return JSON.stringify({ aviso: ALREADY_READ, proximo_offset: next })
    }
    state.seen = { ...(state.seen ?? {}), [key]: print }
    return null
  }

  /** Notes how far a read went in a file this conversation must read. */
  const noteRead = (args: Record<string, unknown>, content: string): void => {
    if (!spec.mustRead?.length || typeof args.caminho !== 'string') return
    const path = normalizePath(args.caminho)
    if (!spec.mustRead.includes(path)) return
    const next = advanceRead(state.readTo?.[path], typeof args.offset === 'number' ? args.offset : 0, content)
    if (next) state.readTo = { ...(state.readTo ?? {}), [path]: next }
  }

  // The corpus blocks this conversation reads and closes, in the guided flow.
  let readableNow: () => readonly string[] = () => []
  const blocks =
    spec.flow === 2 && spec.blocksAs
      ? new BlockKeeper({
          runId: spec.runId,
          conversa: spec.blocksAs,
          corpusDir: spec.corpusHidden ? 'corpus-anonimizado/' : 'corpus/',
          state: () => ((state.flow ??= {}).blocks ??= {}),
          ...(spec.role === 'sub' ? { readable: () => readableNow() } : {}),
          records: (rows) => addRecords(rows)
        })
      : null

  // The guided flow's rules, for the main conversation of an analysis created with it.
  const flow =
    spec.flow === 2 && spec.role === 'main'
      ? new GuidedFlow({
          runId: spec.runId,
          state: () => (state.flow ??= {}),
          existing: () => existingFiles(spec.runId),
          warn: (code) => warn(code),
          corpusDir: spec.corpusHidden ? 'corpus-anonimizado/' : 'corpus/',
          audit: (args) => runTool(spec.runId, { id: 'auditoria-automatica', name: AUDIT, arguments: args }, ctx),
          ...(blocks ? { blocks } : {})
        })
      : null

  // The evaluators working in parallel (guided flow), the first stop one of
  // them met, and the abort that reaches every conversation of the run.
  const running = new Map<number, Promise<void>>()
  let parallelStop: AgentResult | null = null
  const local = new AbortController()
  if (hooks.signal?.aborted) local.abort()
  else hooks.signal?.addEventListener('abort', () => local.abort(), { once: true })
  const shouldStop = (): 'pause' | 'cancel' | null =>
    parallelStop ? (parallelStop.status === 'cancelled' ? 'cancel' : 'pause') : hooks.shouldStop()
  const fromParallel = (): AgentResult => finish(parallelStop!.status, '', parallelStop!.error, parallelStop!.cause)

  /** Writes the dossier line of the subagent whose result is saved, unless
   *  it is already there, and runs the end step. Called right after the
   *  result is saved, and again by a resumed run when that never finished. */
  const finishSubagent = async (): Promise<void> => {
    const pending = state.afterPending
    if (!pending) return
    try {
      if (!(await hasSubagentLine(spec.runId, pending.index))) {
        await callRust('ai.subagents.append', { id: spec.runId, line: pending.line })
      }
    } catch {
      warn('subagent-line-not-written')
    }
    // The dossier's figures, with this evaluator's line in them.
    if (flow) await flow.dossierData()
    try {
      await hooks.endSub?.()
    } catch {
      warn('subagent-end-not-saved')
    }
    delete state.afterPending
  }

  /** Checks a new evaluator's function and phase against their limits and
   *  counts it; returns its number and the key it is counted under, or the
   *  refusal. */
  const register = (args: SubagentArgs): { index: number; key?: string } | ToolOutcome => {
    // A new subagent says its function and phase, and the program holds
    // each function to its limit. A subagent saved open by an earlier
    // version reopens without them.
    if (!args.funcao || !args.fase) {
      const missing = !args.funcao ? `funcao (use um destes: ${FUNCOES.join(', ')})` : `fase (use um destes: ${FASES.join(', ')})`
      return { content: `erro: argumento inválido: ${missing}`, isError: true }
    }
    const declared = {
      funcao: args.funcao,
      fase: args.fase,
      ...(args.revisao_dirigida ? { revisao_dirigida: true } : {}),
      ...(args.caso ? { caso: args.caso } : {})
    }
    const key = openedKey(declared)
    const opened = state.opened?.[key]
    const why = refusal(declared, opened)
    if (why) return { content: `erro: ${why}`, isError: true }
    const counted: Opened = { ...(opened ?? { normal: 0, failed: 0, directed: 0 }) }
    if (args.revisao_dirigida) counted.directed += 1
    else counted.normal += 1
    state.opened = { ...(state.opened ?? {}), [key]: counted }
    const index = (state.subagents ?? 0) + 1
    state.subagents = index
    // A directed review that fails does not give back a try: it has no key.
    return { index, ...(args.revisao_dirigida ? {} : { key }) }
  }

  const saveOrStop = async (): Promise<void> => {
    try {
      await save()
    } catch {
      throw new ToolRunStop({ status: 'error', error: 'state-save-failed' } satisfies Partial<AgentResult>)
    }
  }

  /** The conversation of subagent `index`, and what its dossier line needs. */
  const prepare = async (args: SubagentArgs, index: number, pasta?: string) => {
    // In the guided flow a gate also gets what its phase must account for (`flow.gateFiles`).
    const extra = flow ? await flow.gateFiles(args.funcao, args.fase, !!args.revisao_dirigida) : []
    const readable = [...new Set([...args.arquivos.map(normalizePath), ...extra])]
    // Every evaluator uses the evaluators' model, whatever the call asks:
    // the rule does not depend on the model remembering it.
    const model = spec.secondaryModel ?? spec.model
    const subNotes = `subagentes/notas-de-continuidade-${index}.md`
    // In the guided flow the rival writes only in `rival/` (and its notes), so
    // its map never lands among the main analyst's files; an evaluator in
    // parallel likewise writes only in its own folder. A delivery asked
    // elsewhere could never be written and is left out. The rival's quotation
    // check is a delivery, so it cannot end with its excerpts unchecked.
    const guidedRival = spec.flow === 2 && args.funcao === 'rival'
    const folder = pasta ?? (guidedRival ? RIVAL_FOLDER : undefined)
    const writeRoot = folder ? [folder, subNotes] : undefined
    const asked = [...new Set((args.entrega ?? []).map(normalizePath))]
    const entrega = writeRoot
      ? [...new Set([...asked.filter((p) => mayWriteIn(p, writeRoot)), ...(guidedRival ? [RIVAL_QUOTE_CHECK] : [])])]
      : asked
    // The rival reads every corpus file it was given to the end before it may finish.
    const mustRead = args.funcao === 'rival' ? readable.filter((p) => corpusDocument(p) !== null) : []
    const opening = subagentOpening(args, readable, entrega, spec.flow)
    const sub: AgentSpec = {
      runId: spec.runId,
      role: 'sub',
      model,
      system: SUBAGENT_SYSTEM,
      firstMessage: pasta ? `${opening}\n\n${parallelNote(pasta)}` : opening,
      ...(writeRoot ? { writeRoot } : {}),
      // Only the rival reads and closes blocks besides the main analyst.
      tools: spec.tools.filter((t) => !MAIN_ONLY_TOOLS.has(t.name) && (guidedRival || !BLOCK_TOOL_NAMES.has(t.name))),
      ...(guidedRival ? { blocksAs: 'rival' as const } : {}),
      doneFiles: entrega,
      ...(mustRead.length ? { mustRead } : {}),
      readable: [...readable, subNotes, ...(guidedRival ? [BLOCKS_FILE] : [])],
      sessionId: `${spec.sessionId}-sub-${index}`,
      notesFile: subNotes,
      ...(spec.corpusHidden ? { corpusHidden: true } : {}),
      ...(spec.flow ? { flow: spec.flow } : {}),
      ...(spec.callLog
        ? { callLog: { conversa: `avaliador-${index}`, ...(args.funcao ? { funcao: args.funcao } : {}), ...(args.fase ? { fase: args.fase } : {}) } }
        : {})
    }
    return { sub, readable, entrega, model, guidedRival }
  }
  type Prepared = Awaited<ReturnType<typeof prepare>>

  /** The trail, the gate's result, the dossier line and what the main
   *  analyst gets, for a subagent that finished its work. */
  const conclude = async (args: SubagentArgs, index: number, prep: Prepared, result: AgentResult, inicio: string) => {
    const gravados = result.filesWritten.length ? `arquivos gravados: ${result.filesWritten.join(', ')}` : 'nenhum arquivo gravado'
    // The guided rival's text never reaches the main analyst: what it read in
    // the corpus would shape the main analyst's own themes before F3.
    const devolveu = prep.guidedRival ? `só a conclusão, sem o texto final; ${gravados}` : `texto final; ${gravados}`
    if (prep.guidedRival && flow) await flow.record(`rival terminou (avaliador ${index}); devolvido ao principal: ${devolveu}`)
    // The gate's result decides what the main analyst must do before the next phase.
    if (flow && args.funcao === 'portao' && args.fase) {
      await flow.gateDone(args.fase, [...new Set([...prep.entrega, ...result.filesWritten])], !!args.revisao_dirigida)
    }
    const line = {
      indice: index,
      funcao: args.instrucoes.split('\n').find((l) => l.trim())?.trim() ?? '',
      ...(args.funcao ? { funcao_declarada: args.funcao } : {}),
      ...(args.fase ? { fase: args.fase } : {}),
      ...(args.revisao_dirigida ? { revisao_dirigida: true } : {}),
      ...(args.caso ? { caso: args.caso } : {}),
      ...(args.em_paralelo ? { em_paralelo: true } : {}),
      modelo: modelName(prep.model),
      recebeu: `instruções do analista principal; arquivos: ${prep.readable.length ? prep.readable.join(', ') : 'nenhum'}; skill/ (somente leitura)`,
      oculto: SUBAGENT_HIDDEN,
      devolveu,
      inicio,
      fim: new Date().toISOString()
    }
    const payload: Record<string, unknown> = prep.guidedRival
      ? { concluido: true, arquivos_gravados: result.filesWritten, aviso: RIVAL_RETURN_NOTE }
      : { texto: result.text, arquivos_gravados: result.filesWritten }
    return { line, payload }
  }

  const openSubagent = async (args: SubagentArgs): Promise<ToolOutcome> => {
    if (args.em_paralelo) return openParallel(args)
    // The number is taken and saved before the subagent starts, so a run
    // resumed during it reopens it with the same number.
    let index = state.subOpen
    if (index === undefined) {
      const got = register(args)
      if ('content' in got) return got
      index = got.index
      if (got.key) state.subKey = got.key
      else delete state.subKey
      state.subOpen = index
      await saveOrStop()
    }
    const prep = await prepare(args, index)
    // A subagent stopped by a pause or a closed program goes on from its
    // saved conversation, so the work it already did is not done again.
    const resumed = resumableSub(hooks.resumeSub, index, args)
    const inicio = resumed?.inicio ?? new Date().toISOString()
    const counted = resumed ? (state.subCalls ?? 0) : 0
    if (!resumed) delete state.subCalls
    const subHooks: AgentHooks = {
      save: async (subState) => {
        await hooks.saveSub?.({ index, args: clone(args), state: subState, inicio })
      },
      shouldStop,
      // The subagent's activity carries its number, so the window can say
      // which independent reader is working.
      progress: (p) =>
        hooks.progress({
          ...p,
          calls: state.calls + p.calls - counted,
          ...(p.activity ? { activity: { ...p.activity, sub: index } } : {})
        }),
      warn: (code) => warn(code),
      signal: local.signal
    }
    if (prep.guidedRival && flow && !resumed) {
      await flow.record(
        `rival aberto (avaliador ${index}); recebeu: ${prep.readable.length ? prep.readable.join(', ') : 'nenhum arquivo'} e skill/; grava só em rival/`
      )
    }
    const result = await runAgent(prep.sub, subHooks, resumed?.state)
    state.calls += result.calls - counted
    state.subCalls = result.calls
    // A pause, a cancel or a provider failure stops the whole run; the call
    // stays without a result, so a resumed run opens this subagent again.
    // The calls it made are saved first, so the resumed run keeps the count.
    if (stopsRun(result)) {
      try {
        await save()
      } catch {
        // The run stops anyway; the stop's own cause is the one to report.
      }
      throw new ToolRunStop(result)
    }
    delete state.subOpen
    delete state.subCalls
    const subKey = state.subKey
    delete state.subKey
    if (result.status === 'error') {
      // An evaluator that produced nothing does not use up its function's limit.
      const failed = subKey ? state.opened?.[subKey] : undefined
      if (failed) failed.failed += 1
      return { content: `erro: subagente terminou sem concluir (${result.error ?? 'error'})`, isError: true, written: result.filesWritten }
    }
    const { line, payload } = await conclude(args, index, prep, result, inicio)
    // Saved with the result: a crash before the line is written leaves the
    // mark, and the resumed run writes the line then, once.
    state.afterPending = { index, line }
    return {
      content: JSON.stringify(payload),
      written: result.filesWritten,
      // Runs once the result is saved. A failure here is reported, and the
      // model still gets the subagent's work.
      after: finishSubagent
    }
  }

  /**
   * Opens an evaluator that works while the main analyst goes on (guided
   * flow only): the rival, the contestant or the guardian, each writing only
   * in its own folder. Gates and adequacy are refused here, because the main
   * analyst's correction depends on their result.
   */
  const openParallel = async (args: SubagentArgs): Promise<ToolOutcome> => {
    const error = (why: string): ToolOutcome => ({ content: `erro: ${why}`, isError: true })
    if (!flow) return error('argumento inválido: em_paralelo')
    if (!args.funcao || !(PARALLEL_FUNCOES as readonly string[]).includes(args.funcao)) {
      return error(`em_paralelo vale só para ${PARALLEL_FUNCOES.join(', ')}; ${args.funcao ?? 'esta função'} roda um por vez`)
    }
    const pasta = args.funcao === 'rival' ? RIVAL_FOLDER : evaluatorFolder(args.pasta)
    if (!pasta) return error('argumento inválido: pasta (uma pasta só deste avaliador, como contestacao-f4/)')
    const open = state.parallel ?? []
    if (open.filter((e) => !e.done).length >= MAX_PARALLEL) return error(PARALLEL_FULL)
    const taken = open.find((e) => e.pasta.toLowerCase() === pasta.toLowerCase())
    if (taken) return error(`a pasta ${pasta} já é do avaliador ${taken.index}`)
    const got = register(args)
    if ('content' in got) return got
    const entry: ParallelEntry = {
      index: got.index,
      args: clone(args),
      pasta,
      inicio: new Date().toISOString(),
      counted: 0,
      ...(got.key ? { key: got.key } : {})
    }
    state.parallel = [...open, entry]
    await saveOrStop()
    launch(entry)
    return { content: JSON.stringify({ iniciado: true, indice: got.index, pasta }) }
  }

  /** Runs one evaluator in parallel to its end, or until the run stops. */
  const runParallel = async (entry: ParallelEntry): Promise<void> => {
    const { index, args } = entry
    const prep = await prepare(args, index, entry.pasta)
    const resumed = resumableSub(hooks.resumeSubs?.find((s) => s.index === index), index, args)
    // Calls of an earlier start that cannot be resumed were made and stay counted.
    if (!resumed) entry.base = entry.counted
    // Each conversation keeps its own calls; the run's total is their sum,
    // and what is already added is never added again.
    const account = (calls: number): void => {
      const total = (entry.base ?? 0) + calls
      if (total > entry.counted) {
        state.calls += total - entry.counted
        entry.counted = total
      }
    }
    if (prep.guidedRival && flow && !resumed) {
      await flow.record(
        `rival aberto em paralelo (avaliador ${index}); recebeu: ${prep.readable.length ? prep.readable.join(', ') : 'nenhum arquivo'} e skill/; grava só em rival/`
      )
    }
    const subHooks: AgentHooks = {
      save: async (subState) => {
        account(subState.calls)
        await hooks.saveSub?.({ index, args: clone(args), state: subState, inicio: entry.inicio, parallel: true })
        await save()
      },
      shouldStop,
      progress: (p) => {
        account(p.calls)
        hooks.progress({ ...p, calls: state.calls, lane: index, ...(p.activity ? { activity: { ...p.activity, sub: index } } : {}) })
      },
      warn: (code) => warn(code),
      signal: local.signal
    }
    const result = await runAgent(prep.sub, subHooks, resumed?.state)
    account(result.calls)
    // A pause, a cancel or a provider failure in any conversation stops them
    // all; this evaluator stays open, so a resumed run opens it again.
    if (stopsRun(result)) {
      parallelStop ??= result
      local.abort()
      await save().catch(() => {})
      return
    }
    if (result.status === 'error') {
      // An evaluator that produced nothing does not use up its function's limit.
      const failed = entry.key ? state.opened?.[entry.key] : undefined
      if (failed) failed.failed += 1
      entry.done = {
        indice: index,
        funcao: args.funcao,
        erro: `subagente terminou sem concluir (${result.error ?? 'error'})`,
        arquivos_gravados: result.filesWritten
      }
    } else {
      const { line, payload } = await conclude(args, index, prep, result, entry.inicio)
      // The dossier line is written when the evaluator ends, not when its
      // result is delivered; a resumed run never writes it twice.
      try {
        if (!(await hasSubagentLine(spec.runId, index))) await callRust('ai.subagents.append', { id: spec.runId, line })
      } catch {
        warn('subagent-line-not-written')
      }
      if (flow) await flow.dossierData()
      entry.done = { indice: index, funcao: args.funcao, ...payload }
    }
    hooks.progress({ calls: state.calls, laneDone: index })
    try {
      await save()
    } catch {
      parallelStop ??= { status: 'error', text: '', filesWritten: [], calls: 0, error: 'state-save-failed' }
      local.abort()
      return
    }
    try {
      await hooks.endSub?.(index)
    } catch {
      warn('subagent-end-not-saved')
    }
  }

  const launch = (entry: ParallelEntry): void => {
    const job = runParallel(entry)
      .catch(() => {
        // A failure outside its conversation (its preparation) ends the
        // evaluator with an error, so the main analyst never waits for it forever.
        entry.done ??= { indice: entry.index, funcao: entry.args.funcao, erro: 'subagente terminou sem concluir (unexpected)' }
      })
      .finally(() => running.delete(entry.index))
    running.set(entry.index, job)
  }

  /** Waits for every evaluator in parallel and takes the results not
   *  delivered yet, each once; or the stop one of them met. */
  const collect = async (): Promise<{ stop: AgentResult } | { results: Record<string, unknown>[]; written: string[] }> => {
    while (running.size) await Promise.allSettled([...running.values()])
    if (parallelStop) return { stop: parallelStop }
    const all = state.parallel ?? []
    const left = all.filter((e) => !e.done)
    if (left.length) state.parallel = left
    else delete state.parallel
    const results = all.flatMap((e) => (e.done ? [e.done] : []))
    const written = [
      ...new Set(
        results.flatMap((r) => (Array.isArray(r.arquivos_gravados) ? r.arquivos_gravados.filter((f): f is string => typeof f === 'string') : []))
      )
    ]
    return { results, written }
  }

  const waitSubagents = async (): Promise<ToolOutcome> => {
    // Neither analyst sees the other's map before the main analyst's own
    // candidate themes exist, so the dossier can say they were independent.
    const rival = (state.parallel ?? []).some((e) => e.args.funcao === 'rival')
    if (rival && !(await existingFiles(spec.runId)).has(OWN_MAP)) return { content: `erro: ${WAIT_RIVAL_FIRST}`, isError: true }
    const got = await collect()
    if ('stop' in got) throw new ToolRunStop(got.stop)
    // Saved with the delivery, so a result is delivered once even across a crash.
    return { content: JSON.stringify({ resultados: got.results }), written: got.written, after: async () => {} }
  }

  /** What the main analyst may not do while an evaluator works in parallel:
   *  read or write in its folder, or anonymise the corpus it is reading. */
  const parallelBefore = (call: ToolCall): ToolOutcome | null => {
    const open = state.parallel
    if (!open?.length || call.name === OPEN_SUBAGENT || call.name === WAIT_SUBAGENTS) return null
    if (call.name === ANONYMIZE) return open.some((e) => !e.done) ? { content: `erro: ${ANONYMIZE_WHILE_OPEN}`, isError: true } : null
    for (const path of pathsOf(call)) {
      const owner = open.find((e) => inFolder(path, e.pasta))
      if (owner) {
        return {
          content: `erro: a pasta ${owner.pasta} é do avaliador ${owner.index}, que trabalha em paralelo; chame aguardar_subagentes antes de ler ou gravar nela`,
          isError: true
        }
      }
    }
    return null
  }

  // A subagent may also read what it wrote itself in this run. Only the
  // tools offered to this conversation run.
  const offered = new Set(spec.tools.map((t) => t.name))
  const hidden = spec.corpusHidden ? { corpusHidden: true } : {}
  const ctx: ToolContext =
    spec.role === 'sub'
      ? {
          role: 'sub',
          offered,
          readable: [...new Set([...(spec.readable ?? []), ...state.filesWritten].map(normalizePath))],
          ...hidden,
          ...(spec.writeRoot ? { writeRoot: spec.writeRoot } : {})
        }
      : { role: 'main', offered, openSubagent, ...(flow ? { waitSubagents } : {}), ...hidden }
  if (blocks) ctx.blocks = { read: (a) => blocks.read(a), close: (a) => blocks.close(a) }
  readableNow = () => ctx.readable ?? []

  // This conversation's evidence record and quotation files, in the guided
  // flow: the rival keeps its own in rival/.
  const evidence =
    spec.blocksAs === 'rival'
      ? { registro: `${RIVAL_FOLDER}evidencias.jsonl`, citacoes: RIVAL_QUOTES, verificacao: RIVAL_QUOTE_CHECK }
      : { registro: 'evidencias.jsonl', citacoes: 'citacoes.jsonl', verificacao: 'verificacao-citacoes.jsonl' }
  const corpusFolder = spec.corpusHidden ? 'corpus-anonimizado' : 'corpus'
  const canRead = (p: string): void => {
    if (ctx.readable && !ctx.readable.includes(p)) ctx.readable.push(p)
  }

  /**
   * Extracts the literal quotations of the evidence record and checks them
   * against the corpus, as the main analyst would with `auditar_analise
   * citacoes` and `verificar_citacoes`. The program does it after every change
   * to the record, so the model does not spend two calls per block on it.
   */
  const checkEvidence = async (): Promise<ToolOutcome> => {
    const run = (name: string, args: Record<string, unknown>) => runTool(spec.runId, { id: `programa-${name}`, name, arguments: args }, ctx)
    const extracted = await run(AUDIT, { subcomando: 'citacoes', registro: evidence.registro, output: evidence.citacoes })
    if (extracted.isError) return extracted
    canRead(evidence.citacoes)
    let literal: unknown
    try {
      literal = (JSON.parse(extracted.content) as { resumo?: { excertos_literais?: unknown } }).resumo?.excertos_literais
    } catch {
      literal = undefined
    }
    if (literal === 0) return { content: JSON.stringify({ excertos_literais: 0 }), written: [evidence.citacoes] }
    const checked = await run(CHECK_QUOTES, { modo: 'verificar', input: evidence.citacoes, base: corpusFolder, output: evidence.verificacao })
    if (checked.isError) return checked
    canRead(evidence.verificacao)
    // A quotation found word for word at another line of the same document
    // only needs its text and line taken from the corpus: the program does it
    // and checks once more, so the model spends no call on a mechanical fix.
    const fixed = await fixRelocated()
    let final = checked
    if (fixed.length) {
      const again = await run(AUDIT, { subcomando: 'citacoes', registro: evidence.registro, output: evidence.citacoes })
      if (!again.isError) {
        const rechecked = await run(CHECK_QUOTES, { modo: 'verificar', input: evidence.citacoes, base: corpusFolder, output: evidence.verificacao })
        if (!rechecked.isError) final = rechecked
      }
    }
    const quotes = quotesOf({ modo: 'verificar' }, final.content)
    if (quotes) hooks.progress({ calls: state.calls, quotes })
    let content = final.content
    if (fixed.length) {
      try {
        content = JSON.stringify({ ...(JSON.parse(final.content) as Record<string, unknown>), corrigidas_pelo_programa: fixed })
      } catch {
        // The check's answer stays as it is.
      }
    }
    return { content, written: [evidence.citacoes, evidence.verificacao, ...(fixed.length ? [evidence.registro] : [])] }
  }

  /**
   * Corrects in the evidence record the literal excerpts the last check found
   * in the same document at another place: `relocalizado` takes the corpus's
   * exact text and its lines, as the skill tells the analyst to do, and a
   * text found exactly at one other line takes that line. Every other line of
   * the record stays as it was. Returns the ids corrected.
   */
  const fixRelocated = async (): Promise<string[]> => {
    const check = await readWhole(spec.runId, evidence.verificacao)
    const record = await readWhole(spec.runId, evidence.registro)
    if (!check || !record) return []
    const fixes = new Map<string, { texto?: string; localizador: string }>()
    for (const raw of check.split('\n')) {
      if (!raw.trim()) continue
      let row: Record<string, unknown>
      try {
        row = JSON.parse(raw) as Record<string, unknown>
      } catch {
        continue
      }
      const id = row.citation_id
      if (typeof id !== 'string') continue
      const sameSource = row.relocated_source === undefined || row.relocated_source === row.source
      if (row.status === 'relocalizado' && sameSource && typeof row.candidate_exact === 'string' && typeof row.relocated_locator === 'string' && row.relocated_locator) {
        fixes.set(id, { texto: row.candidate_exact, localizador: row.relocated_locator })
      } else if (row.status === 'exact_locator_mismatch' && Array.isArray(row.computed_locators) && row.computed_locators.length === 1) {
        const at = row.computed_locators[0]
        if (typeof at === 'string' && at) fixes.set(id, { localizador: at })
      }
    }
    if (!fixes.size) return []
    const fixed: string[] = []
    const lines = record.split('\n').map((raw) => {
      if (!raw.trim()) return raw
      try {
        const r = JSON.parse(raw) as Record<string, unknown>
        const fix = typeof r.id === 'string' && r.tipo === 'excerto' && r.forma === 'literal' ? fixes.get(r.id) : undefined
        if (!fix) return raw
        fixed.push(r.id as string)
        return JSON.stringify({ ...r, ...(fix.texto !== undefined ? { texto: fix.texto } : {}), localizador: fix.localizador })
      } catch {
        return raw
      }
    })
    if (!fixed.length) return []
    const wrote = await runTool(spec.runId, { id: 'programa-correcao', name: WRITE_FILE, arguments: { caminho: evidence.registro, texto: lines.join('\n') } }, ctx)
    return wrote.isError ? [] : fixed
  }

  /** The literal quotations of this conversation's last check that are still
   *  not `verified_exact`, as `id (status)`. */
  const brokenQuotes = async (): Promise<string[]> => {
    const check = await readWhole(spec.runId, evidence.verificacao)
    if (!check) return []
    const out: string[] = []
    for (const raw of check.split('\n')) {
      if (!raw.trim()) continue
      try {
        const row = JSON.parse(raw) as Record<string, unknown>
        if (row.status !== 'verified_exact') out.push(`${String(row.citation_id ?? '?')} (${String(row.status ?? '?')})`)
      } catch {
        // Not a line of the check.
      }
    }
    return out
  }

  /** Adds a block's evidence lines to the record, then checks the quotations. */
  const addRecords = async (rows: Record<string, unknown>[]): Promise<ToolOutcome> => {
    const current = await readWhole(spec.runId, evidence.registro)
    const lead = current && !current.endsWith('\n') ? '\n' : ''
    const texto = lead + rows.map((r) => JSON.stringify(r)).join('\n') + '\n'
    const added = await runTool(spec.runId, { id: 'programa-registros', name: APPEND_FILE, arguments: { caminho: evidence.registro, texto } }, ctx)
    if (added.isError) return added
    canRead(evidence.registro)
    const checked = await checkEvidence()
    return { ...checked, written: [evidence.registro, ...(checked.written ?? [])] }
  }

  /** The key of an audit or quote check, by tool and arguments. */
  const scriptKey = (call: ToolCall): string | null =>
    spec.flow === 2 && (call.name === AUDIT || call.name === CHECK_QUOTES) ? `${call.name}:${JSON.stringify(call.arguments ?? {})}` : null

  /** An audit or quote check asked again with no file changed since the same
   *  call ran: the short answer instead of running it. */
  const unchangedScript = (call: ToolCall): ToolOutcome | null => {
    const key = scriptKey(call)
    const last = key ? state.scripts?.[key] : undefined
    if (!last || last.at !== (state.changes ?? 0)) return null
    let previous: unknown
    try {
      previous = last.content.length <= 1500 ? (JSON.parse(last.content) as unknown) : undefined
    } catch {
      previous = undefined
    }
    return { content: JSON.stringify({ sem_mudanca: true, aviso: NO_CHANGE, ...(previous !== undefined ? { resultado_anterior: previous } : {}) }) }
  }

  /** Once a block is closed, its text leaves the conversation: every earlier
   *  `ler_bloco` answer for it keeps its file and lines and loses the text. */
  const dropBlockText = (bloco: string, current: ToolResult[]): void => {
    const id = bloco.trim().toUpperCase()
    const readIds = new Set<string>()
    for (const turn of state.turns) {
      if (turn.role !== 'assistant') continue
      for (const c of turn.toolCalls) {
        const b = (c.arguments as { bloco?: unknown } | undefined)?.bloco
        if (c.name === READ_BLOCK && typeof b === 'string' && b.trim().toUpperCase() === id) readIds.add(c.id)
      }
    }
    const shrink = (r: ToolResult): void => {
      if (!readIds.has(r.toolCallId) || r.isError) return
      try {
        const reply = JSON.parse(r.content) as Record<string, unknown>
        if (typeof reply.texto !== 'string') return
        delete reply.texto
        r.content = JSON.stringify({ ...reply, texto_omitido: BLOCK_TEXT_DROPPED })
      } catch {
        // Not a block's answer.
      }
    }
    for (const turn of state.turns) if (turn.role === 'tool') turn.results.forEach(shrink)
    current.forEach(shrink)
  }

  /** Opens the rival in parallel for the main analyst, once, when it writes
   *  its first F1 file: F0 is settled by then, and the rival gets the corpus
   *  and the constitution only. Null when it is not due or could not open. */
  const autoRival = async (): Promise<Record<string, unknown> | null> => {
    if (!spec.autoRival || !flow || state.opened?.rival || (state.parallel ?? []).some((e) => e.args.funcao === 'rival')) return null
    const existing = [...(await existingFiles(spec.runId))].sort()
    const corpusDocs = existing.filter((p) => p.startsWith(`${corpusFolder}/`))
    const constitution = existing.filter((p) => /^saida\/00-[^/]+\.md$/i.test(p))
    if (!corpusDocs.length) return null
    const opened = await openParallel({
      instrucoes: RIVAL_AUTO_INSTRUCTIONS,
      arquivos: [...constitution, ...corpusDocs],
      funcao: 'rival',
      fase: 'F2',
      em_paralelo: true,
      entrega: [`${RIVAL_FOLDER}evidencias.jsonl`, `${RIVAL_FOLDER}03-temas-candidatos.md`]
    })
    if (opened.isError) {
      warn('auto-rival-not-opened')
      return null
    }
    return { ...(JSON.parse(opened.content) as Record<string, unknown>), aviso: RIVAL_AUTO_NOTE }
  }

  /** Joins what the program did after a call to the call's own answer. */
  const withExtra = (outcome: ToolOutcome, extra: Record<string, unknown>, written: string[] = []): ToolOutcome => {
    let content: string
    try {
      content = JSON.stringify({ ...(JSON.parse(outcome.content) as Record<string, unknown>), ...extra })
    } catch {
      content = `${outcome.content}\n${JSON.stringify(extra)}`
    }
    return { ...outcome, content, ...(written.length ? { written: [...new Set([...(outcome.written ?? []), ...written])] } : {}) }
  }

  /**
   * What the guided flow does after a call that ran: remembers audits and
   * quote checks, so one asked again with nothing changed is not run again;
   * checks the quotations whenever the evidence record changes; and opens the
   * rival when the main analyst writes its first F1 file.
   */
  const guidedAfter = async (call: ToolCall, outcome: ToolOutcome): Promise<ToolOutcome> => {
    if (spec.flow !== 2) return outcome
    const key = scriptKey(call)
    if (key) {
      state.scripts = { ...(state.scripts ?? {}), [key]: { at: state.changes ?? 0, content: outcome.content } }
      return outcome
    }
    if (outcome.written?.length) state.changes = (state.changes ?? 0) + 1
    const written = (outcome.written ?? []).map(normalizePath)
    let out = outcome
    if (spec.blocksAs && [WRITE_FILE, APPEND_FILE, EDIT_FILE].includes(call.name) && written.includes(evidence.registro)) {
      // The record was just written: an evaluator may read it from now on.
      canRead(evidence.registro)
      const checked = await checkEvidence()
      let conferencia: unknown = checked.content
      try {
        conferencia = JSON.parse(checked.content)
      } catch {
        // An error answer stays as text.
      }
      out = withExtra(out, { conferencia_automatica: conferencia }, checked.isError ? [] : (checked.written ?? []))
    }
    if (spec.role === 'main' && written.some((p) => phaseFileNumber(p) === 1)) {
      const rival = await autoRival()
      if (rival) out = withExtra(out, { rival_aberto: rival })
    }
    return out
  }

  // One line per model call, with numbers and tool names only, so the time
  // an analysis takes can be measured. A tool name the model made up is not
  // copied: it is the model's own text. A log that cannot be written is
  // reported once and never stops the analysis.
  let logFailed = false
  const logCall = async (reply: ModelReply, inicio: string, ms: number): Promise<void> => {
    const log = spec.callLog
    if (!log) return
    const line = {
      conversa: log.conversa,
      ...(log.funcao ? { funcao: log.funcao } : {}),
      ...(log.fase ? { fase: log.fase } : {}),
      segmento: state.segment,
      esforco: spec.model.effort,
      inicio,
      duracao_ms: ms,
      ...(reply.usage ? { tokens_enviados: reply.usage.inputTokens, tokens_recebidos: reply.usage.outputTokens } : {}),
      ferramentas: reply.turn.toolCalls.map((c) => (offered.has(c.name) ? c.name : 'outra')),
      parada: reply.stop
    }
    try {
      await callRust('ai.calls.append', { id: spec.runId, line })
    } catch {
      if (!logFailed) warn('call-log-not-written')
      logFailed = true
    }
  }

  const drive = async (): Promise<AgentResult> => {
  try {
    // Evaluators saved open in parallel go on from their saved conversations.
    for (const entry of state.parallel ?? []) if (!entry.done && !running.has(entry.index)) launch(entry)
    // A subagent's result was saved but its line or end step may not have
    // run: finish them before anything else, so a missing line is recorded.
    if (state.afterPending) {
      await finishSubagent()
      await save()
    }
    for (;;) {
      const last = state.turns[state.turns.length - 1]

      // A reply whose tool calls have no results yet: run those still missing.
      if (last?.role === 'assistant' && last.toolCalls.length > 0) {
        const results: ToolResult[] = state.pendingResults ?? []
        for (const [i, call] of last.toolCalls.entries()) {
          if (results.some((r) => r.toolCallId === call.id)) continue
          let outcome: ToolOutcome
          // Said before the tool runs: a long read or audit shows as such.
          hooks.progress({ calls: state.calls, activity: activityOf(call.name, call.arguments) })
          try {
            const blocked = (flow ? await flow.before(call) : null) ?? parallelBefore(call)
            const unchanged = blocked ? null : unchangedScript(call)
            outcome = blocked ?? unchanged ?? (await runTool(spec.runId, call, ctx))
            const replaced = flow && !blocked && !unchanged ? await flow.after(call, outcome) : null
            if (replaced) outcome = { ...outcome, content: replaced }
            if (!blocked && !unchanged && !outcome.isError) outcome = await guidedAfter(call, outcome)
          } catch (err) {
            if (err instanceof ToolRunStop) {
              const stopped = err.outcome as AgentResult
              return finish(stopped.status, '', stopped.error, stopped.cause)
            }
            throw err
          }
          results.push({ toolCallId: call.id, content: outcome.content, ...(outcome.isError ? { isError: true } : {}) })
          if (call.name === CLOSE_BLOCK && !outcome.isError && spec.flow === 2) {
            const b = (call.arguments as { bloco?: unknown } | undefined)?.bloco
            if (typeof b === 'string') dropBlockText(b, results)
          }
          if (call.name === READ_FILE && !outcome.isError) {
            noteRead(call.arguments, outcome.content)
            const repeated = repeatedRead(call.arguments, outcome.content)
            if (repeated) results[results.length - 1]!.content = repeated
          }
          if (call.name === READ_BLOCK && !outcome.isError) {
            // The block's file, so the window counts the corpus documents opened.
            const file = blockFileOf(outcome.content)
            if (file) hooks.progress({ calls: state.calls, activity: { ...activityOf(call.name, call.arguments), file } })
          }
          if (call.name === CHECK_QUOTES && !outcome.isError) {
            const quotes = quotesOf(call.arguments, outcome.content)
            if (quotes) hooks.progress({ calls: state.calls, quotes })
            const limited = quoteRound(call.arguments, outcome.content)
            if (limited) results[results.length - 1]!.content = limited
          }
          for (const file of outcome.written ?? []) {
            const p = normalizePath(file)
            addWritten(p)
            if (p === notesFile) state.notesWritten = true
            else state.segmentWrote = true
            if (ctx.readable && !ctx.readable.includes(p)) ctx.readable.push(p)
            hooks.progress({ calls: state.calls, lastFile: p })
          }
          // Each finished call is saved, except the last one of a plain
          // round, which the round's own save covers.
          if (i < last.toolCalls.length - 1 || outcome.after) {
            state.pendingResults = results
            await save()
          }
          await outcome.after?.()
        }
        delete state.pendingResults
        state.turns.push({ role: 'tool', results })
        if (state.notesAsked !== undefined && (state.notesWritten || state.notesAsked >= MAX_NOTES_REPLIES)) {
          const why = newSegment()
          if (why) {
            await save()
            return finish('error', '', why)
          }
        } else if (state.notesPending) {
          pushUser()
        }
        await save()
        continue
      }

      // A saved final reply (the run stopped right after it): judge it again.
      if (last?.role === 'assistant') {
        if (state.refused) return finish('error', last.content, 'refusal')
        const ended = await endReply(last.content)
        if (ended) return ended
        await save()
        continue
      }

      if (parallelStop) return fromParallel()
      const stop = shouldStop()
      if (stop === 'pause') return finish('paused', '')
      if (stop === 'cancel') return finish('cancelled', '')

      const sentTurns = state.turns.length
      hooks.progress({ calls: state.calls, activity: { kind: 'model' } })
      let reply: ModelReply
      const started = Date.now()
      try {
        reply = await agentDeps.complete(spec.model, spec.system, state.turns, spec.tools, {
          sessionId: spec.sessionId,
          signal: local.signal
        })
      } catch (err) {
        if (isAbort(err, local.signal)) {
          if (parallelStop) return fromParallel()
          return finish(hooks.shouldStop() === 'pause' ? 'paused' : 'cancelled', '')
        }
        if (err instanceof ContextError) {
          // Once: a new segment from the notes and the files. Twice in a row: an error.
          if (state.forcedSwitch) return finish('error', '', 'context-overflow', err)
          const why = newSegment(true)
          if (why) return finish('error', '', why, err)
          state.forcedSwitch = true
          await save()
          continue
        }
        // Limits and credentials are never retried here: the run ends and
        // the caller decides (wait for the limit, ask to reconnect).
        if (isProviderFailure(err)) return finish('error', '', err.message, err)
        return finish('error', '', codeOf(err))
      }

      state.calls += 1
      delete state.forcedSwitch
      await logCall(reply, new Date(started).toISOString(), Date.now() - started)
      const size = reply.usage?.inputTokens ?? estimateTokens(spec.system, state.turns, spec.tools)
      state.turns.push(reply.turn)
      hooks.progress({ calls: state.calls })

      if (reply.stop === 'refusal') {
        state.refused = true
        await save()
        return finish('error', reply.turn.content, 'refusal')
      }

      // The first request of a segment is not judged: a new segment could
      // not make it any smaller.
      const limit = CONTEXT_SHARE * contextTokensOf(spec.model)
      if (state.notesAsked === undefined && !state.notesPending && sentTurns > 1 && size > limit) {
        state.notesPending = true
      }
      if (state.notesAsked !== undefined) state.notesAsked += 1

      if (reply.turn.toolCalls.length > 0) {
        state.idle = 0
        delete state.lengthStops
        await save()
        continue
      }
      if (state.notesAsked !== undefined) {
        // The model answered the notes request without tools: move on.
        const why = newSegment()
        await save()
        if (why) return finish('error', reply.turn.content, why)
        continue
      }
      if (reply.stop === 'length') {
        state.lengthStops = (state.lengthStops ?? 0) + 1
        if (state.lengthStops >= MAX_LENGTH_CONTINUES) {
          await save()
          return finish('error', reply.turn.content, 'output-limit-loop')
        }
        pushUser(CONTINUE_MESSAGE)
        await save()
        continue
      }
      delete state.lengthStops
      const ended = await endReply(reply.turn.content)
      await save()
      if (ended) return ended
    }
  } catch (err) {
    if (err instanceof SaveFailed) return finish('error', '', 'state-save-failed')
    return finish('error', '', codeOf(err))
  }
  }

  const result = await drive()
  if (running.size === 0) return result
  // The main analyst stopped with evaluators still working: they stop too,
  // each saving its conversation, and stay open for a resumed run.
  parallelStop ??= { status: result.status === 'cancelled' ? 'cancelled' : 'paused', text: '', filesWritten: [], calls: 0 }
  local.abort()
  while (running.size) await Promise.allSettled([...running.values()])
  try {
    await hooks.save(clone(state))
  } catch {
    // The result below is what the run reports; the last saved step stays on disk.
  }
  return { ...result, calls: state.calls }
}
