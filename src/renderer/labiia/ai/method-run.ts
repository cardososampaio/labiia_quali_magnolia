/**
 * Starting a grounded theory (`tf`) or a discourse analysis (`ad`): the run
 * spec the helper receives and the size of the run. The helper asks for one
 * step at a time and builds each request itself, so nothing here writes a
 * prompt.
 *
 * The sequences counted are those of src/helper/ai/metodos/teoria.ts and
 * discurso.ts; the test compares the limits copied here with the helper's.
 */
import type { AnalysisLanguage } from './analysis-language'
import { atrBlocks } from './atr-blocks'
import { corpusFiles, type AdSpec, type AtrFile, type AtrManifest, type GuidedSpec, type TfSpec } from './atr-corpus'
import { ATR_AT_ONCE, ATR_CALLS_SPREAD, ATR_QUICK_REREAD_CHARS, atrAnonymizeCalls, words } from './atr-run'
import type { RunSpec } from './types'

/** The report each analysis is done with, and the notebook of how it got there. */
export const TF_DONE_FILES = ['saida/teoria-fundamentada.md', 'saida/caderno-de-analise.md']
export const AD_DONE_FILES = ['saida/analise-do-discurso.md', 'saida/caderno-de-analise.md']

/** Waves the corpus is read in. */
export const TF_WAVES = { essencial: 2, aprofundada: 3 } as const
/** Characters of corpus the blind reading of the in-depth analysis has. */
export const TF_BLIND_CHARS = 12_000
/** Requests that do not depend on the corpus: framing, focused codes,
 *  categories, integration, saturation, challenge, answer, final check, report and its reading
 *  against the corpus. */
const TF_CALLS_BASE = 10
/** Characters of corpus one part of the map carries. */
export const AD_MAP_CHARS = 60_000
/** Episodes of each reading, and the cards of each episode. */
export const AD_READINGS = { panoramica: { episodios: 8, fichas: 3 }, intensiva: { episodios: 14, fichas: 6 } } as const
/** Preparation, choice of episodes, movements, theses, challenge, answer,
 *  final check, report and the review of its wording. */
const AD_CALLS_BASE = 9

/** Seconds a step takes at high effort: most of them read the whole record, so
 *  they last longer than a block of the thematic analysis. */
const SECONDS_PER_STEP = { min: 70, max: 170 } as const
/** Assumed: a complete exchange, in characters of corpus. */
const EPISODE_CHARS = 4_500
/** Assumed: the record of codes and extracts, as a share of the material. */
const RECORD_SHARE = 0.25
/** Assumed: one card with its extract, in tokens. */
const CARD_TOKENS = 200
/** Requests that carry all the cards: movements, theses, challenge, answer and report. */
const CARD_REQUESTS = 5

export interface GuidedEstimate {
  words: number
  blocks: number
  calls: number
  callsMax: number
  minutes: { min: number; max: number }
  /** Calls that find the names to anonymise. */
  anonymize: number
  /** Times the material is read, the record of codes and extracts included. */
  reads: number
  /** Tokens sent again whatever the size of the material. */
  carried?: number
}

type Corpus = { files: AtrFile[]; manifest?: AtrManifest }
type Sized = Partial<Pick<GuidedSpec, 'anonymize' | 'main'>>

/** `alone`: requests that wait for each other. `groups`: requests sent side
 *  by side, group after group. */
function estimate(spec: Sized, corpus: Corpus, blocks: number, alone: number, groups: number[], sizes: Pick<GuidedEstimate, 'reads' | 'carried'>): GuidedEstimate {
  const atOnce = spec.main?.service === 'ollama' ? 1 : ATR_AT_ONCE
  const calls = alone + groups.reduce((n, g) => n + g, 0)
  const steps = alone + groups.reduce((n, g) => n + Math.ceil(g / atOnce), 0)
  const minutesOf = (seconds: number): number => Math.max(1, Math.round((steps * seconds) / 60))
  return {
    words: corpusFiles(corpus.files).reduce((n, f) => n + words(f.text), 0),
    blocks,
    calls,
    callsMax: Math.ceil(ATR_CALLS_SPREAD * calls),
    minutes: { min: minutesOf(SECONDS_PER_STEP.min), max: minutesOf(SECONDS_PER_STEP.max) },
    anonymize: spec.anonymize && spec.main ? atrAnonymizeCalls(corpus, spec.main) : 0,
    ...sizes
  }
}

