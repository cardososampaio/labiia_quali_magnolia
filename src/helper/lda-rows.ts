/**
 * LDA topics need at least one counted word in every text, and R refuses the
 * whole run otherwise. Short texts (a spreadsheet row that only says "não
 * sei") often have none. Only then is the run done again without them: a run
 * that works is left exactly as the engine gives it, and so are its results.
 *
 * Which texts have no counted word is asked of the engine's own preparation
 * and vocabulary, so the choice can't drift from what the test counts.
 */
import { runLexicalTest, lexicalCacheDir, lexicalResourcesDir } from './lexical/engine'
import { corpusKey, readCachedCorpus } from './lexical/corpus/cache'
import { hasPreparation, prepareCorpus, sortByDocumentName, type PrepareOptions } from './lexical/corpus/prepare'
import { Lexicon } from './lexical/corpus/lexicon'
import { ldaInput } from './lexical/analyses/lda'
import type { LexicalRunProgress, LexicalRunRequest, LexicalRunResult } from '../renderer/models/lexical-api'

/** topicmodels' refusal of a text with no term. */
const EMPTY_TEXT = /at least one non-zero entry/

/** Ids of the texts in which none of the words LDA counts appears. */
export function textsWithoutTerms(req: LexicalRunRequest, resourcesDir: string, cacheDir: string): Set<string> {
  const units = sortByDocumentName(req.units.filter((u) => u.text.trim()))
  // As the engine prepares the corpus, so that the failed run's copy in the cache is found.
  const preparation = req.preparation && hasPreparation(req.preparation) ? req.preparation : undefined
  const options: PrepareOptions = {
    language: req.language,
    uceSize: 40,
    segmentCount: 'content',
    ...(preparation ? { preparation: { expressions: preparation.expressions, forms: preparation.forms } } : {})
  }
  const lex = new Lexicon(req.language, resourcesDir)
  const corpus = readCachedCorpus(cacheDir, corpusKey(units, options)) ?? prepareCorpus(units, lex, options)
  const p = req.params
  const input = ldaInput(corpus, lex, { minFreq: Number(p.min_freq) || 2, maxFeatures: Number(p.max_features) || 2000, useLemmas: p.use_lemmas !== false })
  return new Set(input ? corpus.units.filter((_u, i) => input.docLengths[i] === 0).map((u) => u.id) : [])
}

export async function runLexical(req: LexicalRunRequest, send: (p: LexicalRunProgress) => void): Promise<LexicalRunResult> {
  const result = await runLexicalTest(req, send)
  if (req.testId !== 'lda' || result.error !== 'r-failed' || !EMPTY_TEXT.test(result.detail ?? '')) return result
  const empty = textsWithoutTerms(req, lexicalResourcesDir(), lexicalCacheDir())
  if (empty.size === 0) return result
  const again = await runLexicalTest({ ...req, units: req.units.filter((u) => !empty.has(u.id)) }, send)
  if (!again.ok) return again
  return { ...again, summary: { ...again.summary, textsWithoutTerms: empty.size } }
}
