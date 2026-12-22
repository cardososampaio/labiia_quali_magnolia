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
import { callRust } from '../../protocol'
import { agentDeps, type AgentHooks, type AgentState } from '../agent'
import { RunStop } from '../anonymize'
import { contextTokensOf, CHARS_PER_TOKEN } from '../budget'
import { AuthError, ContextError, LimitError, ProviderError } from '../providers/errors'
import { timing } from '../providers/complete'
import type { ModelConfig, ModelReply, ToolSpec, Turn } from '../providers/types'
import type { Activity } from '../progress-detail'
import { isObj, Problemas, type Schema } from './leitor'

export const NOVAS_TENTATIVAS = 2
export const SIMULTANEOS = 4
export const ENTREGAR = 'entregar'
/** Share of the model's context one request may fill. */
export const PARTE_DO_CONTEXTO = 0.6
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
}

export interface ConduzidaState {
  passos: Record<string, PassoFeito>
  /** Why answers were refused, by step: kept with the analysis's own state,
   *  because it may quote the corpus, and never in the log or on screen. */
  recusas?: Record<string, string[]>
}

export type EstadoConduzido = AgentState & { conduzida?: ConduzidaState }

export interface Pedido<T> {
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
  async usar<T>(fn: () => Promise<T>): Promise<T> {
    await this.entrar(
      () => !this.exclusivo && this.rodando < this.max,
      () => this.rodando++
    )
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

  /** Characters a request to this conversation's model may have. */
  cabem(quem: Quem): number {
    return Math.floor(contextTokensOf(this.modeloDe(quem)) * CHARS_PER_TOKEN * PARTE_DO_CONTEXTO)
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

  private readonly abertos = new Set<Promise<unknown>>()
  /** Lets no new request start and waits for those in progress, whose answers
   *  are saved. */
  async encerrar(): Promise<void> {
    this.parado = true
    while (this.abertos.size) await Promise.allSettled([...this.abertos])
  }

  private async executar<T>(p: Pedido<T>): Promise<T> {
    const feito = this.feitos[p.chave]
    if (feito) return structuredClone(feito.v) as T
    const modelo = this.modeloDe(p.quem)
    if (p.texto.length + p.sistema.length > this.cabem(p.quem)) throw new RunStop('error', 'step-too-large')
    const inicio = Date.now()
    const turns: Turn[] = [{ role: 'user', content: p.texto }]
    for (let tentativa = 1; ; tentativa++) {
      const reply = await this.chamar(p, modelo, turns, tentativa)
      if (reply.stop === 'refusal') throw new RunStop('error', 'refusal')
      const chamadas = reply.turn.toolCalls
      const bruto = chamadas.find((c) => c.name === ENTREGAR)?.arguments ?? jsonDoTexto(reply.turn.content)
      const problemas = new Problemas()
      let valor: T | undefined
      if (reply.stop === 'length') problemas.grave('a resposta foi cortada pelo limite de tamanho; entregue de novo, mais concisa, sem deixar campos de fora')
      else if (bruto === null) problemas.grave(`entregue a resposta ${this.semFerramenta ? 'como um único objeto JSON' : `com a ferramenta ${ENTREGAR}`}, com os campos pedidos`)
      else valor = p.ler(bruto, problemas)
      const ultima = tentativa > NOVAS_TENTATIVAS
      const pronto = !problemas.graves.length && (!problemas.leves.length || ultima)
      if (pronto) {
        this.feitos[p.chave] = {
          v: valor,
          em: new Date().toISOString(),
          ms: Date.now() - inicio,
          tentativas: tentativa,
          ...(problemas.leves.length ? { ressalvas: problemas.leves.slice(0, 20) } : {})
        }
        await this.salvar()
        return structuredClone(valor) as T
      }
      ;(this.ctx.estado.conduzida!.recusas ??= {})[p.chave] = [...problemas.graves.map((x) => `grave: ${x}`), ...problemas.leves].slice(0, 40)
      if (ultima) throw new RunStop('error', `step-invalid-answer:${p.chave}`)
      const aviso =
        `A resposta ainda não pode ser usada. Corrija o que segue e entregue a resposta inteira de novo:\n` +
        [...problemas.graves, ...problemas.leves].slice(0, 40).map((x) => `- ${x}`).join('\n')
      turns.push(reply.turn)
      if (chamadas.length) turns.push({ role: 'tool', results: chamadas.map((c) => ({ toolCallId: c.id, content: aviso, isError: true })) })
      else turns.push({ role: 'user', content: aviso })
    }
  }

  private ferramenta(p: Pedido<unknown>): ToolSpec {
    return { name: ENTREGAR, description: 'Entrega a resposta deste passo, com todos os campos preenchidos. Chame uma única vez.', parameters: p.campos }
  }

  private async chamar(p: Pedido<unknown>, modelo: ModelConfig, turns: Turn[], tentativa: number): Promise<ModelReply> {
    const { hooks, estado, runId } = this.ctx
    const enviar = async (): Promise<ModelReply> => {
      this.conferirParada()
      hooks.progress({ calls: estado.calls, ...(p.atividade ? p.quem === 'rival' ? { activity: { ...p.atividade, sub: 1 }, lane: 1 } : { activity: p.atividade } : {}) })
      const inicio = Date.now()
      const sistema = this.semFerramenta
        ? `${p.sistema}\n\nResponda só com um objeto JSON, sem texto em volta, neste formato (JSON Schema):\n${JSON.stringify(p.campos)}`
        : p.sistema
      let reply: ModelReply
      try {
        reply = await agentDeps.complete(modelo, sistema, turns, this.semFerramenta ? [] : [this.ferramenta(p)], {
          sessionId: `${runId}-${p.chave}-t${tentativa}`.replace(/[^A-Za-z0-9_-]/g, '-'),
          ...(hooks.signal ? { signal: hooks.signal } : {})
        })
      } catch (err) {
        if (isAbort(err, hooks.signal)) throw new RunStop(hooks.shouldStop() === 'cancel' ? 'cancelled' : 'paused')
        throw err
      }
      estado.calls += 1
      hooks.progress({ calls: estado.calls })
      await this.registrar(p, modelo, reply, inicio, tentativa)
      return reply
    }
    try {
      return await this.fila.usar(enviar)
    } catch (err) {
      if (err instanceof RunStop) throw err
      if (err instanceof ProviderError && err.code === 'tools_refused' && !this.semFerramenta) {
        this.semFerramenta = true
        return this.chamar(p, modelo, turns, tentativa)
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
      parada: reply.stop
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
