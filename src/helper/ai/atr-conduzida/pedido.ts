/**
 * One step of the program-led thematic analysis: a new conversation that
 * gets everything it needs in its first message and answers in fields.
 *
 * - The answer comes through one tool (`entregar`), or as JSON in the text:
 *   not every service can force a tool, and a local model may have none.
 * - An answer with something missing is sent back with the list of what is
 *   missing, at most `NOVAS_TENTATIVAS` times. A step that still has no
 *   usable answer stops the analysis; it never goes on with an empty result.
 * - At most `SIMULTANEOS` requests run at once (one on a local model). When a
 *   service refuses requests for being too many, the refused one waits for
 *   the others and is sent again alone; only a refusal then is the plan's limit.
 * - Every finished step is saved with its answer, so a resumed analysis
 *   repeats only what was in progress.
 */
import { tx } from '../idioma'
import { createHash } from 'node:crypto'
import { callRust } from '../../protocol'
import { agentDeps, type AgentHooks, type AgentState } from '../agent'
import { RunStop } from '../anonymize'
import { contextTokensOf, CHARS_PER_TOKEN } from '../budget'
import { contextOf } from '../hosted/apps'
import { APP_NAMES, CONNECTED_APP, isStarted } from '../providers/hosted'
import { AuthError, ContextError, LimitError, ProviderError } from '../providers/errors'
import { timing } from '../providers/complete'
import type { ModelConfig, ModelReply, ToolSpec, Turn } from '../providers/types'
import type { Activity } from '../progress-detail'
import { isObj, juntar, Problemas, type Schema } from './leitor'

export const NOVAS_TENTATIVAS = 2
export const SIMULTANEOS = 6
export const ENTREGAR = 'entregar'
/** Share of the model's context one request may fill. */
export const PARTE_DO_CONTEXTO = 0.6
/** The most of a model's context, in tokens, that the size of a request is
 *  worked out from. Recent models count more tokens in the same text (about
 *  2.4 characters each in Portuguese, against the 3.5 assumed here), so a
 *  request sized for a whole context of a million would leave no room for the
 *  answer. */
export const CONTEXTO_MAX = 700_000
/** Pause before a request refused for being one too many is sent again alone. */
export const ESPERA_RECUSA_MS = 8000

export type Quem = 'principal' | 'rival' | 'avaliador'

/** A finished step, as the run state keeps it. */
export interface PassoFeito {
  v: unknown
  /** When it ended, and how long its requests took. */
  em: string
  ms: number
  tentativas: number
  /** What was still imperfect in the answer used after the last try. */
  ressalvas?: string[]
  /** It was asked for while the gate before it was still evaluating. */
  adiantado?: true
}

export interface ConduzidaState {
  passos: Record<string, PassoFeito>
  /** Answers asked for during a gate and not used yet, with the print of the
   *  request each one answers. */
  adiantados?: Record<string, { impressao: string; passo: PassoFeito }>
  /** Why answers were refused, by step: kept with the analysis's own state,
   *  because it may quote the corpus, and never in the log or on screen. */
  recusas?: Record<string, string[]>
  /** When an AI app does the steps: its name and the conversations that did
   *  each part of the analysis. */
  app?: { nomes: string[]; conversas: Partial<Record<Quem, string[]>> }
  /** The context each model has, in tokens, as the app told the program. */
  contextos?: Record<string, number>
}

export type EstadoConduzido = AgentState & { conduzida?: ConduzidaState }

export interface Pedido<T> {
  /** Lists whose items a new try may send one by one, and the fields that
   *  name an item (`juntar`). */
  porItem?: Readonly<Record<string, readonly string[]>>
  /** The step's name; the same step has the same name in every resume. */
  chave: string
  quem: Quem
  /** The function and phase the call log and the dossier show. */
  funcao: string
  fase: string
  sistema: string
  texto: string
  campos: Schema
  ler: (v: unknown, p: Problemas) => T
  atividade?: Activity
  /** The analysis can go on without this step's answer, so its failure does
   *  not stop the other conversations. */
  dispensavel?: boolean
}

