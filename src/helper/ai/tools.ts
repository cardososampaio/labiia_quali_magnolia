/**
 * The tools the model calls during an analysis, and how each call runs.
 *
 * Every file path goes to the app, whose workspace gate decides what may be
 * read or written; nothing here touches the disk. A subagent is further held
 * to `skill/` and the files it was given, checked here before the app is
 * asked, so it works from files and never from the main conversation.
 *
 * When the program anonymised the corpus, the original `corpus/` is refused
 * to every tool of the run (reads, listings and the scripts' paths), so the
 * model only ever sees `corpus-anonimizado/`. The app refuses it too.
 *
 * A failed call comes back as a result marked `isError`, so the model can
 * correct itself and the analysis goes on. Error texts are the app's short
 * codes, never file contents.
 */
import { callRust } from '../protocol'
import { FASES, FUNCOES, type Fase, type Funcao } from './atr-funcoes'
import { closestPart } from './near-match'
import { scrub } from './providers/errors'
import type { ToolCall, ToolSpec } from './providers/types'

export const LIST_FILES = 'listar_arquivos'
export const READ_FILE = 'ler_arquivo'
export const WRITE_FILE = 'gravar_arquivo'
export const APPEND_FILE = 'acrescentar_arquivo'
export const EDIT_FILE = 'editar_arquivo'
export const CHECK_QUOTES = 'verificar_citacoes'
export const AUDIT = 'auditar_analise'
export const ANONYMIZE = 'anonimizar'
export const OPEN_SUBAGENT = 'abrir_subagente'
export const WAIT_SUBAGENTS = 'aguardar_subagentes'

/** The read-only skill folder every conversation may read. */
const SKILL_PREFIX = 'skill/'
/** The scripts and the anonymiser can take long on a large corpus. */
const LONG_CALL_MS = 600000

export const fileTools: ToolSpec[] = [
  {
    name: LIST_FILES,
    description:
      'Lista os arquivos da pasta da análise, com o caminho relativo e o tamanho em bytes. ' +
      'skill/ e corpus/ são somente leitura.',
    parameters: { type: 'object', properties: {}, additionalProperties: false }
  },
  {
    name: READ_FILE,
    description:
      'Lê um arquivo de texto da pasta da análise. Devolve no máximo 60000 caracteres por vez: ' +
      '{ texto, total_caracteres, proximo_offset }. Se proximo_offset não for nulo, chame de novo ' +
      'com offset = proximo_offset para ler o restante.',
    parameters: {
      type: 'object',
      properties: {
        caminho: { type: 'string', description: 'Caminho relativo à pasta da análise, com /.' },
        offset: { type: 'integer', minimum: 0, description: 'Caractere de onde começar (padrão 0).' }
      },
      required: ['caminho'],
      additionalProperties: false
    }
  },
  {
    name: WRITE_FILE,
    description:
      'Grava um arquivo de texto na pasta da análise, substituindo o que houver no caminho. ' +
      'Caminho relativo, com /. Não grava em skill/, corpus/, corpus-anonimizado/, contexto/ nem nos arquivos do programa.',
    parameters: {
      type: 'object',
      properties: {
        caminho: { type: 'string', description: 'Caminho relativo à pasta da análise, com /.' },
        texto: { type: 'string', description: 'Conteúdo completo do arquivo.' }
      },
      required: ['caminho', 'texto'],
      additionalProperties: false
    }
  },
  {
    name: APPEND_FILE,
    description:
      'Acrescenta texto ao fim de um arquivo da pasta da análise, sem regravar o que já está nele; cria o arquivo se ele não existir. ' +
      'Use para gravar uma parte de cada vez (uma linha nova de um JSONL, a codificação de mais um documento). ' +
      'O texto entra exatamente como enviado: inclua a quebra de linha que quiser no início ou no fim. ' +
      'Mesmas proibições de gravar_arquivo.',
    parameters: {
      type: 'object',
      properties: {
        caminho: { type: 'string', description: 'Caminho relativo à pasta da análise, com /.' },
        texto: { type: 'string', description: 'Texto a acrescentar ao fim do arquivo.' }
      },
      required: ['caminho', 'texto'],
      additionalProperties: false
    }
  },
  {
    name: EDIT_FILE,
    description:
      'Corrige partes de um arquivo existente da pasta da análise sem regravá-lo inteiro. Cada troca substitui trecho_atual por novo_trecho. ' +
      'Cada trecho_atual precisa aparecer exatamente uma vez no arquivo: copie-o com espaços e quebras de linha, ' +
      'e inclua texto vizinho se ele se repetir. Se algum trecho não for encontrado ou se repetir, nada é gravado ' +
      'e a resposta diz qual troca falhou. Mesmas proibições de gravar_arquivo.',
    parameters: {
      type: 'object',
      properties: {
        caminho: { type: 'string', description: 'Caminho relativo à pasta da análise, com /.' },
        trocas: {
          type: 'array',
          minItems: 1,
          items: {
            type: 'object',
            properties: {
              trecho_atual: { type: 'string' },
              novo_trecho: { type: 'string' }
            },
            required: ['trecho_atual', 'novo_trecho'],
            additionalProperties: false
          }
        }
      },
      required: ['caminho', 'trocas'],
      additionalProperties: false
    }
  }
]