const charsOf = (corpus: Corpus): number => corpusFiles(corpus.files).reduce((n, f) => n + f.text.length, 0)

export function estimateTf(spec: Pick<TfSpec, 'vertente' | 'depth'> & Sized, corpus: Corpus): GuidedEstimate {
  const files = corpusFiles(corpus.files)
  const blocks = atrBlocks(corpus.files, corpus.manifest ?? { sources: [] }).length
  const chars = charsOf(corpus)
  // Each wave needs a document of its own, or a part of the only one.
  const waves = Math.min(TF_WAVES[spec.depth], files.length > 1 ? files.length : blocks)
  const rereads = Math.max(1, Math.ceil(chars / ATR_QUICK_REREAD_CHARS))
  const axial = spec.vertente === 'straussiana' ? 1 : 0
  const blind = spec.depth === 'aprofundada' ? Math.min(blocks, Math.max(1, Math.floor((TF_BLIND_CHARS * blocks) / Math.max(1, chars)))) : 0
  // The waves come one after the other, each with its blocks side by side.
  const perWave = Array.from({ length: waves }, (_, i) => Math.floor(blocks / waves) + (i < blocks % waves ? 1 : 0))
  // Focused codes, categories and integration carry the whole record; the
  // memos and what follows the integration, about half of it.
  const record = RECORD_SHARE * (3 + axial + (waves + 4) / 2)
  return estimate(spec, corpus, blocks, TF_CALLS_BASE + axial + waves, [...perWave, rereads, blind], {
    reads: 2 + record + (blind ? Math.min(1, TF_BLIND_CHARS / Math.max(1, chars)) : 0)
  })
}

export function estimateAd(spec: Pick<AdSpec, 'leitura'> & Sized, corpus: Corpus): GuidedEstimate {
  const blocks = atrBlocks(corpus.files, corpus.manifest ?? { sources: [] }).length
  const chars = charsOf(corpus)
  const { episodios, fichas } = AD_READINGS[spec.leitura]
  // A short corpus has fewer exchanges than the reading takes, but every
  // document has at least one while there is room.
  const episodes = Math.min(episodios, Math.max(corpusFiles(corpus.files).length, Math.ceil(chars / EPISODE_CHARS)))
  // Read whole twice: for the map and, with the theses written, for what goes against them.
  const maps = Math.max(1, Math.ceil(chars / AD_MAP_CHARS))
  return estimate(spec, corpus, blocks, AD_CALLS_BASE, [maps, episodes, maps], {
    reads: 2 + Math.min(1, (episodes * EPISODE_CHARS) / Math.max(1, chars)),
    carried: episodes * fichas * CARD_TOKENS * CARD_REQUESTS
  })
}

const typed = <K extends string>(key: K, value: string | undefined): Partial<Record<K, string>> =>
  (value?.trim() ? { [key]: value.trim() } : {}) as Partial<Record<K, string>>

function common(spec: GuidedSpec, id: string, doneFiles: string[], language: AnalysisLanguage): Omit<RunSpec, 'kind'> {
  return {
    id,
    main: { ...spec.main },
    ...(spec.secondary ? { secondary: { ...spec.secondary } } : {}),
    anonymize: spec.anonymize,
    // Each step carries its own instructions.
    system: '',
    firstMessage: spec.question.trim(),
    doneFiles: [...doneFiles],
    ...(language === 'pt' ? {} : { language })
  }
}

export function tfRunSpec(spec: TfSpec, id: string, language: AnalysisLanguage = 'pt'): RunSpec {
  return {
    ...common(spec, id, TF_DONE_FILES, language),
    kind: 'tf',
    tf: { question: spec.question.trim(), source: spec.source, vertente: spec.vertente, depth: spec.depth, ...typed('context', spec.context), ...typed('vigilancia', spec.vigilancia) }
  }
}

export function adRunSpec(spec: AdSpec, id: string, language: AnalysisLanguage = 'pt'): RunSpec {
  return {
    ...common(spec, id, AD_DONE_FILES, language),
    kind: 'ad',
    ad: { question: spec.question.trim(), source: spec.source, leitura: spec.leitura, ...typed('context', spec.context), ...typed('criterio', spec.criterio) }
  }
}
