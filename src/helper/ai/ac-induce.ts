/**
 * The codebook of a content analysis: reading and checking it, and, in the
 * AI mode, having the model write it.
 *
 * - A codebook is a list of `AcCategory` (as the window writes it in the
 *   project mode). Each category has a ref (`K1`, `K2`, ...), a name and a
 *   definition; the examples are optional. The model answers with the ref.
 * - In the AI mode a conversation with the file tools writes
 *   `livro-de-categorias.json` from a sample of up to `AC_SAMPLE` units
 *   (the text goes in its first message), with 2 to 12 categories. The
 *   program then classifies a pilot of up to `AC_PILOT` units with that
 *   codebook (one run each) and the same conversation reviews the
 *   definitions in its light and writes the file again. The pilot is ours,
 *   not acR's, whose induced mode is a single call.
 * - The conversation may read only what it writes itself: the sample comes
 *   from the units as they are sent (anonymised when the run anonymises), so
 *   it never needs `corpus/`.
 * - An AI app (`providers/hosted.ts`) gets no file tools: it hands the list in
 *   as the answer to each request, and the program writes the file.
 * - A codebook that does not pass the check goes back to the model with the
 *   reason, at most `AC_CODEBOOK_FIXES` times. The checked codebook is
 *   written back with its refs renumbered in order, so the file always
 *   holds the refs the classification used.
 */
import { tx } from './idioma'
import type { AgentSpec, AgentState } from './agent'
import type { AcProgress, AcUnit, PilotLine } from './ac'
import { fileTools } from './tools'
import type { ModelConfig, Turn } from './providers/types'

export interface AcCategory {
  ref: string
  codeGuid?: string
  name: string
  definition: string
  examplesPos: string[]
  examplesNeg: string[]
}

/** The slot of the AI mode's system prompt, filled once the codebook exists
 *  (the window's `AC_CATEGORIES_SLOT`). */
export const AC_CATEGORIES_SLOT = '{{CATEGORIAS}}'
export const AC_INDUCED_CODEBOOK_FILE = 'livro-de-categorias.json'
export const AC_MIN_CATEGORIES = 2
export const AC_MAX_CATEGORIES = 12
/** Units in the sample the model builds the codebook from. */
export const AC_SAMPLE = 60
/** Units the program classifies with the first codebook before the review. */
export const AC_PILOT = 30
/** Longest text of a sample unit in the first message (code points). */
export const AC_SAMPLE_UNIT_CHARS = 1500
/** Longest text of a pilot unit in the review message (code points). */
const PILOT_UNIT_CHARS = 400
/** Times a codebook that fails the check goes back to the model. */
export const AC_CODEBOOK_FIXES = 2
const NOTES_FILE = 'notas-de-continuidade-livro.md'
const PILOT_FILE = 'piloto.jsonl'

/** Why a codebook failed the check, as a short text the model can act on. */
export class CodebookError extends Error {
  constructor(reason: string) {
    super(reason)
    this.name = 'CodebookError'
  }
}

function oneLine(text: string): string {
  return text.replace(/\s+/g, ' ').trim()
}

function cut(text: string, max: number): string {
  const cps = [...text]
  return cps.length > max ? cps.slice(0, max).join('') + ' [...]' : text
}

function strings(value: unknown, field: string, index: number): string[] {
  if (value === undefined || value === null) return []
  if (!Array.isArray(value) || value.some((v) => typeof v !== 'string')) {
    throw new CodebookError(tx`categoria ${index + 1}: "${field}" deve ser uma lista de textos`)
  }
  return (value as string[]).map((v) => v.trim()).filter(Boolean)
}

/**
 * Reads and checks a codebook. `renumber`: refs become `K1`..`Kn` in order
 * (the AI mode); otherwise each ref must be a unique `K<n>` as written.
 */