export const READ_BLOCK = 'ler_bloco'
export const CLOSE_BLOCK = 'fechar_bloco'
/** The phases in which a block is closed, and the decisions each allows. */
export const BLOCK_DECISIONS = {
  F1: ['lido'],
  F2: ['codificado', 'sem_material'],
  F4: ['coberto', 'nao_representado']
} as const
/** Decisions that need the reason written down. */
export const DECISIONS_WITH_REASON = new Set(['sem_material', 'nao_representado'])

/** The corpus blocks of the guided flow (`blocks.ts`). */
export const blockTools: ToolSpec[] = [
  {
    name: READ_BLOCK,
    description:
      'Lê um bloco do corpus, pelo identificador de programa/blocos.jsonl (B01, B02, …). Devolve { bloco, arquivo, linhas, ' +
      'total_blocos, texto }; as linhas são as do arquivo do corpus, para os localizadores. Sempre devolve o texto, ' +
      'mesmo que o bloco já tenha sido lido: releia o bloco em cada fase antes de fechá-lo.',
    parameters: {
      type: 'object',
      properties: { bloco: { type: 'string', description: 'Identificador do bloco, como B04.' } },
      required: ['bloco'],
      additionalProperties: false
    }
  },
  {
    name: CLOSE_BLOCK,
    description:
      'Registra a decisão sobre um bloco numa fase, depois de lê-lo com ler_bloco nesta fase. ' +
      'F1: lido. F2: codificado (gravou os excertos e códigos do bloco) ou sem_material (nada relevante para a pergunta). ' +
      'F4: coberto (o bloco foi relido contra os temas) ou nao_representado (há material que nenhum tema cobre). ' +
      'razao é obrigatória em sem_material e nao_representado. O programa grava a decisão em programa/blocos-estado.jsonl. ' +
      'Em registros, mande as linhas do registro de evidências deste bloco (excertos, códigos), cada uma como objeto no formato da skill: ' +
      'o programa acrescenta-as ao registro, extrai as citações literais, confere-as no corpus e devolve a conferência em "conferencia". ' +
      'Assim um bloco é gravado, conferido e fechado numa chamada só.',
    parameters: {
      type: 'object',
      properties: {
        bloco: { type: 'string' },
        fase: { type: 'string', enum: Object.keys(BLOCK_DECISIONS) },
        decisao: { type: 'string', enum: [...new Set(Object.values(BLOCK_DECISIONS).flat())] },
        razao: { type: 'string' },
        registros: { type: 'array', items: { type: 'object' }, description: 'Linhas do registro de evidências deste bloco, uma por objeto.' }
      },
      required: ['bloco', 'fase', 'decisao'],
      additionalProperties: false
    }
  }
]

/** What the app's `ai.tools.descriptions` answers: the descriptions kept
 *  next to the tools themselves, in the `labiia-atr` crate. */
export interface ToolDescriptions {
  auditar_analise: string
  anonimizar: string
}

/** Asks the app for the tool descriptions; once per run is enough. */
export async function loadToolDescriptions(): Promise<ToolDescriptions> {
  const reply = await callRust<Partial<ToolDescriptions> | null>('ai.tools.descriptions', {})
  const audit = reply?.auditar_analise
  const anonymize = reply?.anonimizar
  if (typeof audit !== 'string' || typeof anonymize !== 'string') throw new Error('invalid-descriptions')
  return { auditar_analise: audit, anonimizar: anonymize }
}

const AUDIT_SUBCOMMANDS = ['integridade', 'citacoes', 'tabelas', 'privacidade', 'sobrealegacao', 'homogeneizacao', 'aptidao']
const AUDIT_PATHS = ['registro', 'verificacao', 'saida', 'templates', 'manifesto', 'leitura', 'nomes', 'respostas'] as const
const AUDIT_LISTS = ['relatorio', 'relatorios'] as const
const QUOTE_PATHS = ['dir', 'input', 'base'] as const

const pathProperty = { type: 'string' }
const listProperty = { type: 'array', items: { type: 'string' } }