/** At most `max` tasks at once; `sozinho` runs one with no other running. */
export class Fila {
  private rodando = 0
  private esperando: (() => void)[] = []
  private exclusivo = false
  constructor(readonly max: number) {}

  /** Waits for a place and takes it in the same step, so two that were
   *  waiting never take the same one. */
  private async entrar(livre: () => boolean, tomar: () => void): Promise<void> {
    while (!livre()) await new Promise<void>((r) => this.esperando.push(r))
    tomar()
  }
  private avisar(): void {
    const todos = this.esperando
    this.esperando = []
    for (const r of todos) r()
  }
  private naFrente = 0
  /** `cede`: lets the requests that do not yield go first. The rival yields:
   *  nothing waits for it before F4, and everything waits for the main
   *  analyst. */
  async usar<T>(fn: () => Promise<T>, cede = false): Promise<T> {
    if (!cede) this.naFrente++
    await this.entrar(
      () => !this.exclusivo && this.rodando < this.max && !(cede && this.naFrente),
      () => {
        this.rodando++
        if (!cede) this.naFrente--
      }
    )
    // Whoever yielded may have a place now.
    if (!cede) this.avisar()
    try {
      return await fn()
    } finally {
      this.rodando--
      this.avisar()
    }
  }
  async sozinho<T>(fn: () => Promise<T>): Promise<T> {
    await this.entrar(
      () => !this.exclusivo,
      () => (this.exclusivo = true)
    )
    try {
      await this.entrar(
        () => this.rodando === 0,
        () => undefined
      )
      return await fn()
    } finally {
      this.exclusivo = false
      this.avisar()
    }
  }
}

/** The JSON object inside a text answer (alone, fenced or with words around it). */
export function jsonDoTexto(texto: string): unknown {
  const cerca = /```(?:json)?\s*([\s\S]*?)```/i.exec(texto)
  for (const t of [cerca?.[1], texto, texto.slice(texto.indexOf('{'), texto.lastIndexOf('}') + 1)]) {
    if (!t?.trim()) continue
    try {
      const v = JSON.parse(t) as unknown
      if (isObj(v)) return v
    } catch {
      // The next form is tried.
    }
  }
  return null
}

const isAbort = (err: unknown, signal?: AbortSignal): boolean => !!signal?.aborted || (err instanceof Error && err.name === 'AbortError')

/** A refusal for too many requests that names no usage limit: with requests
 *  in parallel it may only mean "one at a time". */
const talvezSoExcesso = (err: LimitError): boolean => !/usage|quota/i.test(err.message)

/** The step ended without a usable answer after the new tries. */
export const semResposta = (err: unknown): boolean => err instanceof RunStop && !!err.code?.startsWith('step-invalid-answer')

export interface ContextoPassos {
  runId: string
  principal: ModelConfig
  avaliador: ModelConfig
  hooks: AgentHooks
  estado: EstadoConduzido
}

interface Adiantado {
  impressao: string
  /** False once the gate changed what it was asked on. */
  vale: boolean
  andamento: Promise<unknown>
}

/** An evaluator judges on its own: each evaluation is a part of its own, so an
 *  AI app never does two of them in the same conversation. */
const papelDe = (p: Pedido<unknown>): string => (p.quem === 'avaliador' ? `avaliador:${p.chave}` : p.quem)

/** Tells the app's conversations apart in the log without its connection id. */
export const impressaoCurta = (s: string): string => createHash('sha256').update(s).digest('hex').slice(0, 8)

const impressaoDe = (p: Pedido<unknown>): string => createHash('sha256').update(`${p.sistema}\0${p.texto}`).digest('hex')

export class Passos {
  private readonly fila: Fila
  private semFerramenta = false
  /** Set when one conversation stopped, so the others start nothing new. */
  private parado = false
  private falhouRegistro = false

  constructor(readonly ctx: ContextoPassos) {
    const local = ctx.principal.service === 'ollama' || ctx.avaliador.service === 'ollama'
    this.fila = new Fila(local ? 1 : SIMULTANEOS)
    ctx.estado.conduzida ??= { passos: {} }
  }