export function parseCodebook(text: string, opts: { renumber: boolean; min?: number; max?: number }): AcCategory[] {
  let raw: unknown
  try {
    raw = JSON.parse(text.replace(/^﻿/, ''))
  } catch {
    throw new CodebookError(tx('o arquivo não é um JSON válido'))
  }
  if (!Array.isArray(raw)) throw new CodebookError(tx('o arquivo deve ser uma lista de categorias'))
  const min = opts.min ?? 1
  const max = opts.max ?? Number.POSITIVE_INFINITY
  if (raw.length < min || raw.length > max) {
    throw new CodebookError(tx`a lista tem ${raw.length} categorias; são necessárias de ${min} a ${max}`)
  }
  const names = new Set<string>()
  const refs = new Set<string>()
  return raw.map((item, i) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) throw new CodebookError(tx`categoria ${i + 1}: não é um objeto`)
    const c = item as Record<string, unknown>
    const name = typeof c.name === 'string' ? oneLine(c.name) : ''
    const definition = typeof c.definition === 'string' ? c.definition.trim() : ''
    if (!name) throw new CodebookError(tx`categoria ${i + 1}: falta "name"`)
    if (!definition) throw new CodebookError(tx`categoria ${i + 1}: falta "definition"`)
    const folded = name.toLocaleLowerCase('pt-BR')
    if (names.has(folded)) throw new CodebookError(tx`o nome "${name}" aparece em mais de uma categoria`)
    names.add(folded)
    let ref = `K${i + 1}`
    if (!opts.renumber) {
      ref = typeof c.ref === 'string' ? c.ref.trim().toUpperCase() : ''
      if (!/^K\d+$/.test(ref) || refs.has(ref)) throw new CodebookError(tx`categoria ${i + 1}: código inválido ou repetido`)
    }
    refs.add(ref)
    const category: AcCategory = {
      ref,
      name,
      definition,
      examplesPos: strings(c.examplesPos, 'examplesPos', i),
      examplesNeg: strings(c.examplesNeg, 'examplesNeg', i)
    }
    if (!opts.renumber && typeof c.codeGuid === 'string' && c.codeGuid) category.codeGuid = c.codeGuid
    return category
  })
}

/** The `CATEGORIAS:` list of the system prompt, the same as the window's
 *  `categoryList`: `- K1, <nome>: <definição>` with its examples. */
export function categoryList(categories: AcCategory[]): string {
  return categories
    .map((c) => {
      const lines = [`- ${c.ref}, ${oneLine(c.name)}: ${oneLine(c.definition)}`]
      if (c.examplesPos.length) lines.push(tx('  Exemplos positivos:'), ...c.examplesPos.map((e) => `    - "${oneLine(e)}"`))
      if (c.examplesNeg.length) lines.push(tx('  Exemplos negativos:'), ...c.examplesNeg.map((e) => `    - "${oneLine(e)}"`))
      return lines.join('\n')
    })
    .join('\n')
}

/** Up to `n` units spread evenly over the list, in order. */
export function spread<T>(items: T[], n: number): T[] {
  if (items.length <= n) return [...items]
  const out: T[] = []
  for (let i = 0; i < n; i++) out.push(items[Math.floor((i * items.length) / n)]!)
  return out
}

const induceSystem = (): string => [
  tx('Você constrói o livro de categorias de uma análise de conteúdo qualitativa feita pelo labiia_quali.'),
  tx('As categorias servem para classificar cada unidade de texto (um parágrafo ou uma resposta) tendo em vista a pergunta de pesquisa.'),
  tx('Grave arquivos com gravar_arquivo; você só pode ler os arquivos que gravar.'),
  tx('O pesquisador não está disponível durante a execução: siga com a melhor escolha documentada.'),
  tx('Quando terminar, responda sem chamar ferramentas, com um resumo curto.')
].join('\n')

function induceMessage(question: string, multilabel: boolean, sample: AcUnit[]): string {
  const rule = multilabel
    ? tx('Uma unidade pode pertencer a mais de uma categoria.')
    : tx('Cada unidade será classificada em exatamente uma categoria: as categorias devem ser mutuamente exclusivas e, juntas, cobrir o corpus.')
  const units = sample.map((u) => `[${u.unitId}]\n${cut(u.text, AC_SAMPLE_UNIT_CHARS)}`).join('\n\n')
  return [
    tx`Pergunta de pesquisa: ${oneLine(question)}`,
    rule,
    tx`Leia a amostra abaixo (${sample.length} unidades do corpus) e grave \`${AC_INDUCED_CODEBOOK_FILE}\` com gravar_arquivo: ` +
      tx`uma lista JSON de ${AC_MIN_CATEGORIES} a ${AC_MAX_CATEGORIES} categorias, cada uma no formato ` +
      tx('{"ref": "K1", "name": "nome curto", "definition": "o que entra e o que não entra na categoria", ') +
      tx('"examplesPos": ["trecho literal da amostra que pertence a ela"], "examplesNeg": ["trecho literal parecido que não pertence"]}. ') +
      tx('Use K1, K2, ... em ordem. Até 5 exemplos positivos e 3 negativos por categoria, curtos e copiados da amostra.'),
    tx('Depois o programa classifica um piloto com o seu livro e devolve o resultado para você rever as definições.'),
    tx`AMOSTRA:\n\n${units}`
  ].join('\n\n')
}