export function atrTools(descriptions: ToolDescriptions): ToolSpec[] {
  return [
    {
      name: CHECK_QUOTES,
      description:
        'Executa scripts/verificar_citacoes.py da skill sobre a pasta da análise. ' +
        'modo "inventario": { dir, output } grava em output o inventário dos arquivos de dir (o manifesto do corpus). ' +
        'modo "verificar": { input, base, output } confere cada excerto literal de input (JSONL) contra as fontes em base ' +
        'e grava o resultado em output. Devolve { exit_code, linhas, resumo }; as linhas ficam em output. ' +
        'No modo "verificar" devolve também falhas: até 50 citações que não ficaram verified_exact, com citation_id e status ' +
        '(e a linha do input, para registro inválido). Para relocalizado e substituir, as 20 primeiras trazem candidato ' +
        '(o texto exato do corpus), fonte, localizador e, em substituir, similaridade; candidato_longo diz que o texto é longo demais ' +
        'e está só em output. Corrija com editar_arquivo, sem regravar o arquivo inteiro. ' +
        'Caminhos relativos à pasta da análise.',
      parameters: {
        type: 'object',
        properties: {
          modo: { type: 'string', enum: ['inventario', 'verificar'] },
          dir: pathProperty,
          input: pathProperty,
          base: pathProperty,
          output: pathProperty
        },
        required: ['modo', 'output'],
        additionalProperties: false
      }
    },
    {
      name: AUDIT,
      description: descriptions.auditar_analise,
      parameters: {
        type: 'object',
        properties: {
          subcomando: { type: 'string', enum: AUDIT_SUBCOMMANDS },
          ...Object.fromEntries(AUDIT_PATHS.map((key) => [key, pathProperty])),
          ...Object.fromEntries(AUDIT_LISTS.map((key) => [key, listProperty])),
          limiar: { type: 'number' },
          output: pathProperty
        },
        // The app always writes the result to `output`, so the tool needs it
        // even where the script's own help calls it optional.
        required: ['subcomando', 'output'],
        additionalProperties: false
      }
    }
  ]
}

export function anonymizeTool(descriptions: ToolDescriptions): ToolSpec {
  return {
    name: ANONYMIZE,
    description: descriptions.anonimizar,
    parameters: {
      type: 'object',
      properties: {
        nomes: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              texto: { type: 'string' },
              classe: { type: 'string', enum: ['PESSOA', 'LOCAL', 'ORG', 'CONTATO'] }
            },
            required: ['texto', 'classe'],
            additionalProperties: false
          }
        }
      },
      required: ['nomes'],
      additionalProperties: false
    }
  }
}

export const subagentTool: ToolSpec = {
  name: OPEN_SUBAGENT,
  description:
    'Abre um subagente: uma conversa nova, que recebe só as instruções e a lista de arquivos, nunca esta conversa. ' +
    'Ele lê apenas skill/ e os arquivos listados, grava arquivos normalmente e devolve { texto, arquivos_gravados }. ' +
    'Use onde a skill manda fazer uma tarefa em contexto limpo (analista rival, contestação, avaliação). ' +
    'A primeira linha das instruções diz a função do subagente. ' +
    'funcao e fase dizem qual função da skill ele cumpre e em que fase; o programa recusa o que passar do limite de cada função ' +
    '(por exemplo, um avaliador de portão por fase, um analista rival por análise) e diz o que fazer. ' +
    'revisao_dirigida: true abre a única reavaliação permitida de portão, contestação ou adequação, só do que falhou. ' +
    'caso: o nome do caso, quando o corpus tem casos múltiplos. ' +
    'entrega: os arquivos que o subagente precisa gravar antes de terminar; sem eles, ele continua trabalhando. ' +
    'O analista rival só termina depois de ler até o fim cada arquivo do corpus recebido. ' +
    'O subagente usa o modelo dos avaliadores independentes escolhido pelo pesquisador, ou o desta conversa quando não houver escolha. ' +
    'Se a execução for interrompida durante o subagente, ele continua de onde parou ao retomar.',
  parameters: {
    type: 'object',
    properties: {
      instrucoes: { type: 'string' },
      arquivos: { type: 'array', items: { type: 'string' } },
      funcao: { type: 'string', enum: [...FUNCOES] },
      fase: { type: 'string', enum: [...FASES] },
      revisao_dirigida: { type: 'boolean' },
      caso: { type: 'string' },
      entrega: { type: 'array', items: { type: 'string' } },
      // Accepted from analyses whose instructions still ask for it; the
      // program chooses the model.
      usar_modelo_secundario: { type: 'boolean', description: 'Sem efeito; o programa escolhe o modelo.' }
    },
    required: ['instrucoes', 'arquivos', 'funcao', 'fase'],
    additionalProperties: false
  }
}

/** Evaluators that may work at the same time as the main analyst: they judge
 *  a map, not the step the main analyst is waiting on. Gates and adequacy
 *  run one at a time, because the correction depends on their result. */
export const PARALLEL_FUNCOES = ['rival', 'contestador', 'guardiao'] as const