  get feitos(): Record<string, PassoFeito> {
    return this.ctx.estado.conduzida!.passos
  }

  modeloDe(quem: Quem): ModelConfig {
    return quem === 'principal' ? this.ctx.principal : this.ctx.avaliador
  }

  /**
   * How the parts of the analysis were kept apart. With an AI app they are
   * only when the principal, the rival and the evaluators worked in different
   * conversations: what is written about independence follows this.
   */
  get isolamento(): 'passos' | 'papeis' | 'nenhum' {
    const app = this.ctx.estado.conduzida?.app
    if (!app) return 'passos'
    const todas = Object.values(app.conversas).flat()
    return new Set(todas).size === todas.length ? 'papeis' : 'nenhum'
  }
  get aplicativo(): string {
    return (this.ctx.estado.conduzida?.app?.nomes ?? []).join(', ')
  }
  /** The model as the analysis's documents name it. An app the researcher
   *  works in uses the model chosen there, which the program does not know. */
  nomeDoModelo(m: ModelConfig): string {
    if (m.service === CONNECTED_APP) return tx`${this.aplicativo || 'MCP'}, com o modelo escolhido nele`
    const nome = isStarted(m.service) ? `${m.model} (${APP_NAMES[m.service]})` : m.model
    return tx`${nome}, esforço ${m.effort}`
  }
  private anotarApp(quem: Quem, by: { client: string; conversation: string }): void {
    const app = (this.ctx.estado.conduzida!.app ??= { nomes: [], conversas: {} })
    if (!app.nomes.includes(by.client)) app.nomes.push(by.client)
    const lista = (app.conversas[quem] ??= [])
    const c = impressaoCurta(by.conversation)
    if (!lista.includes(c)) lista.push(c)
  }

  /** Characters a request to this conversation's model may have. */
  cabem(quem: Quem): number {
    const m = this.modeloDe(quem)
    const contexto = m.contextTokens ? contextTokensOf(m) : (this.ctx.estado.conduzida?.contextos?.[m.model] ?? contextTokensOf(m))
    return Math.floor(Math.min(contexto, CONTEXTO_MAX) * CHARS_PER_TOKEN * PARTE_DO_CONTEXTO)
  }

  /** Learns the context of the models of an app the program starts. Kept with
   *  the analysis, so a resumed one sizes its requests the same way. */
  async conhecerContextos(): Promise<void> {
    const estado = this.ctx.estado.conduzida!
    for (const m of [this.ctx.principal, this.ctx.avaliador]) {
      if (!isStarted(m.service) || m.contextTokens || estado.contextos?.[m.model]) continue
      const tokens = await contextOf(m.service, m.model)
      if (tokens) (estado.contextos ??= {})[m.model] = tokens
    }
  }

  private conferirParada(): void {
    const stop = this.ctx.hooks.shouldStop()
    if (stop === 'pause') throw new RunStop('paused')
    if (stop === 'cancel') throw new RunStop('cancelled')
    if (this.parado) throw new RunStop('paused')
  }

  async salvar(): Promise<void> {
    try {
      await this.ctx.hooks.save(structuredClone(this.ctx.estado))
    } catch {
      throw new RunStop('error', 'state-save-failed')
    }
  }

  /** Program work whose result must be the same after a resume (an
   *  anonymisation done again would change the corpus under the analysis). */
  async guardar<T>(chave: string, fn: () => Promise<T>): Promise<T> {
    const feito = this.feitos[chave]
    if (feito) return structuredClone(feito.v) as T
    this.conferirParada()
    const inicio = Date.now()
    const v = await fn()
    this.feitos[chave] = { v, em: new Date().toISOString(), ms: Date.now() - inicio, tentativas: 1 }
    await this.salvar()
    return structuredClone(v)
  }

  /** The failure that stopped the analysis, not the stops it caused elsewhere. */
  causa: RunStop | undefined