function pilotMessage(lines: PilotLine[], units: Map<string, AcUnit>): string {
  const body = lines
    .map((l) => {
      const text = cut(oneLine(units.get(l.unitId)?.text ?? ''), PILOT_UNIT_CHARS)
      const verdict = l.status === 'ok' ? `${l.categories.join(', ') || tx('nenhuma categoria')}: ${oneLine(l.reasoning)}` : tx('resposta inválida')
      return `[${l.unitId}] ${verdict}\n  "${text}"`
    })
    .join('\n')
  return [
    tx`O programa classificou um piloto de ${lines.length} unidades com o seu livro (uma rodada por unidade):`,
    body,
    tx('Reveja as definições à luz do piloto: onde houve classificação duvidosa, resposta inválida ou categoria que ninguém usou, ' +
      'ajuste nomes, definições e exemplos, junte ou separe categorias. ') +
      tx`Grave de novo \`${AC_INDUCED_CODEBOOK_FILE}\`, no mesmo formato e com ${AC_MIN_CATEGORIES} a ${AC_MAX_CATEGORIES} categorias, ` +
      tx('mesmo que mantenha tudo como estava, e responda sem chamar ferramentas.')
  ].join('\n\n')
}

function fixMessage(reason: string): string {
  return (
    tx`\`${AC_INDUCED_CODEBOOK_FILE}\` não passou na conferência do programa: ${reason}. ` +
    tx('Corrija e grave o arquivo de novo, no formato pedido, e responda sem chamar ferramentas.')
  )
}

/** What the induction needs from the run that calls it. */
export interface InduceContext {
  runId: string
  model: ModelConfig
  question: string
  multilabel: boolean
  units: AcUnit[]
  /** The run's progress record; the induction moves its phase on. */
  progress: AcProgress
  save(): Promise<void>
  /** Runs (or resumes) one agent step; stops the run when the agent does not finish. */
  agentStep(spec: AgentSpec, resume?: AgentState): Promise<AgentState>
  /** Asks an AI app, which answers with the codebook itself. */
  ask?(system: string, turns: Turn[], sessionId: string): Promise<string>
  readText(path: string): Promise<string>
  writeText(path: string, text: string): Promise<void>
  /** Classifies `units` once with `categories`. */
  pilot(units: AcUnit[], categories: AcCategory[]): Promise<PilotLine[]>
}

/** Writes and reviews the AI mode's codebook; returns it once checked. */
export async function induce(ctx: InduceContext): Promise<AcCategory[]> {
  const sample = spread(ctx.units, AC_SAMPLE)
  const agent: AgentSpec = {
    runId: ctx.runId,
    // A conversation held to the files it writes itself (see the header).
    role: 'sub',
    model: ctx.model,
    system: induceSystem(),
    firstMessage: induceMessage(ctx.question, ctx.multilabel, sample),
    tools: fileTools,
    doneFiles: [AC_INDUCED_CODEBOOK_FILE],
    readable: [NOTES_FILE],
    sessionId: `${ctx.runId}-livro`,
    notesFile: NOTES_FILE
  }

  /** Runs the conversation until the file passes the check. */
  const converse = async (resume?: AgentState): Promise<AcCategory[]> => {
    let state = await ctx.agentStep(agent, resume)
    for (;;) {
      let reason: string
      try {
        const text = await ctx.readText(AC_INDUCED_CODEBOOK_FILE)
        const categories = parseCodebook(text, { renumber: true, min: AC_MIN_CATEGORIES, max: AC_MAX_CATEGORIES })
        await ctx.writeText(AC_INDUCED_CODEBOOK_FILE, JSON.stringify(categories, null, 2) + '\n')
        return categories
      } catch (err) {
        if (!(err instanceof CodebookError)) throw err
        reason = err.message
      }
      const fixes = ctx.progress.fixes ?? 0
      if (fixes >= AC_CODEBOOK_FIXES) throw new Error('invalid-codebook')
      ctx.progress.fixes = fixes + 1
      state = { ...state, idle: 0, turns: [...state.turns, { role: 'user', content: fixMessage(reason) }] }
      ctx.progress.agent = state
      await ctx.save()
      state = await ctx.agentStep(agent, state)
    }
  }

  if (ctx.ask) return induceWithApp({ ...ctx, ask: ctx.ask }, sample)

  if (ctx.progress.phase === 'induce') {
    await converse(ctx.progress.agent)
    ctx.progress.phase = 'pilot'
    delete ctx.progress.fixes
    await ctx.save()
  }
  if (ctx.progress.phase === 'pilot') {
    const draft = parseCodebook(await ctx.readText(AC_INDUCED_CODEBOOK_FILE), { renumber: false })
    const lines = await ctx.pilot(spread(ctx.units, AC_PILOT), draft)
    await ctx.writeText(PILOT_FILE, lines.map((l) => JSON.stringify(l) + '\n').join(''))
    const byId = new Map(ctx.units.map((u) => [u.unitId, u]))
    const state = ctx.progress.agent!
    ctx.progress.agent = { ...state, idle: 0, turns: [...state.turns, { role: 'user', content: pilotMessage(lines, byId) }] }
    ctx.progress.phase = 'review'
    ctx.progress.pilotUnits = lines.length
    await ctx.save()
  }
  return converse(ctx.progress.agent)
}

