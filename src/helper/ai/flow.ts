// The guided flow of the thematic analysis: the steps of the method that the
// program can check are checked by the program, so the analysis does not
// depend on the model remembering them. The model still does all of the
// interpretation; these rules only decide what may happen before what.
//
// Only a main conversation of an analysis created with the flow (`flow: 2`)
// has these rules; an older analysis resumes as it started.

import { tx } from './idioma'
import { RIVAL_FOLDER } from './atr-funcoes'
import {
  BLOCKS_FILE,
  BLOCK_STATE_FILE,
  COVERAGE_FILE,
  blockList,
  coverageText,
  decisionsOf,
  verifiedPlaces,
  type BlockKeeper,
  type BlockPhase,
  type BlockState
} from './blocks'
import { readWhole, writeProgramFile } from './program-files'
import type { ToolCall } from './providers/types'
import {
  APPEND_FILE,
  AUDIT,
  CHECK_QUOTES,
  EDIT_FILE,
  OPEN_SUBAGENT,
  READ_FILE,
  WRITE_FILE,
  normalizePath,
  type ToolOutcome
} from './tools'

/** The rival's candidate themes, which the main analyst confronts in F4. */
export const RIVAL_MAP = 'rival/03-temas-candidatos.md'

/** What the main analyst gets when it reaches the rival's files before its
 *  own candidate themes exist: a map read first would shape its own. */
export const RIVAL_LOCKED = 'o mapa rival só é lido depois que você gravar saida/03-temas-candidatos.md'
/** What it gets when it starts the challenge without the rival's map read. */
export const RIVAL_MAP_UNREAD = `leia ${RIVAL_MAP} inteiro antes de gravar a contestação (saida/04)`
/** What the main analyst gets back from the rival in place of its text. */
export const RIVAL_RETURN_NOTE = 'O mapa rival só é comparado em F4.'

/** One event of the trail of the rival's independence: a time and what
 *  happened, with file paths only, never their text. */
export interface TrailEvent {
  hora: string
  evento: string
}

/** How far a file was read, in characters. */
export interface ReadProgress {
  upTo: number
  total: number
}

/** The result of a phase's interpretive gate, read from the file the gate
 *  evaluator delivered. `ilegivel` when its first lines say neither PASS nor
 *  FAIL; it is treated as FAIL, so the report is read. */
export interface GateResult {
  resultado: 'PASS' | 'FAIL' | 'ilegivel'
  /** The report, when the evaluator wrote one. */
  arquivo?: string
  dirigida?: boolean
}

/** What the guided flow keeps across pauses and new segments. */
export interface FlowState {
  /** The last gate of each phase (`F0`…`F5`). */
  gates?: Record<string, GateResult>
  trail?: TrailEvent[]
  /** How far the main analyst read each file, for the reads a step needs. */
  readTo?: Record<string, ReadProgress>
  /** The main analyst wrote its candidate themes (`saida/03-*`). */
  ownThemes?: boolean
  /** The main analyst opened a file of `rival/` (the first time is recorded). */
  rivalOpened?: boolean
  /** This conversation's corpus blocks (`blocks.ts`). */
  blocks?: BlockState
}

/** The phases whose first file waits until every block is closed in them. */
const BLOCK_PHASES: Record<number, BlockPhase> = { 1: 'F1', 2: 'F2', 4: 'F4' }

/** Keys of tool arguments that hold free text, never a path. */
const TEXT_KEYS = new Set(['texto', 'instrucoes', 'trocas', 'nomes', 'modo', 'subcomando', 'funcao', 'fase', 'caso'])

/** The paths a call names. `abrir_subagente` names the files of another
 *  conversation (`arquivos`); its own text keys are left out. */
export function pathsOf(call: ToolCall): string[] {
  const args = call.arguments && typeof call.arguments === 'object' ? (call.arguments as Record<string, unknown>) : {}
  const out: string[] = []
  for (const [key, value] of Object.entries(args)) {
    if (TEXT_KEYS.has(key) || key === 'entrega') continue
    const list = Array.isArray(value) ? value : [value]
    for (const item of list) if (typeof item === 'string') out.push(normalizePath(item))
  }
  return out
}

const firstPart = (path: string): string => (path.split('/').find((p) => p !== '' && p !== '.') ?? '').toLowerCase()

/** Whether `path` lies in the rival's folder, in any letter case. */
export const inRivalFolder = (path: string): boolean => firstPart(path) === RIVAL_FOLDER.slice(0, -1)