  /** Runs a step, or gives back its saved answer. A failure stops the other
   *  conversations before their next request. */
  async pedir<T>(p: Pedido<T>): Promise<T> {
    this.emCurso.add(p.chave)
    const andamento = this.executar(p)
    this.abertos.add(andamento)
    try {
      return await andamento
    } catch (err) {
      const stop = this.falha(err)
      if (!(p.dispensavel && semResposta(stop))) {
        if (!this.parado) this.causa = stop
        this.parado = true
      }
      throw stop
    } finally {
      this.abertos.delete(andamento)
    }
  }

  /**
   * The same conversations, asked for before their turn: while a gate
   * evaluates, the next step starts on a copy of what the gate is judging.
   * The answer waits aside. When the step's turn comes it is used only if the
   * request is, word for word, the one that was sent, so nothing corrected by
   * the gate is ever left out; otherwise the step is done again.
   */
  adiantado(): Passos | null {
    if (this.fila.max < 2) return null
    const p = Object.create(this) as Passos
    const rodada = this.rodada
    p.pedir = (x) => {
      // After a gate that changed something, the rest of the old chain would
      // only spend requests; a step whose turn came is already being asked for.
      if (rodada !== this.rodada || this.emCurso.has(x.chave)) return Promise.reject(new RunStop('paused'))
      return this.adiantar(x)
    }
    return p
  }
  /** Counts the times early work was thrown away. */
  private rodada = 0
  private readonly emCurso = new Set<string>()
  private readonly adiantados = new Map<string, Adiantado>()

  private async adiantar<T>(p: Pedido<T>): Promise<T> {
    const pronto = this.feitos[p.chave] ?? this.guardado(p)
    if (pronto) return structuredClone(pronto.v) as T
    const a: Adiantado = { impressao: impressaoDe(p), vale: true, andamento: Promise.resolve() }
    const andamento = this.executar(p, a)
    a.andamento = andamento
    this.adiantados.set(p.chave, a)
    this.abertos.add(andamento)
    try {
      return await andamento
    } finally {
      this.abertos.delete(andamento)
    }
  }
  /** The saved early answer to exactly this request. */
  private guardado(p: Pedido<unknown>): PassoFeito | undefined {
    const x = this.ctx.estado.conduzida!.adiantados?.[p.chave]
    return x?.impressao === impressaoDe(p) ? x.passo : undefined
  }
  /** The gate asked for changes: what was started on the old text stops. */
  descartar(): void {
    for (const a of this.adiantados.values()) a.vale = false
    this.adiantados.clear()
    this.rodada++
    delete this.ctx.estado.conduzida!.adiantados
  }

  private readonly abertos = new Set<Promise<unknown>>()
  /** Lets no new request start and waits for those in progress, whose answers
   *  are saved. */
  async encerrar(): Promise<void> {
    this.parado = true
    while (this.abertos.size) await Promise.allSettled([...this.abertos])
  }