/** The subagent tool of the guided flow: the same, plus work in parallel. */
export const guidedSubagentTool: ToolSpec = {
  ...subagentTool,
  description:
    subagentTool.description +
    ' em_paralelo: true (só rival, contestador e guardiao) inicia o avaliador e devolve na hora { iniciado, indice }, ' +
    'enquanto você segue trabalhando; exige pasta, a pasta onde ele grava (o rival grava em rival/). ' +
    'Enquanto ele trabalha, você não lê nem grava na pasta dele. No máximo 2 avaliadores em paralelo. ' +
    'Os resultados vêm com aguardar_subagentes.',
  parameters: {
    ...subagentTool.parameters,
    properties: {
      ...(subagentTool.parameters as { properties: Record<string, unknown> }).properties,
      em_paralelo: { type: 'boolean' },
      pasta: { type: 'string', description: 'A pasta onde o avaliador em paralelo grava, como rival/.' }
    }
  }
}

export const waitSubagentsTool: ToolSpec = {
  name: WAIT_SUBAGENTS,
  description:
    'Espera os avaliadores abertos com em_paralelo terminarem e devolve, de cada um ainda não entregue, ' +
    '{ indice, funcao, texto, arquivos_gravados } (do rival, só a conclusão e os arquivos). ' +
    'Sem avaliador aberto, devolve os resultados ainda não entregues, ou uma lista vazia. ' +
    'Com o rival aberto, só é aceito depois de saida/03-temas-candidatos.md existir.',
  parameters: { type: 'object', properties: {}, additionalProperties: false }
}

/** The tools of a main conversation. */
export function toolsForRun(descriptions: ToolDescriptions, opts: { anonymize: boolean; guided?: boolean }): ToolSpec[] {
  return [
    ...fileTools,
    ...atrTools(descriptions),
    ...(opts.anonymize ? [anonymizeTool(descriptions)] : []),
    ...(opts.guided ? [guidedSubagentTool, waitSubagentsTool] : [subagentTool])
  ]
}

/** What a subagent may not use: it opens no other subagent, waits for none
 *  and leaves the anonymisation to the main analyst. */
export const MAIN_ONLY_TOOLS = new Set([OPEN_SUBAGENT, ANONYMIZE, WAIT_SUBAGENTS])

export interface SubagentArgs {
  instrucoes: string
  arquivos: string[]
  usar_modelo_secundario?: boolean
  /** Required of a new subagent; a subagent saved open by an earlier
   *  version of the program reopens without them. */
  funcao?: Funcao
  fase?: Fase
  revisao_dirigida?: boolean
  caso?: string
  /** Files the subagent must write before it may finish. */
  entrega?: string[]
  /** In the guided flow, the rival, the contestant and the guardian may work
   *  while the main analyst goes on; each writes only in its `pasta`. */
  em_paralelo?: boolean
  pasta?: string
}

export interface ToolOutcome {
  content: string
  isError?: boolean
  /** Files this call wrote, relative to the analysis folder. */
  written?: string[]
  /** Work to do once the result is saved (a subagent's dossier line). */
  after?: () => Promise<void>
}

export interface ToolContext {
  role: 'main' | 'sub'
  /** A subagent's readable files besides `skill/`, already normalised. */
  readable?: string[]
  /** Runs a subagent; only the main conversation has it. */
  openSubagent?: (args: SubagentArgs) => Promise<ToolOutcome>
  /** Waits for the evaluators working in parallel; only the main conversation of the guided flow has it. */
  waitSubagents?: () => Promise<ToolOutcome>
  /** The names of the tools offered to this conversation. A call to any
   *  other is refused: a model may name a tool it was never given. */
  offered: ReadonlySet<string>
  /** The original `corpus/` is refused (the program anonymised it). */
  corpusHidden?: boolean
  /** Where this conversation may write: folders end in `/`, other entries
   *  are single files. Without it, anywhere the app allows. */
  writeRoot?: readonly string[]
  /** The corpus blocks of the guided flow, for `ler_bloco` and `fechar_bloco`. */
  blocks?: {
    read: (args: Record<string, unknown>) => Promise<ToolOutcome>
    close: (args: Record<string, unknown>) => Promise<ToolOutcome>
  }
}

/** What the rival gets when it writes outside its own folder: its map stays
 *  apart from the main analyst's files, so neither can change the other's. */
export const RIVAL_WRITES_ONLY = 'o analista rival grava só em rival/'

/** Whether a conversation limited to `writeRoot` may write `path`. */
export function mayWriteIn(path: string, writeRoot: readonly string[] | undefined): boolean {
  if (!writeRoot) return true
  const p = normalizePath(path)
  if (p.split('/').some((part) => part === '' || part === '.' || part === '..')) return false
  const lower = p.toLowerCase()
  // Case-blind, as the file systems of Windows and Mac are.
  return writeRoot.some((root) => {
    const r = root.toLowerCase()
    return r.endsWith('/') ? lower.startsWith(r) && lower.length > r.length : lower === r
  })
}

