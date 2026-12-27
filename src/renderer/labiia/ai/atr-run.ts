/**
 * Starting a thematic analysis: the system prompt, the first message and
 * the run spec the helper receives.
 *
 * The skill decides how the analysis is done; the first message fixes what
 * the skill would otherwise ask (route 1, Autonomous; the chosen depth;
 * literature level 1, none; the Isolated profile), names the folders the
 * skill's instructions refer to, and says how those instructions apply
 * here (`prompts/atr-adaptacao.md`). The prompts are Portuguese product
 * text kept in their own files.
 */
import systemText from './prompts/atr-sistema.md?raw'
import adaptationText from './prompts/atr-adaptacao.md?raw'
import { fileChunks } from '../../../helper/ai/anonymize-text'
import { anonymizeBudget } from '../../../helper/ai/budget'
import { BLOCKS_FILE, atrBlocks } from './atr-blocks'
import { corpusFiles, CONTEXT_DIR, CORPUS_DIR, normalizeLines, type AtrFile, type AtrManifest, type AtrSpec } from './atr-corpus'
import type { AnalysisLanguage } from './analysis-language'
import type { ModelConfig, RunSpec } from './types'

export type { AtrSpec } from './atr-corpus'

/** The run is done when both of the skill's deliverables exist. */
export const ATR_DONE_FILES = ['saida/06-relatorio-final.md', 'saida/07-dossie-de-auditoria.md']

/** The quick analysis writes a single report. Mirrors `RELATORIO` in
 *  src/helper/ai/atr-conduzida/rapida.ts. */
export const ATR_QUICK_DONE_FILES = ['saida/analise-tematica-rapida.md']

export function atrSystem(): string {
  return normalizeLines(systemText).trim()
}

/** The adaptation text with the privacy paragraph of the checkbox's value. */
export function atrAdaptation(anonymize: boolean): string {
  const keep = anonymize ? 'se-anonimizar' : 'se-nao-anonimizar'
  return normalizeLines(adaptationText)
    .replace(/<!-- (se-anonimizar|se-nao-anonimizar) -->\n([\s\S]*?)<!-- fim -->\n?/g, (_, which: string, body: string) =>
      which === keep ? body : ''
    )
    .trim()
}

const DEPTH = { rapida: 'Rápida', essencial: '1, Essencial', aprofundada: '2, Aprofundada' } as const

const UNIT_TEXT = {
  documents:
    'Cada arquivo do corpus é um documento do projeto, inteiro. Nas pesquisas (questionários), cada resposta vem depois de uma linha `[resposta <respondente> · pergunta <pergunta>]`.',
  codes:
    'Cada arquivo do corpus reúne, de um documento do projeto, só os trechos codificados com os códigos escolhidos (os subcódigos contam no código acima deles). Cada trecho vem depois de uma linha com `[código: <nome>]`, uma marca por código, e, nas pesquisas, `[resposta <respondente> · pergunta <pergunta>]`.'
} as const

/** Where the model reads the corpus: the anonymised copy when the program
 *  anonymised it before the run, which the model cannot read past. */
export const ANONYMIZED_CORPUS_DIR = 'corpus-anonimizado/'