/** The same three steps with an AI app: a draft, the pilot and the review. The
 *  file keeps each finished codebook, so a resumed run asks only for what is
 *  missing. */
async function induceWithApp(ctx: InduceContext & { ask: NonNullable<InduceContext['ask']> }, sample: AcUnit[]): Promise<AcCategory[]> {
  const system = [
    tx('Você constrói o livro de categorias de uma análise de conteúdo qualitativa feita pelo labiia_quali.'),
    tx('As categorias servem para classificar cada unidade de texto (um parágrafo ou uma resposta) tendo em vista a pergunta de pesquisa.'),
    tx('A resposta é a própria lista JSON de categorias, inteira. Onde o texto falar em gravar o arquivo, entregue a lista como resposta.')
  ].join('\n')

  const converse = async (message: string, session: string): Promise<AcCategory[]> => {
    const turns: Turn[] = [{ role: 'user', content: message }]
    for (let attempt = 1; ; attempt++) {
      const text = await ctx.ask(system, turns, `${ctx.runId}-${session}-t${attempt}`)
      try {
        const categories = parseCodebook(text, { renumber: true, min: AC_MIN_CATEGORIES, max: AC_MAX_CATEGORIES })
        await ctx.writeText(AC_INDUCED_CODEBOOK_FILE, JSON.stringify(categories, null, 2) + '\n')
        return categories
      } catch (err) {
        if (!(err instanceof CodebookError)) throw err
        if (attempt > AC_CODEBOOK_FIXES) throw new Error('invalid-codebook')
        turns.push({ role: 'assistant', content: text, toolCalls: [] }, { role: 'user', content: fixMessage(err.message) })
      }
    }
  }

  if (ctx.progress.phase === 'induce') {
    await converse(induceMessage(ctx.question, ctx.multilabel, sample), 'livro')
    ctx.progress.phase = 'pilot'
    await ctx.save()
  }
  if (ctx.progress.phase === 'pilot') {
    const draft = parseCodebook(await ctx.readText(AC_INDUCED_CODEBOOK_FILE), { renumber: false })
    const lines = await ctx.pilot(spread(ctx.units, AC_PILOT), draft)
    await ctx.writeText(PILOT_FILE, lines.map((l) => JSON.stringify(l) + '\n').join(''))
    ctx.progress.phase = 'review'
    ctx.progress.pilotUnits = lines.length
    await ctx.save()
  }
  const lines = (await ctx.readText(PILOT_FILE)).split('\n').filter(Boolean).map((l) => JSON.parse(l) as PilotLine)
  const draft = await ctx.readText(AC_INDUCED_CODEBOOK_FILE)
  const byId = new Map(ctx.units.map((u) => [u.unitId, u]))
  return converse(
    [tx`Pergunta de pesquisa: ${oneLine(ctx.question)}`, tx`Este é o livro de categorias que você construiu:\n${draft}`, pilotMessage(lines, byId)].join('\n\n'),
    'livro-revisao'
  )
}