function writeRefused(path: string, ctx: ToolContext): ToolOutcome | null {
  if (mayWriteIn(path, ctx.writeRoot)) return null
  // An evaluator working in parallel keeps to its own folder for the same reason.
  const folder = ctx.writeRoot?.[0]
  return refused(!folder || folder === 'rival/' ? RIVAL_WRITES_ONLY : `este avaliador grava só em ${folder}`)
}

/** What the model gets when it asks for the skill's scripts: the tools do
 *  their work, and reading them only spends the model's context. */
export const SCRIPTS_REFUSED =
  'not-allowed: os scripts não são executados nem precisam ser lidos; as ferramentas verificar_citacoes e auditar_analise ' +
  'fazem esse trabalho, e a descrição delas diz os argumentos e o que devolvem'
/** What the model gets for a file the program keeps for itself. */
export const PROGRAM_FILE_REFUSED = 'not-allowed: arquivo do programa, que não faz parte da análise'

/** Whether `path` is the code of one of the skill's scripts, in any letter
 *  case. The aptitude task and its micro-corpus, also under `scripts/`, are
 *  read by the model and stay readable. */
function isSkillScript(path: string): boolean {
  const parts = normalizePath(path).split('/').filter((part) => part !== '' && part !== '.')
  return (
    parts.length > 2 &&
    parts[0]!.toLowerCase() === 'skill' &&
    parts[1]!.toLowerCase() === 'scripts' &&
    parts[parts.length - 1]!.toLowerCase().endsWith('.py')
  )
}

/** What the model gets when it asks for the original corpus of an anonymised run. */
export const CORPUS_HIDDEN = 'not-allowed: corpus/ não está disponível nesta análise; use corpus-anonimizado/'

/** Whether `path` lies in the original `corpus/` folder, in any letter case. */
export function inOriginalCorpus(path: string): boolean {
  const first = normalizePath(path).split('/').find((part) => part !== '' && part !== '.') ?? ''
  return first.toLowerCase() === 'corpus'
}

/** Whether a call's paths reach the original corpus of an anonymised run. */
function reachesHiddenCorpus(params: Record<string, unknown>, keys: readonly string[], ctx: ToolContext): boolean {
  if (!ctx.corpusHidden) return false
  return keys.some((key) => {
    const value = params[key]
    const paths = Array.isArray(value) ? value : value === undefined ? [] : [value]
    return paths.some((p) => typeof p === 'string' && inOriginalCorpus(p))
  })
}

/**
 * Thrown through `runTool` when the run itself must stop during a tool
 * (a subagent paused, cancelled or hit a provider failure): the call gets
 * no result, so a resumed run repeats it.
 */
export class ToolRunStop extends Error {
  constructor(readonly outcome: unknown) {
    super('tool-run-stop')
    this.name = 'ToolRunStop'
  }
}

/** The same spelling for a path wherever it comes from: `/` separators, NFC. */
export function normalizePath(path: string): string {
  return path.replace(/\\/g, '/').normalize('NFC')
}

/** Whether a subagent may read `path`: anything under `skill/`, or exactly
 *  one of the files it was given. */
export function subagentMayRead(path: string, readable: readonly string[]): boolean {
  const p = normalizePath(path)
  if (p.split('/').some((part) => part === '' || part === '.' || part === '..')) return false
  return p.startsWith(SKILL_PREFIX) || readable.includes(p)
}

class ArgumentError extends Error {}

function text(args: Record<string, unknown>, key: string): string {
  const value = args[key]
  if (typeof value !== 'string' || value === '') throw new ArgumentError(`argumento inválido: ${key}`)
  return value
}

function optionalText(args: Record<string, unknown>, key: string): string | undefined {
  const value = args[key]
  if (value === undefined || value === null) return undefined
  if (typeof value !== 'string') throw new ArgumentError(`argumento inválido: ${key}`)
  return value
}

function optionalList(args: Record<string, unknown>, key: string): string[] | undefined {
  const value = args[key]
  if (value === undefined || value === null) return undefined
  if (!Array.isArray(value) || value.some((v) => typeof v !== 'string')) throw new ArgumentError(`argumento inválido: ${key}`)
  return value as string[]
}

function failure(err: unknown): ToolOutcome {
  const message = err instanceof Error && err.message ? err.message : 'error'
  return { content: `erro: ${scrub(message, [])}`, isError: true }
}

function refused(reason: string): ToolOutcome {
  return { content: `erro: ${reason}`, isError: true }
}

interface FileEntry {
  path: string
  size: number
}

async function listFiles(runId: string, ctx: ToolContext): Promise<ToolOutcome> {
  const entries = (await callRust<FileEntry[]>('ai.workspace.list', { id: runId })) ?? []
  const allowed = ctx.corpusHidden ? entries.filter((e) => !inOriginalCorpus(e.path)) : entries
  const visible = ctx.role === 'sub' ? allowed.filter((e) => subagentMayRead(e.path, ctx.readable ?? [])) : allowed
  return { content: JSON.stringify(visible.map((e) => ({ caminho: e.path, bytes: e.size }))) }
}