/** The phase-numbered file of `saida/` a path names (`saida/03-x.md` → 3), or null. */
export function phaseFileNumber(path: string): number | null {
  const m = /^saida\/0(\d)-[^/]+$/i.exec(normalizePath(path))
  return m ? Number(m[1]) : null
}

/** The phase a file of `saida/` belongs to: `saida/0N-*` is FN, and the
 *  report and dossier (`06-*`, `07-*`) are F6. Null for any other file. */
export function phaseOfFile(path: string): number | null {
  const n = phaseFileNumber(path)
  return n === null ? null : Math.min(n, 6)
}

/** Where the main analyst records what it corrected after a failed gate. */
export const correctionsFile = (fase: string): string => `saida/correcoes-${fase}.md`

/** The gate's result from the first lines of its report. */
export function gateResultOf(text: string): 'PASS' | 'FAIL' | null {
  for (const line of text.split(/\r?\n/).slice(0, 5)) {
    const m = /resultado\s*:\s*\**\s*(PASS|FAIL)\b/i.exec(line)
    if (m) return m[1]!.toUpperCase() as 'PASS' | 'FAIL'
  }
  return null
}

/** Why the first file of phase `n` cannot be written yet, or null. */
export function phaseRefusal(
  n: number,
  gates: Record<string, GateResult> | undefined,
  readTo: Record<string, ReadProgress> | undefined,
  existing: ReadonlySet<string>
): string | null {
  if (n < 1) return null
  const prev = `F${n - 1}`
  const next = `F${n}`
  const gate = gates?.[prev]
  if (!gate) return `abra o portão de ${prev} (funcao portao, fase ${prev}) antes de começar ${next}`
  if (gate.resultado === 'PASS') return null
  const why =
    gate.resultado === 'FAIL'
      ? `o portão de ${prev} deu FAIL`
      : `o resultado do portão de ${prev} não pôde ser lido (a primeira linha do parecer deveria ser "resultado: PASS" ou "resultado: FAIL") e conta como FAIL`
  if (gate.arquivo && !fullyRead(readTo?.[gate.arquivo])) return `${why}: leia ${gate.arquivo} inteiro antes de começar ${next}`
  if (!existing.has(correctionsFile(prev))) {
    return `${why}: grave ${correctionsFile(prev)} com o que corrigiu, uma vez, antes de começar ${next}. Depois disso a fase seguinte fica liberada mesmo com FAIL`
  }
  return null
}

/**
 * The progress of a read after one more chunk: a read from the start or from
 * where the last one stopped counts; one that skips a part leaves that part
 * unread. `null` when the reply says nothing of the file's size.
 */
export function advanceRead(before: ReadProgress | undefined, offset: number, content: string): ReadProgress | null {
  let reply: { total_caracteres?: unknown; proximo_offset?: unknown }
  try {
    reply = JSON.parse(content) as typeof reply
  } catch {
    return null
  }
  if (typeof reply.total_caracteres !== 'number') return null
  const total = reply.total_caracteres
  const upTo = typeof reply.proximo_offset === 'number' ? reply.proximo_offset : total
  const done = before?.upTo ?? 0
  if (offset > done) return before ?? null
  return { upTo: Math.max(done, upTo), total }
}

const fullyRead = (r: ReadProgress | undefined): boolean => !!r && r.upTo >= r.total

/** The trail as the program writes it in `programa/trilha-independencia.md`. */
export function trailText(trail: readonly TrailEvent[]): string {
  const rows = trail.map((e) => `| ${e.hora} | ${e.evento.replace(/\|/g, '/')} |`)
  return [
    tx('# Trilha da independência do analista rival'),
    '',
    tx(
      'Registrada pelo programa durante a análise. Mostra quando o rival foi aberto, o que ele recebeu e devolveu, ' +
        'quando o analista principal gravou os próprios temas candidatos e quando abriu os arquivos do rival. ' +
        'O estatuto do rival no dossiê vem desta trilha.'
    ),
    '',
    tx('| Hora | Evento |'),
    '|---|---|',
    ...rows,
    ''
  ].join('\n')
}

export interface FlowContext {
  runId: string
  /** The flow's saved state, kept inside the conversation's state. */
  state: () => FlowState
  /** The files of the analysis folder now. */
  existing: () => Promise<Set<string>>
  warn: (code: string) => void
  now?: () => string
  /** The main analyst's corpus blocks, when the analysis has them. */
  blocks?: BlockKeeper
  /** `corpus/` or `corpus-anonimizado/`, where the model reads the corpus. */
  corpusDir?: string
  /** Runs `auditar_analise` as the main analyst would, with its access rules. */
  audit?: (args: Record<string, unknown>) => Promise<ToolOutcome>
}

