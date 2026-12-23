/** Sentiment by OpLexicon (labiia_lex's "Análise de Sentimentos") or, in Spanish, ElhPolar, drawn by the window. */
import type { TestContext } from '../engine'
import type { LexicalRunResult } from '../../../renderer/models/lexical-api'
import type { SentimentRun } from '../lexical-worker'
import { POLARITIES } from '../analyses/sentiment'
import { labelsFor } from '../labels'

const b64 = (text: string): string => Buffer.from(text, 'utf-8').toString('base64')
const csv = (rows: (string | number)[][]): string => rows.map((r) => r.join(';')).join('\n') + '\n'

export async function runSentiment(ctx: TestContext): Promise<Omit<LexicalRunResult, 'ok' | 'corpus'>> {
  // Each lexicon reads one language; labiia_lex applies OpLexicon to any corpus, which would misread the others.
  if (ctx.language === 'en') return { error: 'sentiment-no-lexicon' }
  const L = labelsFor(ctx.language).sentiment
  const shown = ctx.language === 'es' ? POLARITIES.filter((p) => p !== 'Neutro') : POLARITIES
  const res = await ctx.worker<SentimentRun>({ type: 'sentiment', key: ctx.key, resourcesDir: ctx.resourcesDir, topWords: Number(ctx.params.top_words) || 25 })
  if (res.result.matched === 0) return { error: 'no-sentiment-words' }
  const total = res.result.matched
  const dist = [L.distributionColumns, ...shown.map((p) => [L[p], res.result.counts[p], ((res.result.counts[p] / total) * 100).toFixed(4)])]
  return {
    files: [
      { name: 'sentiment_distribution.json', mime: 'application/json', role: 'figure', data: b64(JSON.stringify(res.figure)) },
      { name: 'sentiment_distribution.csv', mime: 'text/csv', role: 'table', title: 'Distribution', data: b64(csv(dist)) },
      { name: 'sentiment_words.csv', mime: 'text/csv', role: 'table', title: 'SentimentWords', data: b64(csv([L.wordColumns, ...res.result.words.map((w) => [w.word, L[w.polarity], w.frequency])])) },
      // Only when documents have dates (a tag of a date category).
      ...(res.timeline
        ? [
            { name: 'sentiment_timeline.json', mime: 'application/json', role: 'figure' as const, data: b64(JSON.stringify(res.timeline.figure)) },
            { name: 'sentiment_timeline.csv', mime: 'text/csv', role: 'data' as const, data: b64(csv([L.timelineColumns, ...res.timeline.rows.map(([d, s, q, p]) => [d, s, q, p.toFixed(6)])])) }
          ]
        : [])
    ],
    summary: { matched: total }
  }
}