async function readFile(runId: string, args: Record<string, unknown>, ctx: ToolContext): Promise<ToolOutcome> {
  const path = text(args, 'caminho')
  const offset = args.offset ?? 0
  if (typeof offset !== 'number' || !Number.isInteger(offset) || offset < 0) throw new ArgumentError('argumento inválido: offset')
  if (ctx.corpusHidden && inOriginalCorpus(path)) return refused(CORPUS_HIDDEN)
  if (isSkillScript(path)) return refused(SCRIPTS_REFUSED)
  if (ctx.role === 'sub' && !subagentMayRead(path, ctx.readable ?? [])) return refused('not-allowed-for-subagent')
  let chunk: { text: string; totalChars: number; nextOffset: number | null }
  try {
    chunk = await callRust<{ text: string; totalChars: number; nextOffset: number | null }>('ai.workspace.read', { id: runId, path, offset })
  } catch (err) {
    // The app refuses the program's own files (the run state, the
    // anonymisation table, the call log); say so in words.
    if (err instanceof Error && err.message === 'not-allowed') return refused(PROGRAM_FILE_REFUSED)
    throw err
  }
  return {
    content: JSON.stringify({ texto: chunk.text, total_caracteres: chunk.totalChars, proximo_offset: chunk.nextOffset ?? null })
  }
}

async function writeFile(runId: string, args: Record<string, unknown>, ctx: ToolContext): Promise<ToolOutcome> {
  const path = text(args, 'caminho')
  const body = args.texto
  if (typeof body !== 'string') throw new ArgumentError('argumento inválido: texto')
  const outside = writeRefused(path, ctx)
  if (outside) return outside
  await callRust('ai.workspace.write', { id: runId, path, text: body })
  return { content: JSON.stringify({ gravado: path }), written: [normalizePath(path)] }
}

/**
 * The whole text of a file, read with the model's own access rules (the
 * hidden corpus and the program's files stay refused), or null when the
 * file does not exist.
 */
async function readWhole(runId: string, path: string): Promise<string | null> {
  let out = ''
  let offset = 0
  for (;;) {
    let chunk: { text: string; nextOffset: number | null }
    try {
      chunk = await callRust<{ text: string; nextOffset: number | null }>('ai.workspace.read', { id: runId, path, offset })
    } catch (err) {
      if (offset === 0 && err instanceof Error && err.message === 'not-found') return null
      throw err
    }
    out += chunk.text
    if (chunk.nextOffset === null || chunk.nextOffset === undefined || chunk.nextOffset <= offset) return out
    offset = chunk.nextOffset
  }
}

/** The original corpus of an anonymised run is refused before anything is
 *  read, with the same answer the reading tools give. */
function mayChange(path: string, ctx: ToolContext): ToolOutcome | null {
  if (ctx.corpusHidden && inOriginalCorpus(path)) return refused(CORPUS_HIDDEN)
  return writeRefused(path, ctx)
}

async function appendFile(runId: string, args: Record<string, unknown>, ctx: ToolContext): Promise<ToolOutcome> {
  const path = text(args, 'caminho')
  const body = args.texto
  if (typeof body !== 'string') throw new ArgumentError('argumento inválido: texto')
  const blocked = mayChange(path, ctx)
  if (blocked) return blocked
  const current = await readWhole(runId, path)
  // A subagent may create a new file, but adds only to one it can read:
  // otherwise it could change a file of the main analyst it was never given.
  if (current !== null && ctx.role === 'sub' && !subagentMayRead(path, ctx.readable ?? [])) return refused('not-allowed-for-subagent')
  await callRust('ai.workspace.write', { id: runId, path, text: (current ?? '') + body })
  return { content: JSON.stringify({ acrescentado: path, criado: current === null }), written: [normalizePath(path)] }
}

interface Swap {
  trecho_atual: string
  novo_trecho: string
}

function swaps(args: Record<string, unknown>): Swap[] {
  const value = args.trocas
  if (!Array.isArray(value) || value.length === 0) throw new ArgumentError('argumento inválido: trocas')
  return value.map((item) => {
    const entry = (item ?? {}) as Record<string, unknown>
    const before = entry.trecho_atual
    const after = entry.novo_trecho
    if (typeof before !== 'string' || before === '' || typeof after !== 'string') throw new ArgumentError('argumento inválido: trocas')
    return { trecho_atual: before, novo_trecho: after }
  })
}

function occurrences(haystack: string, needle: string): number {
  let count = 0
  for (let at = haystack.indexOf(needle); at !== -1; at = haystack.indexOf(needle, at + needle.length)) count += 1
  return count
}