const refused = (reason: string): ToolOutcome => ({ content: `erro: ${reason}`, isError: true })

/** The rules of the guided flow for a main conversation. */
export class GuidedFlow {
  constructor(private readonly ctx: FlowContext) {}

  private get st(): FlowState {
    return this.ctx.state()
  }

  /** Adds an event to the trail and writes the trail again. A trail that
   *  cannot be written is reported and never stops the analysis. */
  async record(evento: string): Promise<void> {
    const st = this.st
    st.trail = [...(st.trail ?? []), { hora: (this.ctx.now ?? (() => new Date().toISOString()))(), evento }]
    try {
      await writeProgramFile(this.ctx.runId, 'trilha-independencia.md', trailText(st.trail))
    } catch {
      this.ctx.warn('trail-not-written')
    }
  }

  /** Whether the main analyst's candidate themes exist, looking at the folder
   *  once they might. */
  private async ownThemesWritten(): Promise<boolean> {
    if (this.st.ownThemes) return true
    const existing = await this.ctx.existing()
    if ([...existing].some((p) => phaseFileNumber(p) === 3)) {
      this.st.ownThemes = true
      await this.record('o analista principal já tinha gravado os temas candidatos (saida/03)')
      return true
    }
    return false
  }

  /** A refusal for a call the flow does not allow yet, or null. */
  async before(call: ToolCall): Promise<ToolOutcome | null> {
    const paths = pathsOf(call)
    if (paths.some(inRivalFolder) && !(await this.ownThemesWritten())) {
      const what = call.name === OPEN_SUBAGENT ? 'entregar a um avaliador' : call.name
      await this.record(`recusado: ${what} em ${paths.filter(inRivalFolder).join(', ')} antes de saida/03`)
      return refused(RIVAL_LOCKED)
    }
    if (call.name === WRITE_FILE || call.name === APPEND_FILE) {
      const target = paths[0]
      const phase = target ? phaseOfFile(target) : null
      if (target && phase !== null) {
        const existing = await this.ctx.existing()
        // Only a new file: rewriting or adding to a file already there stays
        // free, since the method goes back to earlier phases.
        if (!existing.has(target)) {
          const order = phaseRefusal(phase, this.st.gates, this.st.readTo, existing)
          if (order) return refused(order)
          const firstOfPhase = ![...existing].some((p) => phaseOfFile(p) === phase)
          const blockPhase = BLOCK_PHASES[phase]
          if (firstOfPhase && blockPhase && this.ctx.blocks) {
            const left = await this.ctx.blocks.open(blockPhase)
            if (left.length) {
              return refused(
                `feche todos os blocos em ${blockPhase} antes de gravar ${target}: faltam ${blockList(left)}. ` +
                  'Leia cada um com ler_bloco e registre a decisão com fechar_bloco'
              )
            }
          }
          if (phase === 4 && firstOfPhase && existing.has(RIVAL_MAP) && !fullyRead(this.st.readTo?.[RIVAL_MAP])) {
            return refused(RIVAL_MAP_UNREAD)
          }
        }
      }
    }
    return null
  }

  /** Writes `programa/cobertura.md` from the blocks record and the main
   *  analyst's quotation checks; nothing when the analysis has no blocks. */
  async coverage(existing: ReadonlySet<string>): Promise<boolean> {
    const blocks = this.ctx.blocks ? await this.ctx.blocks.list() : []
    if (blocks.length === 0) return false
    const record = (await readWhole(this.ctx.runId, BLOCK_STATE_FILE)) ?? ''
    const sources = [...existing].filter((p) => p.endsWith('verificacao-citacoes.jsonl') && !inRivalFolder(p)).sort()
    const places = []
    for (const source of sources) places.push(...verifiedPlaces((await readWhole(this.ctx.runId, source)) ?? ''))
    try {
      await writeProgramFile(this.ctx.runId, 'cobertura.md', coverageText(blocks, decisionsOf(record, 'F2', 'principal'), places, sources))
      return true
    } catch {
      this.ctx.warn('coverage-not-written')
      return false
    }
  }

