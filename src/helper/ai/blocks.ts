// The corpus blocks of the guided flow (`programa/blocos.jsonl`, written when
// the analysis is created). The analyst reads a block with `ler_bloco` and
// records its decision with `fechar_bloco`, once per phase (F1, F2, F4). A
// decision needs a fresh read of the block, so each phase looks at the text
// again instead of working from memory, and the record shows which parts of
// the corpus each phase looked at.

import { tv, tx } from './idioma'
import { appendProgramLine, readWhole } from './program-files'
import { BLOCK_DECISIONS, DECISIONS_WITH_REASON, normalizePath, subagentMayRead, type ToolOutcome } from './tools'

export const BLOCKS_FILE = 'programa/blocos.jsonl'
export const BLOCK_STATE_FILE = 'programa/blocos-estado.jsonl'

export interface CorpusBlock {
  bloco: string
  arquivo: string
  linha_inicio: number
  linha_fim: number
  caracteres: number
}

export type BlockPhase = keyof typeof BLOCK_DECISIONS

/** What one conversation keeps of its blocks, across pauses and segments. */
export interface BlockState {
  /** A counter that orders the reads and closes of this conversation. */
  seq?: number
  /** The step of the last read of each block. */
  lastRead?: Record<string, number>
  /** The step of the last close of each block, in any phase. */
  lastClose?: Record<string, number>
  /** The decision on each block, by `<phase>|<block>`. */
  closed?: Record<string, string>
}

/** The blocks listed in `programa/blocos.jsonl`; lines that are not blocks are skipped. */
export function parseBlocks(text: string): CorpusBlock[] {
  const out: CorpusBlock[] = []
  for (const raw of text.split('\n')) {
    if (!raw.trim()) continue
    try {
      const b = JSON.parse(raw) as Partial<CorpusBlock>
      if (
        typeof b.bloco === 'string' &&
        typeof b.arquivo === 'string' &&
        typeof b.linha_inicio === 'number' &&
        typeof b.linha_fim === 'number' &&
        b.linha_inicio >= 1 &&
        b.linha_fim >= b.linha_inicio
      ) {
        out.push({ bloco: b.bloco, arquivo: b.arquivo, linha_inicio: b.linha_inicio, linha_fim: b.linha_fim, caracteres: b.caracteres ?? 0 })
      }
    } catch {
      // A line that is not JSON is not a block.
    }
  }
  return out
}

/** The blocks still to close in `phase`, given the decisions recorded. */
export function openBlocks(blocks: readonly CorpusBlock[], closed: Record<string, string> | undefined, phase: BlockPhase): string[] {
  return blocks.filter((b) => !closed?.[`${phase}|${b.bloco}`]).map((b) => b.bloco)
}

/** A list of block ids short enough for a reply: the first ones and how many more. */
export function blockList(ids: readonly string[], max = 12): string {
  return ids.length <= max ? ids.join(', ') : `${ids.slice(0, max).join(', ')} e mais ${ids.length - max}`
}

export const COVERAGE_FILE = 'programa/cobertura.md'

/** The first line a locator names (`linha 42`, `linhas 42-44`), or null. */
function firstLine(locator: unknown): number | null {
  const m = typeof locator === 'string' ? /linhas?\s+(\d+)/i.exec(locator) : null
  return m ? Number(m[1]) : null
}

/** The file and line of each `verified_exact` quotation of a check's result. */
export function verifiedPlaces(text: string): { arquivo: string; linha: number }[] {
  const out: { arquivo: string; linha: number }[] = []
  for (const raw of text.split('\n')) {
    if (!raw.trim()) continue
    let row: Record<string, unknown>
    try {
      row = JSON.parse(raw) as Record<string, unknown>
    } catch {
      continue
    }
    if (row.status !== 'verified_exact' || typeof row.source !== 'string') continue
    const computed = Array.isArray(row.computed_locators) ? row.computed_locators : []
    const linha = firstLine(computed.length === 1 ? computed[0] : row.declared_locator)
    const arquivo = normalizePath(row.source).split('/').pop() ?? ''
    if (linha !== null && arquivo) out.push({ arquivo, linha })
  }
  return out
}

/** The last decision of each block in `phase` by `conversa`, from the blocks record. */
export function decisionsOf(record: string, phase: BlockPhase, conversa: string): Map<string, string> {
  const out = new Map<string, string>()
  for (const raw of record.split('\n')) {
    if (!raw.trim()) continue
    try {
      const r = JSON.parse(raw) as Record<string, unknown>
      if (r.fase === phase && r.conversa === conversa && typeof r.bloco === 'string' && typeof r.decisao === 'string') {
        out.set(r.bloco, r.decisao)
      }
    } catch {
      // Not a line of the record.
    }
  }
  return out
}