/**
 * Applies every swap or none. Each old fragment must occur exactly once in
 * the text as the earlier swaps left it, so a swap never lands in the wrong
 * place; the reply names the first swap that failed and why.
 */
async function editFile(runId: string, args: Record<string, unknown>, ctx: ToolContext): Promise<ToolOutcome> {
  const path = text(args, 'caminho')
  const list = swaps(args)
  const blocked = mayChange(path, ctx)
  if (blocked) return blocked
  if (ctx.role === 'sub' && !subagentMayRead(path, ctx.readable ?? [])) return refused('not-allowed-for-subagent')
  const current = await readWhole(runId, path)
  if (current === null) return refused('not-found')
  let next = current
  for (const [i, swap] of list.entries()) {
    const found = occurrences(next, swap.trecho_atual)
    if (found !== 1) {
      const why = found === 0 ? 'trecho_atual não encontrado' : `trecho_atual aparece ${found} vezes`
      // The closest part of the file, so the next try copies it as it is.
      const near = found === 0 ? closestPart(next, swap.trecho_atual) : null
      const hint = near ? `. O trecho mais parecido do arquivo, na linha ${near.linha}, é:\n${near.trecho}` : ''
      return refused(`troca ${i + 1}: ${why}; nada foi gravado${hint}`)
    }
    const at = next.indexOf(swap.trecho_atual)
    next = next.slice(0, at) + swap.novo_trecho + next.slice(at + swap.trecho_atual.length)
  }
  await callRust('ai.workspace.write', { id: runId, path, text: next })
  return { content: JSON.stringify({ editado: path, trocas: list.length }), written: [normalizePath(path)] }
}

/** A subagent's script call reads only what the subagent itself may read:
 *  otherwise a script could copy an unlisted file into one it can open. */
function readsAllowed(params: Record<string, unknown>, keys: readonly string[], ctx: ToolContext): boolean {
  if (ctx.role !== 'sub') return true
  const readable = ctx.readable ?? []
  return keys.every((key) => {
    const value = params[key]
    const paths = Array.isArray(value) ? value : value === undefined ? [] : [value]
    return paths.every(
      (p) => typeof p === 'string' && (subagentMayRead(p, readable) || (key === 'base' && corpusFolderOf(p, readable)))
    )
  })
}

/** Whether `path` is the corpus folder (`corpus` or `corpus-anonimizado`) and
 *  the evaluator was given a document directly in it. The quote check takes
 *  its sources as a folder, so an evaluator given the corpus can check its
 *  own quotations against it. */
export function corpusFolderOf(path: string, readable: readonly string[]): boolean {
  const p = normalizePath(path).replace(/\/+$/, '')
  if (p !== 'corpus' && p !== 'corpus-anonimizado') return false
  return readable.some((r) => {
    const at = r.lastIndexOf('/')
    return at > 0 && r.slice(0, at) === p
  })
}

async function checkQuotes(runId: string, args: Record<string, unknown>, ctx: ToolContext): Promise<ToolOutcome> {
  const modo = text(args, 'modo')
  const output = text(args, 'output')
  const params: Record<string, unknown> = { id: runId, modo, output }
  for (const key of QUOTE_PATHS) {
    const value = optionalText(args, key)
    if (value !== undefined) params[key] = value
  }
  if (reachesHiddenCorpus(params, QUOTE_PATHS, ctx)) return refused(CORPUS_HIDDEN)
  if (!readsAllowed(params, QUOTE_PATHS, ctx)) return refused('not-allowed-for-subagent')
  const outside = writeRefused(output, ctx)
  if (outside) return outside
  const reply = await callRust<Record<string, unknown>>('ai.atr.verificar_citacoes', params, LONG_CALL_MS)
  return { content: JSON.stringify(reply), written: [normalizePath(output)] }
}

async function audit(runId: string, args: Record<string, unknown>, ctx: ToolContext): Promise<ToolOutcome> {
  const output = text(args, 'output')
  const params: Record<string, unknown> = { id: runId, subcomando: text(args, 'subcomando'), output }
  for (const key of AUDIT_PATHS) {
    const value = optionalText(args, key)
    if (value !== undefined) params[key] = value
  }
  for (const key of AUDIT_LISTS) {
    const value = optionalList(args, key)
    if (value !== undefined) params[key] = value
  }
  if (args.limiar !== undefined && args.limiar !== null) {
    if (typeof args.limiar !== 'number' || !Number.isFinite(args.limiar)) throw new ArgumentError('argumento inválido: limiar')
    params.limiar = args.limiar
  }
  if (reachesHiddenCorpus(params, [...AUDIT_PATHS, ...AUDIT_LISTS], ctx)) return refused(CORPUS_HIDDEN)
  if (!readsAllowed(params, [...AUDIT_PATHS, ...AUDIT_LISTS], ctx)) return refused('not-allowed-for-subagent')
  const outside = writeRefused(output, ctx)
  if (outside) return outside
  const reply = await callRust<Record<string, unknown>>('ai.atr.auditar', params, LONG_CALL_MS)
  // With `resultado` in the answer the script wrote no file.
  const wrote = !(reply && typeof reply === 'object' && 'resultado' in reply)
  return { content: JSON.stringify(reply), ...(wrote ? { written: [normalizePath(output)] } : {}) }
}

