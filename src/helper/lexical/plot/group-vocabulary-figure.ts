/** Two panels for each group: the words it uses more, and those it uses less, than the others. */
import { ggplotHue } from './colors'
import { labelsFor } from '../labels'
import type { CorpusLanguage } from '../corpus/lexicon'
import type { GroupTerm, GroupVocabulary } from '../analyses/group-vocabulary'
import type { PanelBarsFigure } from '../../../renderer/models/lexical-figures'

/** Words a figure has room for in each panel; the table has the others. */
const BARS = 12
/** Beyond this a figure is too tall to read, and the table has them all. */
export const MAX_GROUPS_DRAWN = 8
/** A word is drawn when its difference is not likely to be chance. */
export const SIGNIFICANT = 0.05

/** The groups that get a place in the figure, the largest first. One with too
 *  little text to compare is named beside it instead. */
export function groupsDrawn(all: GroupVocabulary[]): GroupVocabulary[] {
  const measured = all.filter((g) => !g.tooSmall)
  return [...(measured.length > 0 ? measured : all)].sort((a, b) => b.words - a.words).slice(0, MAX_GROUPS_DRAWN)
}

export function groupVocabularyBars(all: GroupVocabulary[], people: boolean, language: CorpusLanguage = 'pt'): PanelBarsFigure {
  const L = labelsFor(language).groupVocabulary
  const groups = groupsDrawn(all)
  const colors = ggplotHue(groups.length)
  const shown = (terms: GroupTerm[]): GroupTerm[] => terms.filter((x) => x.p < SIGNIFICANT).slice(0, BARS)
  const panel = (g: GroupVocabulary, terms: GroupTerm[], title: string, color: string): PanelBarsFigure['panels'][number] => {
    const drawn = shown(terms)
    if (drawn.length === 0) return { empty: `${title}\n${L.none}` }
    return {
      title, color, xlabel: L.x,
      // One scale for the two panels of a group, so their bars can be compared.
      xmax: Math.max(...[...shown(g.more), ...shown(g.less)].map((x) => Math.abs(x.g2))) * 1.25,
      bars: [...drawn].reverse().map((x) => ({ label: x.term, value: Math.abs(x.g2), text: `  ${x.inGroup}× (${x.who}/${g.who})` }))
    }
  }
  return {
    kind: 'panel-bars',
    title: L.title,
    footnote: people ? L.footnotePeople : L.footnoteTexts,
    figW: 13,
    figH: 4.2 * groups.length + 0.6,
    dpi: 120,
    rows: groups.length,
    cols: 2,
    panels: groups.flatMap((g, i) => g.tooSmall
      ? [{ empty: `${g.group}\n${L.tooSmall(g.words)}` }, { empty: '' }]
      : [panel(g, g.more, L.more(g.group), colors[i]), panel(g, g.less, L.less(g.group), '#8A8A8A')])
  }
}