  private async executar<T>(p: Pedido<T>, cedo?: Adiantado): Promise<T> {
    const feito = this.feitos[p.chave]
    if (feito) return structuredClone(feito.v) as T
    if (!cedo) {
      const a = this.adiantados.get(p.chave)
      this.adiantados.delete(p.chave)
      if (a?.impressao === impressaoDe(p)) {
        if (p.atividade) this.ctx.hooks.progress({ calls: this.ctx.estado.calls, activity: p.atividade })
        await a.andamento
      } else if (a) a.vale = false
      const pronto = this.guardado(p)
      delete this.ctx.estado.conduzida!.adiantados?.[p.chave]
      if (pronto) {
        this.feitos[p.chave] = { ...pronto, adiantado: true }
        await this.salvar()
        return structuredClone(pronto.v) as T
      }
    }
    const modelo = this.modeloDe(p.quem)
    if (p.texto.length + p.sistema.length > this.cabem(p.quem)) throw new RunStop('error', 'step-too-large')
    const inicio = Date.now()
    const turns: Turn[] = [{ role: 'user', content: p.texto }]
    let anterior: unknown = null
    for (let tentativa = 1; ; tentativa++) {
      if (cedo && !cedo.vale) throw new RunStop('paused')
      const reply = await this.chamar(p, modelo, turns, tentativa, anterior !== null, cedo)
      if (reply.stop === 'refusal') throw new RunStop('error', 'refusal')
      const chamadas = reply.turn.toolCalls
      const entregue = chamadas.find((c) => c.name === ENTREGAR)?.arguments ?? jsonDoTexto(reply.turn.content)
      const bruto = entregue === null ? null : juntar(anterior, entregue, p.porItem)
      const problemas = new Problemas()
      let valor: T | undefined
      if (reply.stop === 'length') problemas.grave(tx('a resposta foi cortada pelo limite de tamanho; entregue de novo, mais concisa, sem deixar campos de fora'))
      else if (bruto === null) problemas.grave(tx`entregue a resposta ${this.semFerramenta ? tx('como um único objeto JSON') : tx`com a ferramenta ${ENTREGAR}`}, com os campos pedidos`)
      else valor = p.ler(bruto, problemas)
      const ultima = tentativa > NOVAS_TENTATIVAS
      const pronto = !problemas.graves.length && (!problemas.leves.length || ultima)
      if (pronto) {
        const passo: PassoFeito = {
          v: valor,
          em: new Date().toISOString(),
          ms: Date.now() - inicio,
          tentativas: tentativa,
          ...(problemas.leves.length ? { ressalvas: problemas.leves.slice(0, 20) } : {})
        }
        if (!cedo) this.feitos[p.chave] = passo
        else if (cedo.vale) (this.ctx.estado.conduzida!.adiantados ??= {})[p.chave] = { impressao: cedo.impressao, passo }
        await this.salvar()
        return structuredClone(valor) as T
      }
      ;(this.ctx.estado.conduzida!.recusas ??= {})[p.chave] = [...problemas.graves.map((x) => tx`grave: ${x}`), ...problemas.leves].slice(0, 40)
      if (ultima) throw new RunStop('error', `step-invalid-answer:${p.chave}`)
      const inteira = reply.stop === 'length' || bruto === null
      anterior = inteira ? null : bruto
      const aviso =
        (inteira
          ? tx('A resposta ainda não pode ser usada. Corrija o que segue e entregue a resposta inteira de novo:\n')
          : tx`A resposta ainda não pode ser usada. Corrija o que segue e entregue só os campos que mudam, cada um completo; o que você não reenviar fica como está.${p.porItem ? tx` Em ${Object.keys(p.porItem).join(tx(' e '))}, basta reenviar os itens que mudam.` : ''}\n`) +
        [...problemas.graves, ...problemas.leves].slice(0, 40).map((x) => `- ${x}`).join('\n')
      turns.push(reply.turn)
      if (chamadas.length) turns.push({ role: 'tool', results: chamadas.map((c) => ({ toolCallId: c.id, content: aviso, isError: true })) })
      else turns.push({ role: 'user', content: aviso })
    }
  }

  /** `parcial`: a new try may leave out the fields that stay as they are. */
  private ferramenta(p: Pedido<unknown>, parcial: boolean): ToolSpec {
    if (parcial) return { name: ENTREGAR, description: tx('Entrega a correção deste passo: só os campos que mudam, cada um completo. Chame uma única vez.'), parameters: { ...p.campos, required: [] } }
    return { name: ENTREGAR, description: tx('Entrega a resposta deste passo, com todos os campos preenchidos. Chame uma única vez.'), parameters: p.campos }
  }