async function anonymize(runId: string, args: Record<string, unknown>): Promise<ToolOutcome> {
  const nomes = args.nomes
  if (!Array.isArray(nomes)) throw new ArgumentError('argumento inválido: nomes')
  const clean = nomes.map((item) => {
    const entry = (item ?? {}) as Record<string, unknown>
    return { texto: text(entry, 'texto'), classe: text(entry, 'classe') }
  })
  const reply = await callRust<Record<string, unknown>>('ai.anonymize', { id: runId, nomes: clean }, LONG_CALL_MS)
  return { content: JSON.stringify(reply) }
}

function subagentArgs(args: Record<string, unknown>): SubagentArgs {
  const instrucoes = text(args, 'instrucoes')
  const arquivos = optionalList(args, 'arquivos')
  if (!arquivos) throw new ArgumentError('argumento inválido: arquivos')
  const secondary = args.usar_modelo_secundario
  if (secondary !== undefined && typeof secondary !== 'boolean') throw new ArgumentError('argumento inválido: usar_modelo_secundario')
  const funcao = optionalText(args, 'funcao')
  if (funcao !== undefined && !(FUNCOES as readonly string[]).includes(funcao)) {
    throw new ArgumentError(`argumento inválido: funcao (use um destes: ${FUNCOES.join(', ')})`)
  }
  const fase = optionalText(args, 'fase')
  if (fase !== undefined && !(FASES as readonly string[]).includes(fase)) {
    throw new ArgumentError(`argumento inválido: fase (use um destes: ${FASES.join(', ')})`)
  }
  const directed = args.revisao_dirigida
  if (directed !== undefined && typeof directed !== 'boolean') throw new ArgumentError('argumento inválido: revisao_dirigida')
  const caso = optionalText(args, 'caso')
  const entrega = optionalList(args, 'entrega')
  const parallel = args.em_paralelo
  if (parallel !== undefined && typeof parallel !== 'boolean') throw new ArgumentError('argumento inválido: em_paralelo')
  const pasta = optionalText(args, 'pasta')
  return {
    ...(parallel ? { em_paralelo: true } : {}),
    ...(pasta?.trim() ? { pasta: pasta.trim() } : {}),
    instrucoes,
    arquivos,
    ...(secondary ? { usar_modelo_secundario: true } : {}),
    ...(funcao ? { funcao: funcao as Funcao } : {}),
    ...(fase ? { fase: fase as Fase } : {}),
    ...(directed ? { revisao_dirigida: true } : {}),
    ...(caso?.trim() ? { caso: caso.trim() } : {}),
    ...(entrega?.length ? { entrega } : {})
  }
}

/** Runs one tool call of the model in the analysis `runId`. */
export async function runTool(runId: string, call: ToolCall, ctx: ToolContext): Promise<ToolOutcome> {
  const args = call.arguments && typeof call.arguments === 'object' ? call.arguments : {}
  if (!ctx.offered.has(call.name)) return refused('ferramenta não oferecida')
  try {
    switch (call.name) {
      case LIST_FILES:
        return await listFiles(runId, ctx)
      case READ_FILE:
        return await readFile(runId, args, ctx)
      case WRITE_FILE:
        return await writeFile(runId, args, ctx)
      case APPEND_FILE:
        return await appendFile(runId, args, ctx)
      case EDIT_FILE:
        return await editFile(runId, args, ctx)
      case CHECK_QUOTES:
        return await checkQuotes(runId, args, ctx)
      case AUDIT:
        return await audit(runId, args, ctx)
      case ANONYMIZE:
        if (ctx.role !== 'main') return refused('not-available-for-subagent')
        return await anonymize(runId, args)
      case OPEN_SUBAGENT:
        if (ctx.role !== 'main' || !ctx.openSubagent) return refused('not-available-for-subagent')
        return await ctx.openSubagent(subagentArgs(args))
      case WAIT_SUBAGENTS:
        if (ctx.role !== 'main' || !ctx.waitSubagents) return refused('not-available-for-subagent')
        return await ctx.waitSubagents()
      case READ_BLOCK:
        if (!ctx.blocks) return refused('ferramenta não oferecida')
        return await ctx.blocks.read(args)
      case CLOSE_BLOCK:
        if (!ctx.blocks) return refused('ferramenta não oferecida')
        return await ctx.blocks.close(args)
      default:
        return refused('unknown-tool')
    }
  } catch (err) {
    if (err instanceof ToolRunStop) throw err
    return failure(err)
  }
}
