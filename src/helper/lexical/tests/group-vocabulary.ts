/** The vocabulary characteristic of each group, drawn by the window. */
import type { TestContext } from '../engine'
import type { LexicalRunResult } from '../../../renderer/models/lexical-api'
import type { PanelBarsFigure } from '../../../renderer/models/lexical-figures'
import type { GroupTerm, GroupVocabulary, GroupVocabularyResult } from '../analyses/group-vocabulary'
import { groupsDrawn } from '../plot/group-vocabulary-figure'
import { labelsFor } from '../labels'

export type GroupVocabularyRun = { error: string } | (Exclude<GroupVocabularyResult, { error: string }> & { figure: PanelBarsFigure })

const b64 = (text: string): string => Buffer.from(text, 'utf-8').toString('base64')
/** Names of groups are the researcher's, and may have what separates cells. */
const cell = (v: string | number): string => (typeof v === 'string' && /[;"\n\r]/.test(v) ? `"${v.replace(/"/g, '""').replace(/[\r\n]+/g, ' ')}"` : String(v))
const csv = (rows: (string | number)[][]): string => rows.map((r) => r.map(cell).join(';')).join('\n') + '\n'

export async function runGroupVocabulary(ctx: TestContext): Promise<Omit<LexicalRunResult, 'ok' | 'corpus'>> {
  const p = ctx.params
  const L = labelsFor(ctx.language).groupVocabulary
  if (!ctx.groups || ctx.groups.names.length < 2) return { error: 'no-groups' }
  const { names, of, people } = ctx.groups
  const res = await ctx.worker<GroupVocabularyRun>({
    type: 'group-vocabulary',
    key: ctx.key,
    resourcesDir: ctx.resourcesDir,
    people,
    options: {
      groups: names,
      of,
      minFreq: Number(p.min_freq) || 3,
      minGroupWords: Number(p.min_group_words) || 200,
      topN: Number(p.top_n) || 20,
      useLemmas: p.use_lemmas !== false,
      activeOnly: p.active_only !== false
    }
  })
  if ('error' in res) return { error: res.error }

  const perThousand = (n: number, of: number): string => ((1000 * n) / of).toFixed(2)
  const line = (g: GroupVocabulary, use: string) => (x: GroupTerm, i: number): (string | number)[] => [
    g.group, use, i + 1, x.term, x.g2.toFixed(2), x.p < 0.0001 ? '<0.0001' : x.p.toFixed(4), x.inGroup, x.expected.toFixed(1),
    perThousand(x.inGroup, g.words), perThousand(x.inOthers, g.otherWords), x.logRatio.toFixed(2), x.who, g.who,
    // A word of one person is that person's, whatever the test says of the group.
    x.g2 > 0 && x.who === 1 ? (people ? L.onePerson : L.oneText) : ''
  ]
  const rows = res.groups.flatMap((g) => [...g.more.map(line(g, L.moreShort)), ...g.less.map(line(g, L.lessShort))])
  const sizes = res.groups.map((g) => [g.group, people ? L.people : L.texts, g.who, g.words, g.tooSmall ? L.tooSmallShort : ''])
  const tooSmall = res.groups.filter((g) => g.tooSmall).map((g) => g.group)
  return {
    files: [
      { name: 'group_vocabulary_bars.json', mime: 'application/json', role: 'figure', data: b64(JSON.stringify(res.figure)) },
      { name: 'group_vocabulary.csv', mime: 'text/csv', role: 'table', title: 'GroupVocabulary', data: b64(csv([people ? L.columnsPeople : L.columnsTexts, ...rows])) },
      { name: 'group_sizes.csv', mime: 'text/csv', role: 'table', title: 'GroupSizes', data: b64(csv([L.sizeColumns, ...sizes])) },
      { name: 'group_vocabulary_forms.json', mime: 'application/json', role: 'data', data: b64(JSON.stringify(res.forms)) }
    ],
    summary: { groups: res.groups.length, terms: res.terms, comparisons: res.comparisons, tooSmall: tooSmall.join(', '), notDrawn: tooSmall.length === res.groups.length ? 0 : res.groups.length - tooSmall.length - groupsDrawn(res.groups).length }
  }
}