/**
 * `programa/cobertura.md`: for each block, the main analyst's F2 decision and
 * how many verified quotations fall in its lines, and the longest run of
 * blocks without one. Only ids, decisions and numbers: no corpus text and no
 * reasons. A gate reads it to judge whether the material relevant to the
 * question was considered; a block without quotations may have nothing
 * relevant, so it informs and does not grade.
 */
export function coverageText(blocks: readonly CorpusBlock[], decisions: Map<string, string>, places: readonly { arquivo: string; linha: number }[], sources: readonly string[]): string {
  const counts = blocks.map((b) => places.filter((p) => p.arquivo === b.arquivo && p.linha >= b.linha_inicio && p.linha <= b.linha_fim).length)
  let best: [number, number] | null = null
  let start = -1
  for (let i = 0; i <= blocks.length; i++) {
    if (i < blocks.length && counts[i] === 0) {
      if (start < 0) start = i
    } else if (start >= 0) {
      if (!best || i - start > best[1] - best[0] + 1) best = [start, i - 1]
      start = -1
    }
  }
  const rows = blocks.map((b, i) => `| ${b.bloco} | ${b.arquivo} | ${b.linha_inicio}–${b.linha_fim} | ${tv(decisions.get(b.bloco) ?? '—')} | ${counts[i]} |`)
  const decided = blocks.filter((b) => decisions.has(b.bloco)).length
  const withQuotes = counts.filter((n) => n > 0).length
  const run = best
    ? `${blocks[best[0]]!.bloco}${best[1] > best[0] ? `–${blocks[best[1]]!.bloco}` : ''} (${best[1] - best[0] + 1} ${best[1] > best[0] ? tx('blocos') : tx('bloco')})`
    : tv('nenhuma')
  return [
    tx('# Mapa de cobertura do corpus'),
    '',
    tx`Calculado pelo programa a partir de ${BLOCK_STATE_FILE} e de ${sources.length ? sources.join(', ') : tx('nenhuma conferência de citações')}. ` +
      tx('É informação para julgar se o material relevante foi considerado, não uma nota: um bloco sem excerto pode não ter nada relevante para a pergunta.'),
    '',
    tx('| Bloco | Arquivo | Linhas | Decisão em F2 | Excertos verificados |'),
    '|---|---|---|---|---|',
    ...rows,
    '',
    tx`Blocos: ${blocks.length}. Com decisão em F2: ${decided}. Com pelo menos um excerto verificado: ${withQuotes}.`,
    tx`Maior sequência de blocos sem excerto verificado: ${run}.`,
    ''
  ].join('\n')
}

const refused = (reason: string): ToolOutcome => ({ content: `erro: ${reason}`, isError: true })

export interface BlockKeeperOptions {
  runId: string
  /** How this conversation is named in the blocks record. */
  conversa: 'principal' | 'rival'
  /** `corpus/` or `corpus-anonimizado/`, where the model reads the corpus. */
  corpusDir: string
  state: () => BlockState
  /** A subagent's readable files: a block is read only from a file it was given. */
  readable?: () => readonly string[]
  now?: () => string
  /** Adds a block's evidence lines (`registros` of `fechar_bloco`) to this
   *  conversation's evidence record and checks their quotations; its content
   *  is the check's summary. Without it, `registros` is refused. */
  records?: (rows: Record<string, unknown>[]) => Promise<ToolOutcome>
}

/** The evidence lines a close carries, or the reason they are refused. */
function recordsOf(value: unknown): Record<string, unknown>[] | string | null {
  if (value === undefined || value === null) return null
  if (!Array.isArray(value)) return 'argumento inválido: registros (uma lista de objetos, um por linha do registro de evidências)'
  if (value.length === 0) return null
  const bad = value.findIndex((r) => !r || typeof r !== 'object' || Array.isArray(r) || typeof (r as { tipo?: unknown }).tipo !== 'string')
  if (bad >= 0) return `argumento inválido: registros[${bad}] (cada linha é um objeto com "tipo", no formato do registro de evidências da skill)`
  return value as Record<string, unknown>[]
}

/** The blocks of one conversation. */
export class BlockKeeper {
  private blocks: CorpusBlock[] | null = null

  constructor(private readonly opts: BlockKeeperOptions) {}

  /** The corpus blocks; empty when the analysis has none. */
  async list(): Promise<CorpusBlock[]> {
    if (this.blocks === null) {
      const text = await readWhole(this.opts.runId, BLOCKS_FILE)
      this.blocks = text === null ? [] : parseBlocks(text)
    }
    return this.blocks
  }

  /** The blocks of this conversation still to close in `phase`. A subagent
   *  answers only for the blocks of the files it was given. */
  async open(phase: BlockPhase): Promise<string[]> {
    return openBlocks(await this.mine(), this.opts.state().closed, phase)
  }