  private async chamar(p: Pedido<unknown>, modelo: ModelConfig, turns: Turn[], tentativa: number, parcial: boolean, cedo?: Adiantado): Promise<ModelReply> {
    const { hooks, estado, runId } = this.ctx
    const enviar = async (): Promise<ModelReply> => {
      this.conferirParada()
      // The gate may ask for changes while early requests wait for a place:
      // sent anyway, they would hold up the correction and be thrown away.
      if (cedo && !cedo.vale) throw new RunStop('paused')
      hooks.progress({ calls: estado.calls, ...(p.atividade && !cedo ? p.quem === 'rival' ? { activity: { ...p.atividade, sub: 1 }, lane: 1 } : { activity: p.atividade } : {}) })
      const inicio = Date.now()
      const sistema = this.semFerramenta
        ? tx`${p.sistema}\n\nResponda só com um objeto JSON, sem texto em volta, neste formato (JSON Schema):\n${JSON.stringify(p.campos)}`
        : p.sistema
      let reply: ModelReply
      try {
        reply = await agentDeps.complete(modelo, sistema, turns, this.semFerramenta ? [] : [this.ferramenta(p, parcial)], {
          sessionId: `${runId}-${p.chave}-t${tentativa}`.replace(/[^A-Za-z0-9_-]/g, '-'),
          role: papelDe(p),
          ...(hooks.signal ? { signal: hooks.signal } : {})
        })
      } catch (err) {
        if (isAbort(err, hooks.signal)) throw new RunStop(hooks.shouldStop() === 'cancel' ? 'cancelled' : 'paused')
        throw err
      }
      estado.calls += 1
      if (reply.by) this.anotarApp(p.quem, reply.by)
      hooks.progress({ calls: estado.calls })
      await this.registrar(p, modelo, reply, inicio, tentativa)
      return reply
    }
    try {
      return await this.fila.usar(enviar, p.quem === 'rival')
    } catch (err) {
      if (err instanceof RunStop) throw err
      if (err instanceof ProviderError && err.code === 'tools_refused' && !this.semFerramenta) {
        this.semFerramenta = true
        return this.chamar(p, modelo, turns, tentativa, parcial, cedo)
      }
      if (err instanceof LimitError && talvezSoExcesso(err)) {
        try {
          return await this.fila.sozinho(async () => {
            try {
              await timing.sleep(ESPERA_RECUSA_MS, hooks.signal)
            } catch {
              throw new RunStop(hooks.shouldStop() === 'cancel' ? 'cancelled' : 'paused')
            }
            return enviar()
          })
        } catch (again) {
          throw this.falha(again)
        }
      }
      throw this.falha(err)
    }
  }

  private falha(err: unknown): RunStop {
    if (err instanceof RunStop) return err
    if (err instanceof LimitError || err instanceof AuthError || err instanceof ProviderError || err instanceof ContextError) {
      return new RunStop('error', err.message, err)
    }
    return new RunStop('error', 'unexpected')
  }

  private async registrar(p: Pedido<unknown>, modelo: ModelConfig, reply: ModelReply, inicio: number, tentativa: number): Promise<void> {
    const line = {
      conversa: p.quem,
      funcao: p.funcao,
      fase: p.fase,
      passo: p.chave,
      tentativa,
      esforco: modelo.effort,
      inicio: new Date(inicio).toISOString(),
      duracao_ms: Date.now() - inicio,
      ...(reply.usage ? { tokens_enviados: reply.usage.inputTokens, tokens_recebidos: reply.usage.outputTokens } : {}),
      parada: reply.stop,
      ...(reply.by ? { aplicativo: reply.by.client, conversa_do_aplicativo: impressaoCurta(reply.by.conversation) } : {})
    }
    try {
      await callRust('ai.calls.append', { id: this.ctx.runId, line })
    } catch {
      if (!this.falhouRegistro) this.ctx.hooks.warn?.('call-log-not-written')
      this.falhouRegistro = true
    }
  }
}

/** Runs the tasks together and waits for all, even when one fails: work
 *  already paid for is saved before the failure stops the analysis. */
export async function juntos<T>(tarefas: (() => Promise<T>)[]): Promise<T[]> {
  const fins = await Promise.allSettled(tarefas.map((t) => t()))
  const falha = fins.find((f): f is PromiseRejectedResult => f.status === 'rejected')
  if (falha) throw falha.reason
  return fins.map((f) => (f as PromiseFulfilledResult<T>).value)
}