export function atrFirstMessage(spec: AtrSpec, corpus: { files: { path: string }[] }): string {
  const dir = spec.anonymize ? ANONYMIZED_CORPUS_DIR : CORPUS_DIR
  const corpusList = corpusFiles(corpus.files).map((f) => `- \`${dir}${f.path.slice(CORPUS_DIR.length)}\``)
  const contextList = corpus.files.filter((f) => f.path.startsWith(CONTEXT_DIR)).map((f) => `- \`${f.path}\``)
  const corpusDir = `\`${dir}\``
  const context = spec.context?.trim()
  const blocks = corpus.files.find((f) => f.path === BLOCKS_FILE) as { text?: string } | undefined
  const blockCount = blocks?.text ? blocks.text.split('\n').filter((l) => l.trim()).length : 0
  const lines = [
    'Faça uma Análise Temática Reflexiva completa, de F0 a F6, com a skill que está em `skill/`.',
    '',
    'Antes de tudo, leia `skill/SKILL.md` inteiro com `ler_arquivo` e siga-o. Leia as referências e os modelos da skill quando ela mandar.',
    '',
    '## Pergunta de pesquisa',
    '',
    spec.question.trim(),
    '',
    '## Parâmetros já escolhidos (não pergunte de novo)',
    '',
    `- \`CORPUS\` = ${corpusDir}`,
    '- `PASTA_DE_SAIDA` = `saida/`',
    '- `<PASTA_DA_SKILL>` = `skill/`',
    '- Rota: 1, Autônoma',
    `- Profundidade: ${DEPTH[spec.depth]}`,
    '- Literatura: 1, Sem literatura',
    '- Perfil de execução: Isolado',
    '',
    '## Corpus',
    '',
    UNIT_TEXT[spec.source],
    'As linhas entre colchetes que abrem os trechos foram escritas pelo programa: não são fala nem texto das fontes e nunca entram em um excerto.',
    '',
    ...corpusList,
    '',
    ...(blockCount
      ? [
          `O corpus está dividido em ${blockCount} ${blockCount === 1 ? 'bloco' : 'blocos'}, listados em \`${BLOCKS_FILE}\`. ` +
            'Leia o corpus com `ler_bloco` e feche cada bloco com `fechar_bloco`, como diz a seção “Blocos do corpus”.',
          ''
        ]
      : [])
  ]
  if (context || contextList.length) {
    lines.push('## Contexto dado pelo pesquisador', '')
    lines.push('O contexto ajuda a entender o material; não é corpus e não é citado como fala.', '')
    if (context) lines.push(normalizeLines(context), '')
    if (contextList.length) lines.push('Anexo, fora do corpus:', ...contextList, '')
  }
  lines.push(
    '## Conclusão',
    '',
    `A análise termina quando existirem ${ATR_DONE_FILES.map((f) => `\`${f}\``).join(' e ')}.`,
    '',
    atrAdaptation(spec.anonymize)
  )
  return lines.join('\n')
}

export function words(text: string): number {
  return text.split(/\s+/).filter(Boolean).length
}

/** The calls that find the names to anonymise: one per chunk, cut exactly
 *  as the helper cuts them (`fileChunks`, with the same budget). */
export function atrAnonymizeCalls(corpus: { files: { path: string; text: string }[] }, main: ModelConfig): number {
  return fileChunks(corpusFiles(corpus.files), anonymizeBudget(main)).length
}

/** Model calls of the analysis led by the program that do not depend on the
 *  size of the corpus: one per step, the rival's themes, the seven gates and
 *  the passports of about five themes included
 *  (`src/helper/ai/atr-conduzida/motor.ts`). */
export const ATR_CALLS_BASE = { essencial: 28, aprofundada: 29 } as const
/** Of those, the ones that go beside others and add no time of their own: the
 *  rival's and all the passports but one. */
const ATR_CALLS_BESIDE = 8
/** Calls each corpus block adds: coded by both analysts and reread with the
 *  revised themes; the deep analysis codes it once more. */
export const ATR_CALLS_PER_BLOCK = { essencial: 3, aprofundada: 4 } as const
/** Times the material is read. The quick analysis codes it once and goes back
 *  to it once, with the candidate themes. */
export const ATR_READINGS = { rapida: 2, ...ATR_CALLS_PER_BLOCK } as const
/** Calls of the quick analysis besides the blocks and the return to the
 *  corpus: candidate themes, final themes and report. */
export const ATR_QUICK_CALLS_BASE = 3
/** Characters of corpus one call of that return reads. Mirrors
 *  `RELEITURA_MAX` in src/helper/ai/atr-conduzida/rapida.ts. */
export const ATR_QUICK_REREAD_CHARS = 100_000
/** Calls beyond one per step: a correction and a new evaluation of a gate,
 *  answers asked again, second readings. */
export const ATR_CALLS_SPREAD = 1.8
/** Block requests that go at the same time. Mirrors `SIMULTANEOS` in
 *  src/helper/ai/atr-conduzida/pedido.ts. */
export const ATR_AT_ONCE = 6
/** Seconds a step takes, from high effort (minimum) to extra high with
 *  corrections (maximum). */
export const ATR_SECONDS_PER_STEP = { min: 45, max: 100 } as const

/**
 * The size of a run, as a range the screen calls approximate. The program
 * runs a fixed sequence of steps, so the calls are counted: the minimum is
 * one call per step and per block, and the maximum leaves room for the
 * corrections the gates ask for. The time follows the steps that wait for
 * each other; block requests share the time of `ATR_AT_ONCE`. The
 * anonymisation adds its own calls (`anonymize`), counted exactly.
 */
export function estimateAtr(
  spec: Pick<AtrSpec, 'depth'> & Partial<Pick<AtrSpec, 'anonymize' | 'main'>>,
  corpus: { files: AtrFile[]; manifest?: AtrManifest }
): { words: number; blocks: number; calls: number; callsMax: number; minutes: { min: number; max: number }; anonymize: number } {
  const files = corpusFiles(corpus.files)
  const blocks = atrBlocks(corpus.files, corpus.manifest ?? { sources: [] }).length
  const quick = spec.depth === 'rapida'
  const depth = spec.depth === 'aprofundada' ? 'aprofundada' : 'essencial'
  const rereads = Math.max(1, Math.ceil(files.reduce((n, f) => n + f.text.length, 0) / ATR_QUICK_REREAD_CHARS))
  const blockCalls = quick ? blocks : ATR_CALLS_PER_BLOCK[depth] * blocks
  const base = quick ? ATR_QUICK_CALLS_BASE + rereads : ATR_CALLS_BASE[depth]
  const calls = base + blockCalls
  const callsMax = Math.ceil(ATR_CALLS_SPREAD * calls)
  const atOnce = spec.main?.service === 'ollama' ? 1 : ATR_AT_ONCE
  // The quick analysis has no conversation beside the main one.
  const steps = quick
    ? ATR_QUICK_CALLS_BASE + Math.ceil(rereads / atOnce) + Math.ceil(blockCalls / atOnce)
    : base - (atOnce > 1 ? ATR_CALLS_BESIDE : 0) + Math.ceil(blockCalls / atOnce)
  const minutesOf = (seconds: number): number => Math.max(1, Math.round((steps * seconds) / 60))
  return {
    words: files.reduce((n, f) => n + words(f.text), 0),
    blocks,
    calls,
    callsMax,
    minutes: { min: minutesOf(ATR_SECONDS_PER_STEP.min), max: minutesOf(ATR_SECONDS_PER_STEP.max) },
    anonymize: spec.anonymize && spec.main ? atrAnonymizeCalls(corpus, spec.main) : 0
  }
}

/** The helper's run spec. `corpus` gives the file list of the first message. */
export function atrRunSpec(spec: AtrSpec, id: string, corpus: { files: { path: string }[] }, language: AnalysisLanguage = 'pt'): RunSpec {
  const quick = spec.depth === 'rapida'
  return {
    id,
    kind: 'atr',
    main: { ...spec.main },
    // The quick analysis has no independent evaluators.
    ...(spec.secondary && !quick ? { secondary: { ...spec.secondary } } : {}),
    anonymize: spec.anonymize,
    system: atrSystem(),
    firstMessage: quick ? spec.question.trim() : atrFirstMessage(spec, corpus),
    doneFiles: [...(quick ? ATR_QUICK_DONE_FILES : ATR_DONE_FILES)],
    atrFlow: 3,
    ...(language === 'pt' ? {} : { language }),
    atr: {
      question: spec.question.trim(),
      depth: spec.depth,
      source: spec.source,
      ...(spec.context?.trim() ? { context: spec.context.trim() } : {})
    }
  }
}