  /**
   * The files a gate evaluator gets besides those the main analyst gave it,
   * so it judges the phase on what the phase must account for: the F2 gate
   * the corpus, its blocks and the coverage map; the F3 gate the coverage
   * map; the F4 gate the rival's map and the blocks record; a directed review
   * the earlier report and the correction made after it.
   */
  async gateFiles(funcao: string | undefined, fase: string | undefined, dirigida: boolean): Promise<string[]> {
    if (funcao !== 'portao' || !fase) return []
    const existing = new Set(await this.ctx.existing())
    if ((fase === 'F2' || fase === 'F3') && (await this.coverage(existing))) existing.add(COVERAGE_FILE)
    const wanted: string[] = []
    if (fase === 'F2') {
      const dir = this.ctx.corpusDir ?? 'corpus/'
      wanted.push(...[...existing].filter((p) => p.startsWith(dir)).sort(), BLOCKS_FILE, BLOCK_STATE_FILE, COVERAGE_FILE)
    }
    if (fase === 'F3') wanted.push(COVERAGE_FILE)
    // The rival's map goes to an evaluator only once the main analyst's own
    // themes exist: its report comes back to the main analyst.
    if (fase === 'F4') wanted.push(...(this.st.ownThemes ? [RIVAL_MAP] : []), BLOCK_STATE_FILE)
    if (dirigida) {
      const report = this.st.gates?.[fase]?.arquivo
      if (report) wanted.push(report)
      wanted.push(correctionsFile(fase))
    }
    return [...new Set(wanted)].filter((p) => existing.has(p))
  }

  /** Records the result of a gate evaluator that ended, read from the report
   *  it delivered (the first of its files whose first lines say PASS or FAIL). */
  async gateDone(fase: string, files: readonly string[], dirigida: boolean): Promise<GateResult> {
    let found: GateResult | undefined
    for (const file of files) {
      const text = await readWhole(this.ctx.runId, file)
      if (text === null) continue
      const resultado = gateResultOf(text)
      if (resultado) {
        found = { resultado, arquivo: file }
        break
      }
      found ??= { resultado: 'ilegivel', arquivo: file }
    }
    const gate: GateResult = { ...(found ?? { resultado: 'ilegivel' }), ...(dirigida ? { dirigida: true } : {}) }
    this.st.gates = { ...(this.st.gates ?? {}), [fase]: gate }
    return gate
  }

  /**
   * The integrity audit the program runs after the main analyst writes a
   * phase file, with the analysis's standard files that exist. Its summary
   * (codes and places, no text) comes back with the write, so the model need
   * not ask for the audit itself after every change. Null when the evidence
   * record does not exist yet or the audit could not run.
   */
  private async autoAudit(): Promise<unknown> {
    if (!this.ctx.audit) return null
    const existing = await this.ctx.existing()
    if (!existing.has('evidencias.jsonl')) return null
    const args: Record<string, unknown> = { subcomando: 'integridade', registro: 'evidencias.jsonl', saida: 'saida', output: 'auditoria-integridade.json' }
    const optional: [string, string][] = [
      ['verificacao', 'verificacao-citacoes.jsonl'],
      ['manifesto', 'manifesto-corpus.jsonl'],
      ['leitura', 'leitura.jsonl']
    ]
    for (const [key, file] of optional) if (existing.has(file)) args[key] = file
    if ([...existing].some((p) => p.startsWith('skill/templates/'))) args.templates = 'skill/templates'
    if (existing.has('saida/06-relatorio-final.md')) args.relatorio = ['saida/06-relatorio-final.md']
    const outcome = await this.ctx.audit(args)
    if (outcome.isError) return null
    try {
      return (JSON.parse(outcome.content) as { resumo?: unknown }).resumo ?? null
    } catch {
      return null
    }
  }