  private async mine(): Promise<CorpusBlock[]> {
    const blocks = await this.list()
    const readable = this.opts.readable?.()
    if (!readable) return blocks
    return blocks.filter((b) => subagentMayRead(normalizePath(this.opts.corpusDir + b.arquivo), readable))
  }

  private async find(args: Record<string, unknown>): Promise<CorpusBlock | string> {
    const id = typeof args.bloco === 'string' ? args.bloco.trim().toUpperCase() : ''
    if (!id) return 'argumento inválido: bloco'
    const blocks = await this.list()
    if (blocks.length === 0) return 'esta análise não tem blocos do corpus'
    return blocks.find((b) => b.bloco === id) ?? `bloco ${id} não existe; os blocos vão de ${blocks[0]!.bloco} a ${blocks[blocks.length - 1]!.bloco}`
  }

  private step(): number {
    const st = this.opts.state()
    st.seq = (st.seq ?? 0) + 1
    return st.seq
  }

  async read(args: Record<string, unknown>): Promise<ToolOutcome> {
    const block = await this.find(args)
    if (typeof block === 'string') return refused(block)
    const path = normalizePath(this.opts.corpusDir + block.arquivo)
    if (this.opts.readable && !subagentMayRead(path, this.opts.readable())) return refused('not-allowed-for-subagent')
    const text = await readWhole(this.opts.runId, path)
    if (text === null) return refused(`not-found: ${path}`)
    const lines = text.split('\n').slice(block.linha_inicio - 1, block.linha_fim)
    const st = this.opts.state()
    st.lastRead = { ...(st.lastRead ?? {}), [block.bloco]: this.step() }
    return {
      content: JSON.stringify({
        bloco: block.bloco,
        arquivo: path,
        linhas: `${block.linha_inicio}–${block.linha_fim}`,
        total_blocos: (await this.list()).length,
        texto: lines.join('\n')
      })
    }
  }

  async close(args: Record<string, unknown>): Promise<ToolOutcome> {
    const block = await this.find(args)
    if (typeof block === 'string') return refused(block)
    const fase = typeof args.fase === 'string' ? args.fase.trim().toUpperCase() : ''
    if (!Object.hasOwn(BLOCK_DECISIONS, fase)) return refused('argumento inválido: fase (use F1, F2 ou F4)')
    const allowed = BLOCK_DECISIONS[fase as BlockPhase] as readonly string[]
    const decisao = typeof args.decisao === 'string' ? args.decisao.trim() : ''
    if (!allowed.includes(decisao)) return refused(`argumento inválido: decisao (em ${fase}, use ${allowed.join(' ou ')})`)
    const razao = typeof args.razao === 'string' ? args.razao.trim() : ''
    if (DECISIONS_WITH_REASON.has(decisao) && !razao) return refused(`${decisao} exige razao: diga por que o bloco ${block.bloco} fica assim`)
    const st = this.opts.state()
    const lastRead = st.lastRead?.[block.bloco] ?? 0
    const lastClose = st.lastClose?.[block.bloco] ?? 0
    if (lastRead === 0 || lastRead < lastClose) {
      return refused(`leia o bloco ${block.bloco} com ler_bloco nesta fase antes de fechá-lo`)
    }
    // The block's evidence goes in first: a block whose lines could not be
    // recorded stays open, so it is never closed without its excerpts.
    const rows = recordsOf(args.registros)
    if (typeof rows === 'string') return refused(rows)
    let check: ToolOutcome | null = null
    if (rows) {
      if (!this.opts.records) return refused('argumento inválido: registros')
      check = await this.opts.records(rows)
      if (check.isError) return check
    }
    const hora = (this.opts.now ?? (() => new Date().toISOString()))()
    const line = JSON.stringify({ bloco: block.bloco, fase, decisao, ...(razao ? { razao } : {}), conversa: this.opts.conversa, hora })
    await appendProgramLine(this.opts.runId, 'blocos-estado.jsonl', line)
    st.lastClose = { ...(st.lastClose ?? {}), [block.bloco]: this.step() }
    st.closed = { ...(st.closed ?? {}), [`${fase}|${block.bloco}`]: decisao }
    const left = openBlocks(await this.mine(), st.closed, fase as BlockPhase)
    let conferencia: unknown
    if (check) {
      try {
        conferencia = JSON.parse(check.content)
      } catch {
        conferencia = check.content
      }
    }
    return {
      content: JSON.stringify({
        fechado: block.bloco,
        fase,
        decisao,
        faltam_nesta_fase: left.length,
        ...(left.length ? { proximos: left.slice(0, 5) } : {}),
        ...(rows ? { registros_gravados: rows.length, conferencia } : {})
      }),
      ...(check?.written?.length ? { written: check.written } : {})
    }
  }
}
