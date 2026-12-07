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
import type { ModelConfig, RunSpec } from './types'

export type { AtrSpec } from './atr-corpus'

/** The run is done when both of the skill's deliverables exist. */
export const ATR_DONE_FILES = ['saida/06-relatorio-final.md', 'saida/07-dossie-de-auditoria.md']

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

const DEPTH = { essencial: '1, Essencial', aprofundada: '2, Aprofundada' } as const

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

function words(text: string): number {
  return text.split(/\s+/).filter(Boolean).length
}

/** The calls that find the names to anonymise: one per chunk, cut exactly
 *  as the helper cuts them (`fileChunks`, with the same budget). */
export function atrAnonymizeCalls(corpus: { files: { path: string; text: string }[] }, main: ModelConfig): number {
  return fileChunks(corpusFiles(corpus.files), anonymizeBudget(main)).length
}

/** Model calls of a run before its corpus blocks, by depth (provisional). */
export const ATR_CALLS_BASE = { essencial: 45, aprofundada: 80 } as const
/** Model calls each corpus block adds: read, coded and closed by two analysts (provisional). */
export const ATR_CALLS_PER_BLOCK = 5
/** How many times the minimum a run may take (provisional). */
export const ATR_CALLS_SPREAD = 1.8
/** Seconds a model call takes, tool work included (provisional). */
export const ATR_SECONDS_PER_CALL = 10

/**
 * The size of a run, as a range the screen calls approximate. In the guided
 * flow the main analyst and the rival read and close every corpus block, so
 * the calls grow with the blocks: the minimum is a base for the depth plus
 * `ATR_CALLS_PER_BLOCK` per block, and the maximum `ATR_CALLS_SPREAD` times
 * that, because the model decides how much each step takes. The time counts
 * `ATR_SECONDS_PER_CALL` per call. These figures are provisional: they come
 * from one measured run and are to be checked against new ones. The
 * anonymisation adds its own calls (`anonymize`), counted exactly.
 */
export function estimateAtr(
  spec: Pick<AtrSpec, 'depth'> & Partial<Pick<AtrSpec, 'anonymize' | 'main'>>,
  corpus: { files: AtrFile[]; manifest?: AtrManifest }
): { words: number; blocks: number; calls: number; callsMax: number; minutes: { min: number; max: number }; anonymize: number } {
  const files = corpusFiles(corpus.files)
  const blocks = atrBlocks(corpus.files, corpus.manifest ?? { sources: [] }).length
  const calls = ATR_CALLS_BASE[spec.depth === 'aprofundada' ? 'aprofundada' : 'essencial'] + ATR_CALLS_PER_BLOCK * blocks
  const callsMax = Math.ceil(ATR_CALLS_SPREAD * calls)
  const minutesOf = (n: number): number => Math.max(1, Math.round((n * ATR_SECONDS_PER_CALL) / 60))
  return {
    words: files.reduce((n, f) => n + words(f.text), 0),
    blocks,
    calls,
    callsMax,
    minutes: { min: minutesOf(calls), max: minutesOf(callsMax) },
    anonymize: spec.anonymize && spec.main ? atrAnonymizeCalls(corpus, spec.main) : 0
  }
}

/** The helper's run spec. `corpus` gives the file list of the first message. */
export function atrRunSpec(spec: AtrSpec, id: string, corpus: { files: { path: string }[] }): RunSpec {
  return {
    id,
    kind: 'atr',
    main: { ...spec.main },
    ...(spec.secondary ? { secondary: { ...spec.secondary } } : {}),
    anonymize: spec.anonymize,
    system: atrSystem(),
    firstMessage: atrFirstMessage(spec, corpus),
    doneFiles: [...ATR_DONE_FILES],
    atrFlow: 2
  }
}