  /**
   * `programa/dados-do-dossie.md`: what the dossier reports and the program
   * knows for certain (delegation, gate results, quotation checks, blocks and
   * the rival's trail), so the dossier cites figures instead of the model's
   * recollection. Numbers, ids, file names and the program's own events only.
   */
  async dossierData(): Promise<void> {
    try {
      const existing = await this.ctx.existing()
      const read = async (p: string) => (existing.has(p) ? ((await readWhole(this.ctx.runId, p)) ?? '') : '')
      const jsonl = (text: string): Record<string, unknown>[] =>
        text.split('\n').flatMap((l) => {
          try {
            return l.trim() ? [JSON.parse(l) as Record<string, unknown>] : []
          } catch {
            return []
          }
        })
      const cell = (v: unknown) => String(v ?? '—').replace(/[|\n]/g, ' ')
      const out = [
        '# Dados para o dossiê de auditoria',
        '',
        'Registrados pelo programa durante a análise. O dossiê cita estes números em vez de reconstruí-los.',
        '',
        '## Delegação',
        '',
        '| Avaliador | Função | Fase | Modelo | Devolveu |',
        '|---|---|---|---|---|',
        ...jsonl(await read('subagentes.jsonl')).map(
          (l) => `| ${cell(l.indice)} | ${cell(l.funcao_declarada)}${l.revisao_dirigida ? ' (revisão dirigida)' : ''} | ${cell(l.fase)} | ${cell(l.modelo)} | ${cell(l.devolveu)} |`
        ),
        '',
        '## Portões interpretativos (último de cada fase)',
        '',
        '| Fase | Resultado | Parecer | Revisão dirigida |',
        '|---|---|---|---|',
        ...Object.entries(this.st.gates ?? {})
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([f, g]) => `| ${f} | ${g.resultado} | ${cell(g.arquivo)} | ${g.dirigida ? 'sim' : 'não'} |`),
        '',
        '## Citações conferidas, por estado',
        ''
      ]
      const checks = [...existing].filter((p) => p.endsWith('verificacao-citacoes.jsonl')).sort()
      if (!checks.length) out.push('Nenhuma conferência de citações gravada.')
      for (const file of checks) {
        const counts = new Map<string, number>()
        for (const row of jsonl(await read(file))) counts.set(cell(row.status), (counts.get(cell(row.status)) ?? 0) + 1)
        out.push(`- ${file}: ${[...counts].map(([s, n]) => `${s} ${n}`).join(', ') || 'vazio'}`)
      }
      out.push('', '## Blocos do corpus, por decisão', '')
      const decisions = new Map<string, number>()
      for (const r of jsonl(await read(BLOCK_STATE_FILE))) {
        const key = `${cell(r.conversa)} · ${cell(r.fase)} · ${cell(r.decisao)}`
        decisions.set(key, (decisions.get(key) ?? 0) + 1)
      }
      const total = this.ctx.blocks ? (await this.ctx.blocks.list()).length : 0
      out.push(total ? `Blocos no corpus: ${total}.` : 'Esta análise não tem blocos do corpus.')
      for (const [k, n] of [...decisions].sort()) out.push(`- ${k}: ${n}`)
      out.push('', '## Trilha da independência do rival', '')
      const trail = this.st.trail ?? []
      out.push(...(trail.length ? trail.map((e) => `- ${e.hora}: ${e.evento}`) : ['Sem eventos registrados.']), '')
      await writeProgramFile(this.ctx.runId, 'dados-do-dossie.md', out.join('\n'))
    } catch {
      this.ctx.warn('dossier-data-not-written')
    }
  }

  /** What the flow records after a call that ran; the reply to send instead
   *  of the tool's own, or null to keep it. */
  async after(call: ToolCall, outcome: ToolOutcome): Promise<string | null> {
    if (outcome.isError) return null
    if (call.name === READ_FILE) {
      const args = call.arguments as Record<string, unknown>
      if (typeof args.caminho === 'string') {
        const path = normalizePath(args.caminho)
        const offset = typeof args.offset === 'number' ? args.offset : 0
        const next = advanceRead(this.st.readTo?.[path], offset, outcome.content)
        if (next) this.st.readTo = { ...(this.st.readTo ?? {}), [path]: next }
      }
    }
    const touched = [CHECK_QUOTES, AUDIT, READ_FILE, EDIT_FILE, APPEND_FILE].includes(call.name)
    const rivalPaths = pathsOf(call).filter(inRivalFolder)
    if (touched && rivalPaths.length && !this.st.rivalOpened) {
      this.st.rivalOpened = true
      await this.record(`primeira abertura de arquivo do rival pelo analista principal: ${rivalPaths.join(', ')} (${call.name})`)
    }
    const phaseFiles = (outcome.written ?? []).filter((f) => phaseOfFile(f) !== null)
    for (const file of phaseFiles) {
      if (phaseFileNumber(file) === 3 && !this.st.ownThemes) {
        this.st.ownThemes = true
        await this.record(`o analista principal gravou os próprios temas candidatos: ${normalizePath(file)}`)
      }
    }
    if (!phaseFiles.length || ![WRITE_FILE, APPEND_FILE, EDIT_FILE].includes(call.name)) return null
    if (phaseFiles.some((f) => phaseOfFile(f) === 6)) await this.dossierData()
    const resumo = await this.autoAudit()
    if (resumo === null) return null
    try {
      return JSON.stringify({ ...(JSON.parse(outcome.content) as Record<string, unknown>), auditoria_automatica: resumo })
    } catch {
      return null
    }
  }
}
